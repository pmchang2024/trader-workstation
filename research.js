// Research agents for Trader Workstation.
// A pipeline of small "nodes" reads your targets (which stocks, which setups, how picky) and writes trade IDEAS:
// a buy level, a stop, a goal and the reasons. It only reads public Yahoo data. It never places an order.
//
// Run from the app (Ideas inbox → Run research), or by hand / on a schedule:
//   node research.js --out ideas.json [--targets my-targets.json]
const fs = require('fs'), path = require('path');

const DEFAULT_TARGETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'targets.json'), 'utf8'));
const SYM = /^[A-Z][A-Z0-9.-]{0,9}$/;
const SETUPS = {
  breakout20: 'New 20-day high',
  pullback: 'Dip in an uptrend',
  leader: 'Strong trend leader',
  bounce: 'Oversold bounce',
};
const NODE_INFO = {
  universe: 'Pick the stocks to study',
  quant: 'Measure trend, speed, swings and volume',
  setups: 'Look for the setups you asked for',
  news: 'Read recent headlines for each candidate',
  plan: 'Work out a buy level, stop and goal',
  rank: 'Score, sort and keep the best',
};

// ---------- targets ----------
const clamp = (v, lo, hi, d) => { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
function cleanTargets(t = {}) {
  const d = DEFAULT_TARGETS, list = a => Array.isArray(a) ? a : String(a || '').split(/[\s,]+/);
  const symbols = [...new Set(list(t.symbols ?? d.symbols).map(s => String(s).toUpperCase().trim()).filter(s => SYM.test(s)))].slice(0, 40);
  const setups = list(t.setups ?? d.setups).filter(s => SETUPS[s]);
  const url = String(t.github_ideas_url || '').trim();
  return {
    symbols: symbols.length ? symbols : d.symbols,
    use_watchlist: t.use_watchlist ?? d.use_watchlist,
    setups: setups.length ? setups : d.setups,
    min_score: clamp(t.min_score ?? d.min_score, 0, 100, 55),
    max_ideas: clamp(t.max_ideas ?? d.max_ideas, 1, 20, 6),
    min_price: clamp(t.min_price ?? d.min_price, 0, 100000, 5),
    min_dollar_volume_m: clamp(t.min_dollar_volume_m ?? d.min_dollar_volume_m, 0, 100000, 20),
    stop_atr: clamp(t.stop_atr ?? d.stop_atr, 0.1, 5, 0.5),
    target_r: [1, 1.5, 2, 3].includes(Number(t.target_r)) ? Number(t.target_r) : d.target_r,
    avoid_words: list(t.avoid_words ?? d.avoid_words).map(s => String(s).toLowerCase().trim()).filter(s => /^[a-z0-9 -]{2,30}$/.test(s)).slice(0, 30),
    auto_minutes: clamp(t.auto_minutes ?? d.auto_minutes, 0, 720, 0),
    github_ideas_url: /^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[\w./-]+\.json$/.test(url) ? url : '',
  };
}

// ---------- data ----------
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh) TraderWorkstation/1.0' };
async function daily(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=1y`, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const res = (await r.json()).chart?.result?.[0], q = res?.indicators?.quote?.[0]; if (!res?.timestamp || !q) throw new Error('no data');
  const out = []; res.timestamp.forEach((t, i) => { if (q.close[i] != null && q.high[i] != null) out.push({ t, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 }); });
  if (out.length < 60) throw new Error('not enough history');
  return { bars: out, name: res.meta?.shortName || res.meta?.longName || sym };
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const strip = t => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&(#\d+|\w+);/g, (m, e) => e[0] === '#' ? String.fromCodePoint(+e.slice(1)) : ENT[e] ?? m).replace(/\s+/g, ' ').trim();
async function headlines(sym) {
  const r = await fetch(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(sym)}&region=US&lang=en-US`, { headers: UA, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.text()).split(/<item[\s>]/).slice(1).map(ch => { const g = tag => (ch.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)) || [])[1] || '';
    return { title: strip(g('title')).slice(0, 200), link: strip(g('link')), t: Date.parse(strip(g('pubDate'))) || null }; }).filter(x => x.title && /^https?:\/\//.test(x.link));
}
async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = { error: e.message }; } } })); return out; }

// ---------- math ----------
const sma = (c, n, i = c.length - 1) => i + 1 < n ? null : c.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n;
function rsi(c, n = 14) { if (c.length <= n) return null; let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d >= 0 ? g += d : l -= d; } g /= n; l /= n;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; } return l === 0 ? 100 : 100 - 100 / (1 + g / l); }
function atr(b, n = 14) { if (b.length <= n) return null; const tr = b.slice(1).map((x, i) => Math.max(x.h - x.l, Math.abs(x.h - b[i].c), Math.abs(x.l - b[i].c))); return tr.slice(-n).reduce((a, x) => a + x, 0) / n; }
const r2 = n => Math.round(n * 100) / 100;

// ---------- nodes ----------
const NODES = {
  async universe(ctx) {
    const extra = ctx.targets.use_watchlist ? (ctx.watch || []) : [];
    ctx.symbols = [...new Set([...ctx.targets.symbols, ...extra].map(s => String(s).toUpperCase()).filter(s => SYM.test(s)))].slice(0, 40);
    return `${ctx.symbols.length} stocks`;
  },
  async quant(ctx) {
    const all = ['SPY', ...ctx.symbols.filter(s => s !== 'SPY')], got = await pool(all, 6, daily); ctx.stats = {}; ctx.skipped = [];
    const calc = (sym, d) => { const b = d.bars, c = b.map(x => x.c), L = c.length - 1, last = b[L], a = atr(b);
      const prior20 = Math.max(...b.slice(L - 20, L).map(x => x.h)), av20 = b.slice(L - 20, L).reduce((t, x) => t + x.v, 0) / 20;
      const rets = c.slice(-21).slice(1).map((x, i) => x / c[c.length - 21 + i] - 1), m = rets.reduce((t, x) => t + x, 0) / rets.length;
      return { sym, name: d.name, date: new Date(last.t * 1000).toISOString().slice(0, 10), price: last.c, open: last.o, high: last.h, low: last.l, prevClose: c[L - 1], prevHigh: b[L - 1].h,
        sma20: sma(c, 20), sma50: sma(c, 50), sma200: sma(c, 200), rsi: rsi(c), rsiPrev: rsi(c.slice(0, -1)), atr: a, prior20,
        ret20: c[L] / c[L - 20] - 1, ret60: c[L] / c[L - 60] - 1, relVol: av20 ? last.v / av20 : null, dollarVolM: av20 * last.c / 1e6,
        vol20: Math.sqrt(rets.reduce((t, x) => t + (x - m) ** 2, 0) / (rets.length - 1) * 252), hi52: Math.max(...b.map(x => x.h)),
        touched20: b.slice(-4).some((x, i, arr) => { const s = sma(c, 20, L - (arr.length - 1 - i)); return s && x.l <= s * 1.01; }) }; };
    all.forEach((s, i) => { if (got[i]?.error) ctx.skipped.push(`${s}: ${got[i].error}`); else ctx.stats[s] = calc(s, got[i]); });
    ctx.spy = ctx.stats.SPY || null;
    return `${Object.keys(ctx.stats).length} measured${ctx.skipped.length ? `, ${ctx.skipped.length} skipped` : ''}`;
  },
  async setups(ctx) {
    const T = ctx.targets, want = new Set(T.setups); ctx.cands = [];
    for (const sym of ctx.symbols) {
      const s = ctx.stats[sym]; if (!s || !s.atr || !s.sma50) continue;
      if (s.price < T.min_price || s.dollarVolM < T.min_dollar_volume_m) continue;
      const up = s.price > s.sma50 && (s.sma200 == null || s.sma50 > s.sma200), found = [];
      if (want.has('breakout20') && s.price > s.prior20) found.push(['breakout20', 62, `closed at a new 20-day high (above $${r2(s.prior20)})`]);
      if (want.has('pullback') && up && s.touched20 && s.price > s.sma20 && s.price > s.open && s.price < s.sma20 * 1.04) found.push(['pullback', 60, `uptrend that dipped to its 20-day average ($${r2(s.sma20)}) and turned back up`]);
      if (want.has('leader') && up && s.ret20 > .08 && s.price > s.sma20 && ctx.spy && s.ret60 > ctx.spy.ret60) found.push(['leader', 56, `up ${(s.ret20 * 100).toFixed(0)}% in a month and beating the market`]);
      if (want.has('bounce') && Math.min(s.rsi, s.rsiPrev) < 35 && s.price > s.prevClose && s.price > s.open && (s.sma200 == null || s.price > s.sma200 * .9)) found.push(['bounce', 52, `dropped hard (speed meter ${Math.min(s.rsi, s.rsiPrev).toFixed(0)}) and closed up today`]);
      if (found.length) { found.sort((a, b) => b[1] - a[1]); ctx.cands.push({ sym, s, setup: found[0][0], base: found[0][1], reasons: [found[0][2]], also: found.slice(1).map(f => SETUPS[f[0]]) }); }
    }
    return `${ctx.cands.length} candidates`;
  },
  async news(ctx) {
    const POS = /\b(beats?|surges?|soars?|jumps?|rall(y|ies)|upgrades?|raises?|record|strong|tops|wins?|approval|buyback)\b/i, NEG = /\b(miss(es)?|plunges?|falls?|drops?|sinks?|cuts?|downgrades?|lawsuit|probe|recall|warns?|weak|layoffs?|slump)\b/i;
    const since = Date.now() - 3 * 864e5, got = await pool(ctx.cands, 5, c => headlines(c.sym)); let n = 0;
    ctx.cands.forEach((c, i) => { const items = Array.isArray(got[i]) ? got[i].filter(h => !h.t || h.t >= since).slice(0, 5) : [];
      c.headlines = items.map(h => ({ ...h, tone: POS.test(h.title) && !NEG.test(h.title) ? 'pos' : NEG.test(h.title) && !POS.test(h.title) ? 'neg' : '' })); n += items.length;
      c.avoid = ctx.targets.avoid_words.filter(w => items.some(h => h.title.toLowerCase().includes(w))); });
    return `${n} headlines`;
  },
  async plan(ctx) {
    const T = ctx.targets;
    for (const c of ctx.cands) { const s = c.s;
      c.trigger = r2(s.high + 0.01);                                   // buy only if it trades back above today's high
      c.stop = Math.floor((c.trigger - T.stop_atr * s.atr) * 100) / 100;
      c.risk = r2(c.trigger - c.stop); c.target = r2(c.trigger + T.target_r * c.risk); c.R = T.target_r; }
    ctx.cands = ctx.cands.filter(c => c.risk > 0 && c.stop > 0);
    return `${ctx.cands.length} plans`;
  },
  async rank(ctx) {
    const T = ctx.targets, spy = ctx.spy;
    for (const c of ctx.cands) { const s = c.s; let sc = c.base; c.cautions = [];
      if (s.price > s.sma50) { sc += 6; c.reasons.push('above its 50-day average'); } else c.cautions.push('below its 50-day average');
      if (s.sma200 != null) { if (s.sma50 > s.sma200) { sc += 6; c.reasons.push('long-term trend is up'); } else { sc -= 4; c.cautions.push('long-term trend is down'); } }
      if (spy && c.sym !== 'SPY') { const rs = s.ret60 - spy.ret60; if (rs > 0) { sc += Math.min(10, rs * 60); c.reasons.push(`beat the market by ${(rs * 100).toFixed(0)} points over 3 months`); } else sc -= Math.min(6, -rs * 40); }
      if (s.relVol != null) { if (s.relVol > 1.3) { sc += Math.min(8, (s.relVol - 1) * 8); c.reasons.push(`${s.relVol.toFixed(1)}× normal volume today`); } else if (s.relVol < .7) { sc -= 4; c.cautions.push('light volume today'); } }
      if (s.rsi > 75) { sc -= 8; c.cautions.push(`ran up fast (speed meter ${s.rsi.toFixed(0)}): may pause`); }
      if (s.sma20 && (s.price - s.sma20) / s.atr > 3) { sc -= 8; c.cautions.push('stretched far above its 20-day average'); }
      if (spy && spy.price < spy.sma50) { sc -= 6; c.cautions.push('the overall market is below its 50-day average'); }
      const pos = c.headlines.filter(h => h.tone === 'pos').length, neg = c.headlines.filter(h => h.tone === 'neg').length;
      if (pos > neg) { sc += 4; c.reasons.push('recent headlines lean positive'); } else if (neg > pos) { sc -= 8; c.cautions.push('recent headlines lean negative'); }
      if (c.avoid.length) { sc -= 25; c.cautions.push(`headline mentions: ${c.avoid.join(', ')}`); }
      if (c.also.length) { sc += 3; c.reasons.push(`also fits: ${c.also.join(', ')}`); }
      c.score = Math.max(0, Math.min(100, Math.round(sc))); }
    const all = ctx.cands.length;
    ctx.ideas = ctx.cands.filter(c => c.score >= T.min_score).sort((a, b) => b.score - a.score).slice(0, T.max_ideas).map(c => ({
      id: `${c.sym}-${c.setup}-${c.s.date}`, sym: c.sym, name: c.s.name, setup: c.setup, setupName: SETUPS[c.setup], score: c.score, asOf: c.s.date,
      price: r2(c.s.price), trigger: c.trigger, stop: c.stop, target: c.target, R: c.R, risk: c.risk, riskPct: r2(c.risk / c.trigger * 100),
      reasons: c.reasons, cautions: c.cautions, headlines: c.headlines,
      stats: { rsi: Math.round(c.s.rsi), ret20: r2(c.s.ret20 * 100), relVol: c.s.relVol && r2(c.s.relVol), vol20: Math.round(c.s.vol20 * 100), atr: r2(c.s.atr) } }));
    return `${ctx.ideas.length} of ${all} kept (score ≥ ${T.min_score})`;
  },
};
const ORDER = ['universe', 'quant', 'setups', 'news', 'plan', 'rank'];

async function run(targets, opts = {}) {
  const ctx = { targets: cleanTargets(targets), watch: opts.watch || [], ideas: [] }, trace = [], t0 = Date.now();
  for (const id of ORDER) { const t = Date.now(); let note, ok = true;
    try { note = await NODES[id](ctx); } catch (e) { ok = false; note = e.message; }
    trace.push({ id, what: NODE_INFO[id], ok, note, ms: Date.now() - t }); if (!ok) break; }
  return { at: Date.now(), ms: Date.now() - t0, source: opts.source || 'this Mac', ideas: ctx.ideas || [], trace, skipped: ctx.skipped || [], market: ctx.spy ? { spyAbove50: ctx.spy.price > ctx.spy.sma50, asOf: ctx.spy.date } : null,
    note: 'Ideas are research leads from past prices and headlines. They are not predictions or advice, and nothing is ordered automatically.' };
}
module.exports = { run, cleanTargets, DEFAULT_TARGETS, SETUPS, NODE_INFO };

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const tf = arg('--targets'), out = arg('--out');
  run(tf ? JSON.parse(fs.readFileSync(tf, 'utf8')) : DEFAULT_TARGETS, { source: process.env.GITHUB_ACTIONS ? 'GitHub' : 'command line' }).then(r => {
    for (const s of r.trace) console.log(`${s.ok ? '✓' : '✗'} ${s.id.padEnd(9)} ${s.note} (${s.ms} ms)`);
    for (const i of r.ideas) console.log(`  ${String(i.score).padStart(3)}  ${i.sym.padEnd(6)} ${i.setupName.padEnd(22)} buy above ${i.trigger}  stop ${i.stop}  goal ${i.target}`);
    if (out) { fs.writeFileSync(out, JSON.stringify(r, null, 1)); console.log('wrote ' + out); }
  }).catch(e => { console.error(e); process.exit(1); });
}
