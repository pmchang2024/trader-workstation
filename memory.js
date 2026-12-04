// Memory for the research agents: a record of past ideas, what happened to each one, and the lessons drawn from that record.
// Nothing here places a trade. It only reads prices and keeps a JSON file of ideas and their outcomes.
const fs = require('fs');

const HOLD = 10;                                                               // trading days for the "held longer" result
const LIVE_WEIGHT = 3;                                                         // a real idea the agent gave you counts 3x a replayed one
const F = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const nyDay = t => F.format(t * 1000);                                         // unix seconds -> 'YYYY-MM-DD' in New York
const r2 = n => Math.round(n * 100) / 100, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- what happened to one idea ----------
// p = { trigger, stop, target, risk }. bars = price bars AFTER the idea was made, oldest first, each { d: 'YYYY-MM-DD', o, h, l, c } (5-minute or daily).
// The idea is only good for the first trading day (like Autopilot): buy when the price crosses the buy level, but do not chase more than half the risk above it.
// Two results come back:
//   day   = sold at the stop, at the goal, or at that day's close, whichever came first (how Autopilot trades)
//   swing = the same trade held for up to 10 trading days
// Results are in R: +2 means it made twice what was risked, -1 means the stop was hit.
// With daily bars the order of events inside the first day is unknown, so it is estimated. Tested against exact 5-minute prices, the estimate agrees on most ideas.
const later = (b, p) => b.o <= p.stop ? ['stop', b.o] : b.l <= p.stop ? ['stop', p.stop] : b.h >= p.target ? ['goal', Math.max(p.target, b.o)] : null;
function follow(p, bars, today) {
  if (!bars.length) return null;
  const d0 = bars[0].d, chase = p.trigger + 0.5 * p.risk, over = d0 < (today || '9999') || bars.some(b => b.d > d0);
  let E = null, i = 0, out = null, ran = false, last = null;
  for (; i < bars.length && bars[i].d === d0; i++) { const b = bars[i]; if (b.h < p.trigger) continue;
    const atOpen = b.o >= p.trigger; if (atOpen && b.o > chase && b.l > chase) { ran = true; continue; }   // gapped up and never came back: not chased
    const clean = atOpen && b.o <= chase; E = clean ? b.o : atOpen ? chase : p.trigger; last = b;
    out = clean ? (b.l <= p.stop ? ['stop', p.stop] : b.h >= p.target ? ['goal', p.target] : null)
      : b.c <= p.stop ? ['stop', p.stop] : b.h >= p.target ? ['goal', p.target] : null;       // a low under the stop on a bar that closed above it is taken as coming before the buy (checked against 5-minute prices)
    i++; break; }
  if (E == null) return over ? { entered: false, ran, d0 } : null;             // never crossed the buy level that day
  const R = x => r2((x - E) / (E - p.stop));
  for (; !out && i < bars.length && bars[i].d === d0; i++) { last = bars[i]; out = later(last, p); }
  if (!out && !over) return null;                                              // bought, and the first day is still going
  const day = out ? { how: out[0], R: R(out[1]) } : { how: 'close', R: R(last.c) };
  let swing = out ? { ...day, days: 0 } : null, days = 0, cur = d0;
  for (; !swing && i < bars.length; i++) { const b = bars[i];
    if (b.d !== cur) { if (days === HOLD) { swing = { how: 'time', R: R(last.c), days }; break; } cur = b.d; days++; }
    const o = later(b, p); if (o) swing = { how: o[0], R: R(o[1]), days }; last = b; }
  return { entered: true, E: r2(E), d0, day, swing };
}

// ---------- the record on disk ----------
const load = file => { try { const m = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(m.recs)) return m; } catch (e) {} return { v: 1, recs: [] }; };
const save = (file, mem) => { mem.recs = mem.recs.slice(-5000); fs.writeFileSync(file, JSON.stringify(mem)); };
function remember(mem, cands, at, up) {                                        // write down today's ideas (kept or not) so their outcome can be checked later
  const have = new Set(mem.recs.map(r => r.id)); let n = 0;
  for (const c of cands) { const id = `${c.sym}-${c.setup}-${c.s.date}`; if (have.has(id)) continue; have.add(id); n++;
    mem.recs.push({ id, sym: c.sym, setup: c.setup, asOf: c.s.date, at, score: c.score, kept: !!c.kept, trigger: c.trigger, stop: c.stop, target: c.target, risk: c.risk, up: !!up, src: 'live', entered: null, day: null, swing: null }); }
  return n;
}
// Look up what happened to remembered ideas that are still open. get5(sym) -> 5-minute bars for the last month (exact), getD(sym) -> daily bars (fallback).
async function settle(mem, get5, getD, today) {
  const open = mem.recs.filter(r => !r.stale && (r.entered == null || (r.entered && !r.swing))); let done = 0;
  const cache = new Map(), bars = (k, fn, sym) => { if (!cache.has(k + sym)) cache.set(k + sym, fn(sym).catch(() => null)); return cache.get(k + sym); };
  const need = [...new Set(open.filter(r => Date.now() - r.at <= 45 * 864e5).map(r => r.sym))]; let k = 0;                 // warm the cache, six stocks at a time
  await Promise.all(Array.from({ length: 6 }, async () => { while (k < need.length) await bars('5', get5, need[k++]); }));
  for (const r of open) {
    if (Date.now() - r.at > 45 * 864e5) { r.stale = true; continue; }
    const m5 = await bars('5', get5, r.sym); let after = null;
    if (m5 && m5.length && m5[0].t * 1000 <= r.at) after = m5.filter(b => b.t * 1000 > r.at);            // 5-minute bars cover the whole life of the idea
    else { const d = await bars('d', getD, r.sym); if (d) after = d.filter(b => b.d > r.asOf); }
    if (!after) continue; const f = follow(r, after, today); if (!f) continue;
    if (r.entered == null) done++; r.entered = f.entered; r.d0 = f.d0;
    if (f.entered) { r.E = f.E; r.day = f.day; r.swing = f.swing; } else r.ran = f.ran;
  }
  return done;
}

// ---------- lessons ----------
const band = s => s >= 70 ? 'hi' : s >= 60 ? 'mid' : 'lo';
function lessons(recs) {
  const G = {};
  const bump = (k, r) => { const g = G[k] || (G[k] = { seen: 0, n: 0, wins: 0, goal: 0, stop: 0, live: 0, w: 0, sum: 0, sw: 0, ssum: 0 }); g.seen++; if (!r.entered) return;
    const w = r.src === 'live' ? LIVE_WEIGHT : 1; g.n++; g.w += w; g.sum += r.day.R * w; if (r.day.R > 0) g.wins++; if (r.day.how === 'goal') g.goal++; if (r.day.how === 'stop') g.stop++; if (r.src === 'live') g.live++;
    if (r.swing) { g.sw += w; g.ssum += r.swing.R * w; } };
  for (const r of recs) { if (r.entered == null || r.stale || (r.entered && !r.day)) continue;
    for (const k of ['all', 's:' + r.setup, `s:${r.setup}|${r.up ? 'up' : 'dn'}`, 'y:' + r.sym, 'b:' + band(r.score), r.up ? 'm:up' : 'm:dn']) bump(k, r); }
  for (const g of Object.values(G)) { g.avg = g.w ? r2(g.sum / g.w) : 0; g.swing = g.sw ? r2(g.ssum / g.sw) : null; delete g.w; delete g.sum; delete g.sw; delete g.ssum; }
  return G;
}
// How much the record should move a new idea's score. Small on purpose: averages from few trades are pulled toward zero, and the change is capped.
function adjust(L, c, names) {
  const out = { delta: 0, notes: [] }; if (!L) return out;
  const sign = n => (n >= 0 ? '+' : '') + n, pick = g => g && g.n >= 15 ? g : null;
  const gm = pick(L[`s:${c.setup}|${c.up ? 'up' : 'dn'}`]), g = gm || pick(L['s:' + c.setup]);
  if (g) { const d = clamp(Math.round(g.avg * g.n / (g.n + 25) * 25), -8, 8); out.delta += d;
    out.notes.push({ d, text: `track record: "${names[c.setup]}" ideas${gm ? (c.up ? ' in a rising market' : ' in a falling market') : ''} made money ${g.wins} of ${g.n} times, on average ${sign(g.avg)}× the risk (score ${sign(d)})` }); }
  const y = L['y:' + c.sym];
  if (y && y.n >= 6) { const d = clamp(Math.round(y.avg * y.n / (y.n + 10) * 15), -4, 4); out.delta += d;
    if (d) out.notes.push({ d, text: `track record: ideas on ${c.sym} made money ${y.wins} of ${y.n} times (score ${sign(d)})` }); }
  return out;
}
// The table the app shows.
function summary(L, recs, names) {
  const row = (k, name) => { const g = L[k]; return g ? { key: k, name, seen: g.seen, n: g.n, wins: g.wins, goal: g.goal, stop: g.stop, live: g.live, avg: g.avg, swing: g.swing } : { key: k, name, seen: 0, n: 0, wins: 0, goal: 0, stop: 0, live: 0, avg: 0, swing: null }; };
  const live = recs.filter(r => r.src === 'live');
  return { replayed: recs.filter(r => r.src === 'replay').length, live: live.length, liveDone: live.filter(r => r.entered != null).length,
    all: row('all', 'Every idea'), setups: Object.keys(names).map(k => ({ ...row('s:' + k, names[k]), up: row(`s:${k}|up`, 'rising market'), dn: row(`s:${k}|dn`, 'falling market') })),
    bands: [row('b:hi', 'Score 70 and up'), row('b:mid', 'Score 60 to 69'), row('b:lo', 'Score under 60')], market: [row('m:up', 'Market rising'), row('m:dn', 'Market falling')],
    recent: live.filter(r => r.entered != null).slice(-10).reverse().map(r => ({ sym: r.sym, setup: names[r.setup] || r.setup, asOf: r.asOf, score: r.score, kept: r.kept, entered: r.entered, ran: !!r.ran, day: r.day, swing: r.swing })),
    note: 'Replayed results rerun the same rules over the past year on the stocks on your list today, using daily prices, so they are estimates and flatter the past a little. Real ideas are checked against 5-minute prices and count three times as much. A record describes the past; it does not promise the future.' };
}
module.exports = { HOLD, nyDay, follow, load, save, remember, settle, lessons, adjust, summary };
