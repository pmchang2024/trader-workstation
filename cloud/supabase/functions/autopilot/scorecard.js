// The scorecard: what Autopilot's practice trades have added up to, after an estimate of trading costs, next to simply
// holding the whole market over the same days. It only reads from the broker (GET requests); it never places or changes an order.
//
// Each finished trade is written into the database once (ap_trades), so the record does not depend on how far back the
// broker's own history goes, and survives a reset of the practice account.

import { ny } from './rules.js';

export const COST_BPS = 5;    // an estimate, charged on each buy and each sell: half the spread plus slippage, as 5 hundredths of 1% of the money traded.
                              // The practice account charges nothing and fills at ideal prices, so without this the results would flatter themselves.
export const ENOUGH = 30;     // finished trades before the totals mean much: with fewer, luck decides most of it
export const MARKET = 'SPY';  // "the whole market": a fund that holds the 500 biggest US companies

const r2 = n => Math.round(n * 100) / 100, EPS = 1e-9, AUTO = 'twsauto-';
const DEAD = new Set(['canceled', 'expired', 'rejected']);
const howOf = o => o.type === 'limit' ? 'goal' : /stop/.test(o.type || '') ? 'stop' : 'close';   // sold at its goal, at its stop, or sold before the close (or by hand)

// Pure. Works out how one Autopilot buy ended, from the buy order and the sell orders in that stock that came after it.
// Returns what to write down, or null while the trade is still open.
export function settleOne(buy, sells = []) {
  if (!buy) return null;
  const bought = +buy.filled_qty || 0;
  if (!(bought > 0)) return DEAD.has(buy.status) ? { filled_qty: 0, exit_how: 'none', pl: 0 } : null;   // the order ended without buying anything
  const price = +buy.filled_avg_price, t0 = Date.parse(buy.filled_at || buy.submitted_at);
  const seen = new Set(), list = [];
  (function walk(l) { for (const o of l || []) { if (o && !seen.has(o.id)) { seen.add(o.id); list.push(o); } walk(o && o.legs); } })([...(buy.legs || []), ...sells]);
  const filled = list.filter(o => o.side === 'sell' && o.symbol === buy.symbol && +o.filled_qty > 0 && +o.filled_avg_price > 0)
    .map(o => ({ q: +o.filled_qty, p: +o.filled_avg_price, t: Date.parse(o.filled_at || o.updated_at || o.submitted_at), how: howOf(o) }))
    .filter(x => !(x.t < t0 - 1000)).sort((a, b) => a.t - b.t);
  let need = bought, value = 0, last = t0; const by = {};
  for (const x of filled) { if (need <= EPS) break; const q = Math.min(x.q, need); value += q * x.p; need -= q; last = Math.max(last, x.t); by[x.how] = (by[x.how] || 0) + q; }
  if (need > EPS || !(price > 0)) return null;                                    // some shares are still held
  const exit = value / bought, how = Object.entries(by).sort((a, b) => b[1] - a[1])[0][0];
  return { filled_qty: bought, buy_price: price, exit_price: exit, exit_t: new Date(last).toISOString(), exit_how: how, pl: r2((exit - price) * bought) };
}

// Pure. The totals from the finished trades.
//   done: rows from the database { day, sym, filled_qty, buy_price, exit_price, exit_t, exit_how, score, setup, setup_name }
//   open: Autopilot trades still held right now { n, pl };  equity: the account's value now;  market: { start, last } prices of the market fund
export function score({ done = [], open = { n: 0, pl: 0 }, equity = null, market = null, costBps = COST_BPS } = {}) {
  const t = done.filter(r => +r.filled_qty > 0 && +r.buy_price > 0 && +r.exit_price > 0).map(r => {
    const q = +r.filled_qty, buy = +r.buy_price, sell = +r.exit_price, gross = r2((sell - buy) * q), cost = r2((buy + sell) * q * costBps / 1e4);
    return { day: String(r.day).slice(0, 10), sym: r.sym, how: r.exit_how || 'close', score: r.score == null ? null : +r.score, setup: r.setup || r.setup_name || null, setupName: r.setup_name || r.setup || null, gross, cost, net: r2(gross - cost), t: Date.parse(r.exit_t) || 0 };
  }).sort((a, b) => a.t - b.t || (a.sym < b.sym ? -1 : 1));
  const sum = (l, k) => r2(l.reduce((a, x) => a + x[k], 0)), wins = t.filter(x => x.net > 0), losses = t.filter(x => x.net < 0);
  const gross = sum(t, 'gross'), costs = sum(t, 'cost'), net = r2(gross - costs), openPl = r2(+open.pl || 0), total = r2(net + openPl);
  let run = 0, peak = 0, dip = 0; for (const x of t) { run += x.net; peak = Math.max(peak, run); dip = Math.max(dip, peak - run); }   // the deepest fall from a high point
  const group = (rows, label) => ({ label, n: rows.length, wins: rows.filter(x => x.net > 0).length, net: sum(rows, 'net') });
  const byScore = [group(t.filter(x => x.score >= 90), '90 and up'), group(t.filter(x => x.score >= 80 && x.score < 90), '80 to 89'), group(t.filter(x => x.score >= 70 && x.score < 80), '70 to 79'),
    group(t.filter(x => x.score != null && x.score < 70), 'under 70'), group(t.filter(x => x.score == null), 'no score kept')].filter(g => g.n);
  const sm = new Map(); for (const x of t) { const k = x.setup || ''; if (!sm.has(k)) sm.set(k, { label: x.setupName || 'not recorded', rows: [] }); sm.get(k).rows.push(x); }
  const bySetup = [...sm.values()].map(g => group(g.rows, g.label)).sort((a, b) => (a.label === 'not recorded') - (b.label === 'not recorded') || b.n - a.n || (a.label < b.label ? -1 : 1));   // the kind of pattern that set each trade off
  const ended = {}; for (const x of t) ended[x.how] = (ended[x.how] || 0) + 1;
  const dm = new Map(); for (const x of t) { const d = dm.get(x.day) || { day: x.day, n: 0, net: 0 }; d.n++; d.net = r2(d.net + x.net); dm.set(x.day, d); }
  const pickOne = (l, f) => l.length ? (({ sym, day, net }) => ({ sym, day, net }))(l.reduce(f)) : null;

  // The same money, simply held in the market fund since Autopilot's first trade. "base" is the account as if Autopilot had never traded.
  let vs = null; const base = equity > 0 ? equity - gross - openPl : null;
  if (base > 0 && market && market.start > 0 && market.last > 0) { const m = market.last / market.start - 1; vs = { sym: MARKET, base: r2(base), pct: m * 100, usd: r2(base * m), autoPct: total / base * 100, diff: r2(total - base * m) }; }
  const n = t.length, verdict = !n ? 'none' : n < ENOUGH ? 'early' : vs ? (vs.diff >= 0 ? 'ahead' : 'behind') : total >= 0 ? 'up' : 'down';
  return { n, wins: wins.length, losses: losses.length, even: n - wins.length - losses.length, winRate: n ? wins.length / n : null,
    avgWin: wins.length ? r2(sum(wins, 'net') / wins.length) : null, avgLoss: losses.length ? r2(sum(losses, 'net') / losses.length) : null,
    gross, costs, net, costBps, open: { n: +open.n || 0, pl: openPl }, total, dip: r2(dip), best: pickOne(t, (a, x) => x.net > a.net ? x : a), worst: pickOne(t, (a, x) => x.net < a.net ? x : a),
    since: t.length ? t.reduce((a, x) => x.day < a ? x.day : a, t[0].day) : null, days: dm.size, lastDays: [...dm.values()].sort((a, b) => a.day < b.day ? 1 : -1).slice(0, 7),
    byScore, bySetup, ended, market: vs, enough: ENOUGH, verdict };
}

// Autopilot buys the broker knows about but the database has no note of (made by the Mac app's Autopilot, or before this
// record existed) get a note too, so the scorecard counts every Autopilot trade in the practice account. No idea score is known for those.
async function adopt(h) {
  const [orders, open, done] = await Promise.all([h.alpaca('GET', '/v2/orders?status=all&limit=500&direction=desc&nested=true'), h.db.openTrades(100), h.db.doneTrades()]);
  const known = new Set([...open, ...done].map(r => r.client_order_id)), leg = (o, k) => (o.legs || []).map(l => +l[k]).find(v => v > 0) || null;
  for (const o of orders) {
    if (!String(o.client_order_id || '').startsWith(AUTO) || o.side !== 'buy' || !(+o.filled_qty > 0) || known.has(o.client_order_id)) continue;
    await h.db.saveTrade({ client_order_id: o.client_order_id, day: ny(new Date(o.submitted_at)).date, sym: o.symbol, qty: +o.qty, entry: +o.filled_avg_price || null,
      stop: leg(o, 'stop_price'), target: leg(o, 'limit_price'), max_loss: null, score: null, order_id: o.id });
  }
}

// Looks up every Autopilot buy whose ending is not written down yet, and writes down the ones that have finished.
export async function settle(h, max = 25) {
  await adopt(h).catch(() => {});
  const open = await h.db.openTrades(max); let done = 0;
  for (const r of open) {
    try {
      const buy = r.order_id ? await h.alpaca('GET', `/v2/orders/${encodeURIComponent(r.order_id)}?nested=true`)
        : await h.alpaca('GET', `/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(r.client_order_id)}`);
      let sells = [];
      if (+buy.filled_qty > 0) {
        const after = new Date(Date.parse(buy.submitted_at) - 2000).toISOString();
        sells = await h.alpaca('GET', `/v2/orders?status=closed&symbols=${encodeURIComponent(buy.symbol)}&side=sell&after=${encodeURIComponent(after)}&direction=asc&limit=100&nested=false`);
      }
      const end = settleOne(buy, sells); if (end) { await h.db.settleTrade({ client_order_id: r.client_order_id, ...end }); done++; }
    } catch (e) {
      if (e.status === 404) { await h.db.settleTrade({ client_order_id: r.client_order_id, filled_qty: 0, exit_how: 'gone', pl: 0 }); done++; }   // the broker no longer has this order (the practice account was reset)
    }
  }
  return done;
}

// What the phone page shows.
export async function scorecard(h) {
  if (h.keys) await settle(h).catch(() => 0);
  const done = await h.db.doneTrades(), out = { at: h.now().toISOString() };
  let open = { n: 0, pl: 0 }, equity = null, market = null;
  if (h.keys) try {
    const [a, pos, still] = await Promise.all([h.alpaca('GET', '/v2/account'), h.alpaca('GET', '/v2/positions'), h.db.openTrades(100)]);
    equity = +a.equity; const mine = new Set(still.map(r => r.sym));
    for (const p of pos) if (mine.has(p.symbol)) { open.n++; open.pl += +p.unrealized_pl || 0; }
    const first = [...done, ...still].map(r => String(r.day).slice(0, 10)).sort()[0];
    if (first) market = await h.market(MARKET, first).catch(() => null);
  } catch (e) { out.brokerError = e.message; }
  return { ...out, ...score({ done, open, equity, market }) };
}
