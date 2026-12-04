// Research agents for Trader Workstation.
// A pipeline of small "nodes" reads your targets (which stocks, which setups, how picky) and writes trade IDEAS:
// a buy level, a stop, a goal and the reasons. It only reads public Yahoo data. It never places an order.
//
// Run from the app (Ideas inbox → Run research), or by hand / on a schedule:
//   node research.js --out ideas.json [--targets my-targets.json] [--memory memory.json]
const fs = require('fs'), path = require('path'), memory = require('./memory.js');

const DEFAULT_TARGETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'targets.json'), 'utf8'));
const SYM = /^[A-Z][A-Z0-9.-]{0,9}$/;
// Big, heavily traded US stocks. With "scan_wide" on, the agents study these on top of your own list, so there are more ideas to choose from.
const WIDE = `AAPL MSFT NVDA AMZN GOOGL META TSLA AVGO AMD NFLX ORCL ADBE CRM CSCO INTC QCOM TXN MU AMAT LRCX KLAC ASML TSM ARM SMCI DELL IBM NOW SNOW PANW CRWD NET DDOG SHOP
  PLTR UBER PYPL COIN HOOD MSTR SOFI V MA JPM BAC WFC GS MS C AXP SCHW BLK LLY UNH JNJ MRK ABBV PFE TMO ABT AMGN GILD ISRG MRNA COST WMT HD LOW TGT NKE SBUX MCD CMG LULU
  KO PEP PG PM XOM CVX COP OXY SLB BA CAT GE DE HON LMT RTX UPS FDX F GM RIVN T VZ TMUS CMCSA DIS ABNB BKNG MAR SPOT RBLX SNAP PINS BABA PDD NIO MRVL ANET APP VRT CEG GEV`.split(/\s+/);
const SETUPS = {
  breakout20: 'New 20-day high',
  pullback: 'Dip in an uptrend',
  leader: 'Strong trend leader',
  bounce: 'Oversold bounce',
};
const NODE_INFO = {
  universe: 'Pick the stocks to study',
  morning: 'Read the market headlines since yesterday',
  quant: 'Measure trend, speed, swings and volume',
  setups: 'Look for the setups you asked for',
  news: 'Read recent headlines for each candidate',
  plan: 'Work out a buy level, stop and goal',
  recall: 'Look up how ideas like these did before',
  rank: 'Score, sort and keep the best',
  remember: 'Write today\'s ideas into memory',
  brief: 'Compare the news with each chart',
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
    scan_wide: !!(t.scan_wide ?? d.scan_wide ?? true),
    setups: setups.length ? setups : d.setups,
    min_score: clamp(t.min_score ?? d.min_score, 0, 100, 55),
    max_ideas: clamp(t.max_ideas ?? d.max_ideas, 1, 20, 6),
    min_price: clamp(t.min_price ?? d.min_price, 0, 100000, 5),
    min_dollar_volume_m: clamp(t.min_dollar_volume_m ?? d.min_dollar_volume_m, 0, 100000, 20),
    stop_atr: clamp(t.stop_atr ?? d.stop_atr, 0.1, 5, 0.5),
    target_r: [1, 1.5, 2, 3].includes(Number(t.target_r)) ? Number(t.target_r) : d.target_r,
    avoid_words: list(t.avoid_words ?? d.avoid_words).map(s => String(s).toLowerCase().trim()).filter(s => /^[a-z0-9 -]{2,30}$/.test(s)).slice(0, 30),
    auto_minutes: clamp(t.auto_minutes ?? d.auto_minutes, 0, 720, 0),
    morning_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t.morning_time ?? d.morning_time)) ? String(t.morning_time ?? d.morning_time) : '',
    github_ideas_url: /^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[\w./-]+\.json$/.test(url) ? url : '',
  };
}

// ---------- data ----------
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh) TraderWorkstation/1.0' };
async function daily(sym) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=2y`, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const res = (await r.json()).chart?.result?.[0], q = res?.indicators?.quote?.[0]; if (!res?.timestamp || !q) throw new Error('no data');
  const out = []; res.timestamp.forEach((t, i) => { if (q.close[i] != null && q.high[i] != null) out.push({ t, d: memory.nyDay(t), o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 }); });
  if (out.length < 60) throw new Error('not enough history');
  return { bars: out, name: res.meta?.shortName || res.meta?.longName || sym };
}
async function five(sym) {                                                      // 5-minute bars for the last month: used to check what really happened to a remembered idea
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=5m&range=1mo`, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const res = (await r.json()).chart?.result?.[0], q = res?.indicators?.quote?.[0]; if (!res?.timestamp || !q) throw new Error('no data');
  const out = []; res.timestamp.forEach((t, i) => { if (q.close[i] != null && q.high[i] != null && q.open[i] != null) out.push({ t, d: memory.nyDay(t), o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] }); });
  return out;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const strip = t => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&(#\d+|\w+);/g, (m, e) => e[0] === '#' ? String.fromCodePoint(+e.slice(1)) : ENT[e] ?? m).replace(/\s+/g, ' ').trim();
const headlines = sym => rss(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(sym)}&region=US&lang=en-US`);
async function rss(url) {
  const r = await fetch(url, { headers: { ...UA, Accept: 'application/rss+xml,application/xml,text/xml' }, signal: AbortSignal.timeout(10000) });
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

// ---------- morning headlines ----------
const feedLib = require('./feeds.js'), FEEDS = feedLib.FEEDS;                                       // the same public feeds the app's newsroom reads
const TOPICS = [
  ['Fed & rates', /\bfed\b|fomc|powell|rate (cut|hike)|interest rate|treasur|yields?\b|central bank/i],
  ['Economy & data', /\bcpi\b|\bppi\b|inflation|payroll|jobless|unemployment|\bjobs\b|\bgdp\b|retail sales|consumer (confidence|sentiment|spending)|recession|economy/i],
  ['Earnings', /earnings|\beps\b|revenue|quarterly|guidance|results|beats|misses|outlook/i],
  ['Deals & IPOs', /merger|acqui|buyout|takeover|\bipo\b|stake|spin-?off/i],
  ['Analysts', /upgrade|downgrade|price target|analyst|overweight|underweight|outperform/i],
  ['AI & tech', /\bai\b|artificial intelligence|chip|semiconductor|data cent|cloud|gpu|software/i],
  ['Energy & commodities', /\boil\b|crude|opec|natural gas|\bgold\b|copper|commodit/i],
  ['Politics & world', /china|russia|ukraine|israel|iran|\bwar\b|election|congress|white house|tariff|sanction/i],
];
const POS = /\b(surge|soar|jump|rall(y|ies)|gain|beat|record high|upgrade|rebound|climb|boost|top estimates|raises?)\w*/i;
const NEG = /\b(plunge|tumble|slump|sink|fall|drop|miss|downgrade|cut|layoff|slide|selloff|sell-off|rout|warn|lawsuit|probe|loss|crash|lower)\w*/i;
const NAMES = { apple: 'AAPL', nvidia: 'NVDA', tesla: 'TSLA', microsoft: 'MSFT', amazon: 'AMZN', meta: 'META', alphabet: 'GOOGL', google: 'GOOGL', netflix: 'NFLX', intel: 'INTC',
  broadcom: 'AVGO', oracle: 'ORCL', salesforce: 'CRM', palantir: 'PLTR', coinbase: 'COIN', jpmorgan: 'JPM', 'goldman sachs': 'GS', 'morgan stanley': 'MS', boeing: 'BA', walmart: 'WMT',
  costco: 'COST', nike: 'NKE', disney: 'DIS', exxon: 'XOM', chevron: 'CVX', pfizer: 'PFE', 'eli lilly': 'LLY', unitedhealth: 'UNH', 'bank of america': 'BAC',
  'wells fargo': 'WFC', citigroup: 'C', visa: 'V', mastercard: 'MA', paypal: 'PYPL', uber: 'UBER', airbnb: 'ABNB', shopify: 'SHOP', adobe: 'ADBE', qualcomm: 'QCOM', micron: 'MU',
  'super micro': 'SMCI', dell: 'DELL', ibm: 'IBM', cisco: 'CSCO', starbucks: 'SBUX', "mcdonald's": 'MCD', 'coca-cola': 'KO', pepsico: 'PEP', 'home depot': 'HD',
  ford: 'F', 'general motors': 'GM', rivian: 'RIVN', 'advanced micro': 'AMD', amd: 'AMD', 'taiwan semiconductor': 'TSM', tsmc: 'TSM', asml: 'ASML', alibaba: 'BABA',
  crowdstrike: 'CRWD', snowflake: 'SNOW', robinhood: 'HOOD', 'palo alto': 'PANW', moderna: 'MRNA', 'johnson & johnson': 'JNJ', merck: 'MRK', abbvie: 'ABBV', caterpillar: 'CAT', spotify: 'SPOT' };
const NAME_RE = new RegExp(`\\b(${Object.keys(NAMES).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
const toneOf = t => { const p = POS.test(t), n = NEG.test(t); return p && !n ? 'pos' : n && !p ? 'neg' : ''; };
function tickersIn(title) {
  const out = new Set();
  for (const m of title.matchAll(NAME_RE)) out.add(NAMES[m[1].toLowerCase()]);
  for (const m of title.matchAll(/\b(?:NASDAQ|NYSE|NYSEARCA)\s*:\s*([A-Z][A-Z.]{0,5})\b/g)) out.add(m[1]);
  for (const m of title.matchAll(/\$([A-Z]{2,5})\b/g)) out.add(m[1]);
  return [...out].filter(s => SYM.test(s));
}
// a spread of sources, skipping routine insider-sale notices
function topPicks(items, n = 8) {
  const ok = items.filter(i => !/\b(sells?|buys?|sold|bought)\b.*\b(stock|shares)\b/i.test(i.title)), by = new Map(), out = [];
  for (const i of ok) { if (!by.has(i.src)) by.set(i.src, []); by.get(i.src).push(i); }
  for (let k = 0; out.length < n && k < 6; k++) for (const list of by.values()) if (list[k] && out.length < n) out.push(list[k]);
  return out.sort((a, b) => b.t - a.t);
}
const chartRead = s => { if (!s || !s.sma50) return null; const up = s.price > s.sma50 && (s.sma200 == null || s.sma50 > s.sma200), down = s.price < s.sma50 && s.sma200 != null && s.sma50 < s.sma200;
  return { trend: up ? 'up' : down ? 'down' : 'mixed', rsi: Math.round(s.rsi), ret20: r2(s.ret20 * 100), price: r2(s.price), above20: s.sma20 ? s.price > s.sma20 : null,
    text: `${up ? 'rising' : down ? 'falling' : 'sideways'}${s.rsi > 70 ? ', ran up fast' : s.rsi < 30 ? ', dropped fast' : ''}, ${s.ret20 >= 0 ? '+' : ''}${(s.ret20 * 100).toFixed(0)}% this month` }; };

// ---------- shared by today's run and the replay of the past ----------
function measure(sym, name, b) {                                               // everything is "as of the last bar given"
  const c = b.map(x => x.c), L = c.length - 1, last = b[L], a = atr(b);
  const prior20 = Math.max(...b.slice(L - 20, L).map(x => x.h)), av20 = b.slice(L - 20, L).reduce((t, x) => t + x.v, 0) / 20;
  const rets = c.slice(-21).slice(1).map((x, i) => x / c[c.length - 21 + i] - 1), m = rets.reduce((t, x) => t + x, 0) / rets.length;
  return { sym, name, date: new Date(last.t * 1000).toISOString().slice(0, 10), price: last.c, open: last.o, high: last.h, low: last.l, prevClose: c[L - 1], prevHigh: b[L - 1].h,
    sma20: sma(c, 20), sma50: sma(c, 50), sma200: sma(c, 200), rsi: rsi(c), rsiPrev: rsi(c.slice(0, -1)), atr: a, prior20,
    ret20: c[L] / c[L - 20] - 1, ret60: c[L] / c[L - 60] - 1, relVol: av20 ? last.v / av20 : null, dollarVolM: av20 * last.c / 1e6,
    vol20: Math.sqrt(rets.reduce((t, x) => t + (x - m) ** 2, 0) / (rets.length - 1) * 252), hi52: Math.max(...b.slice(-252).map(x => x.h)),
    touched20: b.slice(-4).some((x, i, arr) => { const s = sma(c, 20, L - (arr.length - 1 - i)); return s && x.l <= s * 1.01; }) };
}
function detect(s, spy, T) {                                                    // which of the wanted setups this chart shows, best first
  const want = new Set(T.setups), up = s.price > s.sma50 && (s.sma200 == null || s.sma50 > s.sma200), found = [];
  if (want.has('breakout20') && s.price > s.prior20) found.push(['breakout20', 62, `closed at a new 20-day high (above $${r2(s.prior20)})`]);
  if (want.has('pullback') && up && s.touched20 && s.price > s.sma20 && s.price > s.open && s.price < s.sma20 * 1.04) found.push(['pullback', 60, `uptrend that dipped to its 20-day average ($${r2(s.sma20)}) and turned back up`]);
  if (want.has('leader') && up && s.ret20 > .08 && s.price > s.sma20 && spy && s.ret60 > spy.ret60) found.push(['leader', 56, `up ${(s.ret20 * 100).toFixed(0)}% in a month and beating the market`]);
  if (want.has('bounce') && Math.min(s.rsi, s.rsiPrev) < 35 && s.price > s.prevClose && s.price > s.open && (s.sma200 == null || s.price > s.sma200 * .9)) found.push(['bounce', 52, `dropped hard (speed meter ${Math.min(s.rsi, s.rsiPrev).toFixed(0)}) and closed up today`]);
  return found.sort((a, b) => b[1] - a[1]);
}
function planOf(s, T) {
  const trigger = r2(s.high + 0.01), stop = Math.floor((trigger - T.stop_atr * s.atr) * 100) / 100, risk = r2(trigger - stop);   // buy only if it trades back above that day's high
  return { trigger, stop, risk, target: r2(trigger + T.target_r * risk), R: T.target_r };
}
function chartScore(c, spy) {                                                   // the part of the score that comes from the chart alone (no headlines)
  const s = c.s; let sc = c.base;
  if (s.price > s.sma50) { sc += 6; c.reasons.push('above its 50-day average'); } else c.cautions.push('below its 50-day average');
  if (s.sma200 != null) { if (s.sma50 > s.sma200) { sc += 6; c.reasons.push('long-term trend is up'); } else { sc -= 4; c.cautions.push('long-term trend is down'); } }
  if (spy && c.sym !== 'SPY') { const rs = s.ret60 - spy.ret60; if (rs > 0) { sc += Math.min(10, rs * 60); c.reasons.push(`beat the market by ${(rs * 100).toFixed(0)} points over 3 months`); } else sc -= Math.min(6, -rs * 40); }
  if (s.relVol != null) { if (s.relVol > 1.3) { sc += Math.min(8, (s.relVol - 1) * 8); c.reasons.push(`${s.relVol.toFixed(1)}× normal volume today`); } else if (s.relVol < .7) { sc -= 4; c.cautions.push('light volume today'); } }
  if (s.rsi > 75) { sc -= 8; c.cautions.push(`ran up fast (speed meter ${s.rsi.toFixed(0)}): may pause`); }
  if (s.sma20 && (s.price - s.sma20) / s.atr > 3) { sc -= 8; c.cautions.push('stretched far above its 20-day average'); }
  if (spy && spy.price < spy.sma50) { sc -= 6; c.cautions.push('the overall market is below its 50-day average'); }
  if (c.also.length) { sc += 3; c.reasons.push(`also fits: ${c.also.join(', ')}`); }
  return sc;
}
const pts = sc => Math.max(0, Math.min(100, Math.round(sc)));
// Rerun the same rules on every day of the past year and see what each idea would have done. Costs no extra downloads: it uses the daily bars already fetched.
function replay(ctx) {
  const T = ctx.targets, sb = ctx.bars.SPY, out = []; if (!sb) return out;
  const ix = new Map(sb.map((b, i) => [b.d, i])), memo = new Map();
  const spyAt = d => { if (!memo.has(d)) { const i = ix.get(d); memo.set(d, i >= 200 ? measure('SPY', 'SPY', sb.slice(0, i + 1)) : null); } return memo.get(d); };
  for (const sym of ctx.symbols) { const b = ctx.bars[sym]; if (!b || b.length < 230) continue; const L = b.length - 1, cool = {};
    for (let i = Math.max(200, L - 252); i < L; i++) { const s = measure(sym, sym, b.slice(0, i + 1)); if (!s.atr || !s.sma50 || s.price < T.min_price || s.dollarVolM < T.min_dollar_volume_m) continue;
      const spy = spyAt(b[i].d), found = detect(s, spy, T); if (!found.length) continue;
      const setup = found[0][0]; if (cool[setup] > i) continue; cool[setup] = i + 3;                       // the same setup on back-to-back days is one idea, not three
      const c = { sym, s, base: found[0][1], reasons: [], cautions: [], also: found.slice(1).map(f => f[0]) }, p = planOf(s, T); if (!(p.risk > 0 && p.stop > 0)) continue;
      const f = memory.follow(p, b.slice(i + 1)); if (!f) continue;
      out.push({ sym, setup, asOf: b[i].d, score: pts(chartScore(c, spy)), up: !!(spy && spy.price > spy.sma50), src: 'replay', entered: f.entered, day: f.day || null, swing: f.swing || null }); } }
  return out;
}

// ---------- nodes ----------
const NODES = {
  async universe(ctx) {
    const extra = ctx.targets.use_watchlist ? (ctx.watch || []) : [];
    const own = [...new Set([...ctx.targets.symbols, ...extra].map(s => String(s).toUpperCase()).filter(s => SYM.test(s)))].slice(0, 40);
    ctx.symbols = [...new Set([...own, ...(ctx.targets.scan_wide ? WIDE : [])])];
    return `${ctx.symbols.length} stocks` + (ctx.targets.scan_wide ? ` (your ${own.length} plus the big-stock list)` : '');
  },
  async morning(ctx) {
    const got = await pool(FEEDS, 10, async f => (await feedLib.read(f.url, f.kind, 9000)).map(i => ({ title: i.title.slice(0, 200), link: i.link, t: i.t, src: i.by || f.name })));
    const ok = got.filter(Array.isArray), seen = new Set(); let items = [];
    for (const i of ok.flat()) { const k = i.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 70); if (seen.has(k)) continue; seen.add(k); items.push(i); }
    const fresh = h => items.filter(i => i.t && i.t >= Date.now() - h * 36e5); let use = fresh(20), hours = 20; if (use.length < 15) { use = fresh(72); hours = 72; }
    use.sort((a, b) => b.t - a.t); for (const i of use) { i.tone = toneOf(i.title); i.tickers = tickersIn(i.title); }
    const pos = use.filter(i => i.tone === 'pos').length, neg = use.filter(i => i.tone === 'neg').length, by = new Map();
    for (const i of use) for (const s of i.tickers) { const m = by.get(s) || { sym: s, count: 0, pos: 0, neg: 0, headlines: [] }; m.count++; if (i.tone === 'pos') m.pos++; if (i.tone === 'neg') m.neg++; if (m.headlines.length < 3) m.headlines.push({ title: i.title, link: i.link, src: i.src, tone: i.tone }); by.set(s, m); }
    const mentions = [...by.values()].sort((a, b) => b.count - a.count).slice(0, 10), added = mentions.filter(m => !ctx.symbols.includes(m.sym)).slice(0, 8).map(m => m.sym);
    ctx.symbols = [...ctx.symbols, ...added];
    ctx.brief = { hours, total: use.length, sources: ok.length, mood: { pos, neg, word: pos > neg * 1.4 ? 'leaning positive' : neg > pos * 1.4 ? 'leaning negative' : 'mixed' },
      topics: TOPICS.map(([n, re]) => [n, use.filter(i => re.test(i.title)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 5),
      mentions, added, headlines: topPicks(use).map(i => ({ title: i.title, link: i.link, src: i.src, t: i.t, tone: i.tone })) };
    if (!ok.length) throw new Error('no news feeds reachable');
    return `${use.length} headlines from ${ok.length} sources, ${mentions.length} stocks named${added.length ? `, added ${added.join(' ')}` : ''}`;
  },
  async quant(ctx) {
    const all = [...new Set(['SPY', 'QQQ', ...ctx.symbols])], got = await pool(all, 6, daily); ctx.stats = {}; ctx.bars = {}; ctx.skipped = [];
    all.forEach((s, i) => { if (got[i]?.error) ctx.skipped.push(`${s}: ${got[i].error}`); else { ctx.bars[s] = got[i].bars; ctx.stats[s] = measure(s, got[i].name, got[i].bars); } });
    ctx.spy = ctx.stats.SPY || null;
    return `${Object.keys(ctx.stats).length} measured${ctx.skipped.length ? `, ${ctx.skipped.length} skipped` : ''}`;
  },
  async setups(ctx) {
    const T = ctx.targets; ctx.cands = [];
    for (const sym of ctx.symbols) {
      const s = ctx.stats[sym]; if (!s || !s.atr || !s.sma50) continue;
      if (s.price < T.min_price || s.dollarVolM < T.min_dollar_volume_m) continue;
      const found = detect(s, ctx.spy, T);
      if (found.length) ctx.cands.push({ sym, s, setup: found[0][0], base: found[0][1], reasons: [found[0][2]], also: found.slice(1).map(f => SETUPS[f[0]]) });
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
    for (const c of ctx.cands) Object.assign(c, planOf(c.s, ctx.targets));
    ctx.cands = ctx.cands.filter(c => c.risk > 0 && c.stop > 0);
    return `${ctx.cands.length} plans`;
  },
  async recall(ctx) {                                                            // memory: replay the past year, check what happened to the ideas given before, and draw the lessons
    const past = replay(ctx); ctx.mem = ctx.memoryFile ? memory.load(ctx.memoryFile) : { v: 1, recs: [] };
    const today = memory.nyDay(Date.now() / 1000), checked = await memory.settle(ctx.mem, five, async sym => ctx.bars[sym] || (await daily(sym)).bars, today);
    if (ctx.memoryFile && checked) memory.save(ctx.memoryFile, ctx.mem);
    ctx.past = past; ctx.recs = [...past, ...ctx.mem.recs]; ctx.lessons = memory.lessons(ctx.recs);
    const a = ctx.lessons.all, real = ctx.mem.recs.filter(r => r.entered != null).length;
    return a && a.n ? `${past.length} replayed + ${real} real ideas: made money ${a.wins} of ${a.n} times` : 'no record yet';
  },
  async rank(ctx) {
    const T = ctx.targets, spy = ctx.spy, up = !!(spy && spy.price > spy.sma50);
    for (const c of ctx.cands) { c.cautions = []; const also = c.also; c.also = []; let sc = chartScore(c, spy); c.also = also;
      const pos = c.headlines.filter(h => h.tone === 'pos').length, neg = c.headlines.filter(h => h.tone === 'neg').length;
      if (pos > neg) { sc += 4; c.reasons.push('recent headlines lean positive'); } else if (neg > pos) { sc -= 8; c.cautions.push('recent headlines lean negative'); }
      if (c.avoid.length) { sc -= 25; c.cautions.push(`headline mentions: ${c.avoid.join(', ')}`); }
      const inNews = ctx.brief?.mentions.find(m => m.sym === c.sym);
      if (inNews) { sc += inNews.pos > inNews.neg ? 4 : inNews.neg > inNews.pos ? -4 : 1; c.reasons.push(`named in ${inNews.count} market headline${inNews.count === 1 ? '' : 's'} this morning`); }
      if (c.also.length) { sc += 3; c.reasons.push(`also fits: ${c.also.join(', ')}`); }
      c.before = pts(sc); const m = memory.adjust(ctx.lessons, { setup: c.setup, sym: c.sym, up }, SETUPS); c.mem = { delta: m.delta, before: c.before, notes: m.notes.map(n => n.text) };   // what the record says about ideas like this one
      for (const n of m.notes) if (n.d) (n.d < 0 ? c.cautions : c.reasons).push(n.text);
      c.score = pts(sc + m.delta); }
    const all = ctx.cands.length;
    ctx.ideas = ctx.cands.filter(c => c.score >= T.min_score).sort((a, b) => b.score - a.score).slice(0, T.max_ideas).map(c => (c.kept = true, {
      id: `${c.sym}-${c.setup}-${c.s.date}`, sym: c.sym, name: c.s.name, setup: c.setup, setupName: SETUPS[c.setup], score: c.score, asOf: c.s.date,
      price: r2(c.s.price), trigger: c.trigger, stop: c.stop, target: c.target, R: c.R, risk: c.risk, riskPct: r2(c.risk / c.trigger * 100),
      reasons: c.reasons, cautions: c.cautions, headlines: c.headlines, memory: c.mem,
      stats: { rsi: Math.round(c.s.rsi), ret20: r2(c.s.ret20 * 100), relVol: c.s.relVol && r2(c.s.relVol), vol20: Math.round(c.s.vol20 * 100), atr: r2(c.s.atr) } }));
    return `${ctx.ideas.length} of ${all} kept (score ≥ ${T.min_score})`;
  },
  async remember(ctx) {
    const n = ctx.memoryFile ? memory.remember(ctx.mem, ctx.cands, Date.now(), ctx.spy && ctx.spy.price > ctx.spy.sma50) : 0;
    if (n) memory.save(ctx.memoryFile, ctx.mem);
    ctx.memory = memory.summary(ctx.lessons, [...ctx.past, ...ctx.mem.recs], SETUPS);
    return ctx.memoryFile ? `${n} new idea${n === 1 ? '' : 's'} written down (${ctx.mem.recs.length} in memory)` : 'memory is off for this run';
  },
  async brief(ctx) {
    const B = ctx.brief; if (!B) return 'skipped';
    const spy = chartRead(ctx.stats.SPY), qqq = chartRead(ctx.stats.QQQ);
    B.market = { spy, qqq, line: `News is ${B.mood.word} (${B.mood.pos} upbeat vs ${B.mood.neg} downbeat headlines). ` + (spy ? `The market chart (SPY) is ${spy.text}${spy.above20 === false ? ' and under its 20-day average' : ''}.` : '') };
    const ideaSyms = new Set((ctx.ideas || []).map(i => i.sym));
    for (const m of B.mentions) { const c = chartRead(ctx.stats[m.sym]); m.chart = c; m.idea = ideaSyms.has(m.sym);
      const news = m.pos > m.neg ? 'good' : m.neg > m.pos ? 'bad' : 'mixed'; m.news = news;
      m.read = !c ? 'no chart data' : news === 'good' && c.trend === 'up' ? 'good news and a rising chart: they agree' : news === 'good' && c.trend === 'down' ? 'good news but the chart is still falling: wait for it to turn'
        : news === 'bad' && c.trend === 'up' ? 'bad news in an uptrend: watch if it holds its 50-day average' : news === 'bad' && c.trend === 'down' ? 'bad news and a falling chart: they agree, avoid for now'
        : news === 'mixed' ? `in the news, no clear tone; chart is ${c.trend === 'mixed' ? 'sideways' : c.trend === 'up' ? 'rising' : 'falling'}` : `${news} news, chart is sideways: no clear read`;
      m.agree = c && ((news === 'good' && c.trend === 'up') || (news === 'bad' && c.trend === 'down')) ? 'agree' : c && ((news === 'good' && c.trend === 'down') || (news === 'bad' && c.trend === 'up')) ? 'conflict' : ''; }
    return `${B.mentions.filter(m => m.chart).length} news stocks checked against their charts`;
  },
};
const ORDER = ['universe', 'morning', 'quant', 'setups', 'news', 'plan', 'recall', 'rank', 'remember', 'brief'];

async function run(targets, opts = {}) {
  const ctx = { targets: cleanTargets(targets), watch: opts.watch || [], ideas: [], memoryFile: opts.memoryFile || null }, trace = [], t0 = Date.now();
  for (const id of ORDER) { const t = Date.now(); let note, ok = true;
    try { note = await NODES[id](ctx); } catch (e) { ok = false; note = e.message; }
    trace.push({ id, what: NODE_INFO[id], ok, note, ms: Date.now() - t }); if (!ok) break; }
  return { at: Date.now(), ms: Date.now() - t0, source: opts.source || 'this Mac', studied: (ctx.symbols || []).length, ideas: ctx.ideas || [], brief: ctx.brief || null, memory: ctx.memory || null, trace, skipped: ctx.skipped || [], market: ctx.spy ? { spyAbove50: ctx.spy.price > ctx.spy.sma50, asOf: ctx.spy.date } : null,
    note: 'Ideas are research leads from past prices and headlines. They are not predictions or advice, and nothing is ordered automatically.' };
}
module.exports = { run, cleanTargets, DEFAULT_TARGETS, SETUPS, NODE_INFO, WIDE, _test: { daily, five, measure, detect, planOf, replay } };

if (require.main === module) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const tf = arg('--targets'), out = arg('--out'), mf = arg('--memory');
  run(tf ? JSON.parse(fs.readFileSync(tf, 'utf8')) : DEFAULT_TARGETS, { source: process.env.GITHUB_ACTIONS ? 'GitHub' : 'command line', memoryFile: mf }).then(r => {
    for (const s of r.trace) console.log(`${s.ok ? '✓' : '✗'} ${s.id.padEnd(9)} ${s.note} (${s.ms} ms)`);
    for (const i of r.ideas) console.log(`  ${String(i.score).padStart(3)}  ${i.sym.padEnd(6)} ${i.setupName.padEnd(22)} buy above ${i.trigger}  stop ${i.stop}  goal ${i.target}`);
    if (out) { fs.writeFileSync(out, JSON.stringify(r, null, 1)); console.log('wrote ' + out); }
  }).catch(e => { console.error(e); process.exit(1); });
}
