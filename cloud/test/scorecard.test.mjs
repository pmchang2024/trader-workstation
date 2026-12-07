// Checks the scorecard's sums with made-up trades. No network, no keys.
//   node cloud/test/scorecard.test.mjs
import assert from 'node:assert/strict';
import { settleOne, score, COST_BPS, ENOUGH } from '../supabase/functions/autopilot/scorecard.js';

let n = 0; function test(name, fn) { fn(); n++; console.log('ok  ' + name); }
const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 7, h + 5, m)).toISOString();
const buy = (o = {}) => ({ id: 'b1', symbol: 'NVDA', side: 'buy', type: 'market', status: 'filled', qty: '10', filled_qty: '10', filled_avg_price: '100', submitted_at: at(10), filled_at: at(10), legs: [], ...o });
const sell = (o = {}) => ({ id: 's' + Math.random(), symbol: 'NVDA', side: 'sell', type: 'limit', status: 'filled', filled_qty: '10', filled_avg_price: '102', filled_at: at(11), ...o });
const row = (o = {}) => ({ day: '2026-12-07', sym: 'NVDA', filled_qty: 10, buy_price: 100, exit_price: 102, exit_t: at(11), exit_how: 'goal', score: 85, ...o });

test('a trade that reached its goal', () => {
  const e = settleOne(buy({ legs: [sell({ id: 'tp' }), sell({ id: 'sl', type: 'stop', status: 'canceled', filled_qty: '0', filled_avg_price: null })] }));
  assert.deepEqual(e, { filled_qty: 10, buy_price: 100, exit_price: 102, exit_t: at(11), exit_how: 'goal', pl: 20 });
});
test('a trade stopped out, found in the list of sells and not counted twice', () => {
  const s = sell({ id: 'sl', type: 'stop', filled_avg_price: '98.90' });
  const e = settleOne(buy({ legs: [s] }), [s, sell({ id: 'tp', status: 'canceled', filled_qty: '0' })]);
  assert.equal(e.exit_how, 'stop'); assert.equal(e.pl, -11); assert.equal(e.exit_price, 98.9);
});
test('sold before the close: the stop and goal were cancelled, a plain sell ended it', () => {
  const e = settleOne(buy(), [sell({ type: 'market', filled_avg_price: '100.50', filled_at: at(15, 55) })]);
  assert.equal(e.exit_how, 'close'); assert.equal(e.pl, 5); assert.equal(e.exit_t, at(15, 55));
});
test('sold in two pieces: the average price, and how most of it ended', () => {
  const e = settleOne(buy(), [sell({ filled_qty: '6', filled_avg_price: '102', filled_at: at(11) }), sell({ type: 'market', filled_qty: '4', filled_avg_price: '101', filled_at: at(15, 55) })]);
  assert.equal(e.exit_how, 'goal'); assert.equal(+e.exit_price.toFixed(4), 101.6); assert.equal(e.pl, 16); assert.equal(e.exit_t, at(15, 55));
});
test('still open: nothing is written down', () => {
  assert.equal(settleOne(buy(), []), null);
  assert.equal(settleOne(buy(), [sell({ filled_qty: '4' })]), null, 'only part sold');
  assert.equal(settleOne(buy({ status: 'new', filled_qty: '0', filled_avg_price: null })), null, 'not bought yet');
  assert.equal(settleOne(null), null);
});
test('sells that cannot belong to this buy are left out', () => {
  assert.equal(settleOne(buy(), [sell({ filled_at: at(9, 40) })]), null, 'sold before it was bought');
  assert.equal(settleOne(buy(), [sell({ symbol: 'AMD' })]), null, 'another stock');
  assert.equal(settleOne(buy(), [{ ...sell(), side: 'buy' }]), null, 'a buy');
  const e = settleOne(buy(), [sell({ filled_qty: '10', filled_at: at(11) }), sell({ filled_qty: '10', filled_avg_price: '150', filled_at: at(12) })]);
  assert.equal(e.pl, 20, 'a later sell of the same stock belongs to a later trade');
});
test('an order that ended without buying anything counts as no trade', () => {
  assert.deepEqual(settleOne(buy({ status: 'canceled', filled_qty: '0', filled_avg_price: null })), { filled_qty: 0, exit_how: 'none', pl: 0 });
});

test('no trades yet', () => {
  const s = score({ equity: 100000, market: { start: 600, last: 606 } });
  assert.equal(s.n, 0); assert.equal(s.verdict, 'none'); assert.equal(s.total, 0); assert.equal(s.winRate, null); assert.equal(s.since, null); assert.deepEqual(s.byScore, []);
});
test('costs are taken off every trade, on the buy and on the sell', () => {
  const s = score({ done: [row()] });
  assert.equal(s.gross, 20); assert.equal(s.costs, r((1000 + 1020) * COST_BPS / 1e4)); assert.equal(s.costs, 1.01); assert.equal(s.net, 18.99); assert.equal(s.costBps, 5);
});
test('a tiny gain that costs turn into a loss is counted as a loss', () => {
  const s = score({ done: [row({ exit_price: 100.05 })] });   // +$0.50 before costs, about $1.00 of costs
  assert.equal(s.gross, 0.5); assert.equal(s.net, -0.5); assert.equal(s.wins, 0); assert.equal(s.losses, 1);
});
test('wins, losses, averages, best, worst and the deepest dip', () => {
  const s = score({ done: [row({ sym: 'A', exit_price: 104, exit_t: at(10) }), row({ sym: 'B', exit_price: 98, exit_t: at(11), exit_how: 'stop' }), row({ sym: 'C', exit_price: 94, exit_t: at(12), exit_how: 'stop' }),
    row({ sym: 'D', exit_price: 108, exit_t: at(13), exit_how: 'close', day: '2026-12-08' })] });
  assert.equal(s.n, 4); assert.equal(s.wins, 2); assert.equal(s.losses, 2); assert.equal(s.winRate, .5);
  assert.equal(s.gross, 40 - 20 - 60 + 80); assert.equal(s.costs, r(1.02 + .99 + .97 + 1.04)); assert.equal(s.net, r(40 - 4.02));
  assert.equal(s.avgWin, 58.97); assert.equal(s.avgLoss, -40.98);              // each after its own costs: +38.98 and +78.96, -20.99 and -60.97
  assert.equal(s.best.sym, 'D'); assert.equal(s.worst.sym, 'C');
  assert.equal(s.dip, 81.96, 'two losses in a row after the first win');
  assert.deepEqual(s.ended, { goal: 1, stop: 2, close: 1 }); assert.equal(s.days, 2); assert.equal(s.since, '2026-12-07'); assert.equal(s.lastDays[0].day, '2026-12-08');
});
test('results are grouped by the idea score, best group first', () => {
  const s = score({ done: [row({ score: 92 }), row({ score: 81, exit_price: 99 }), row({ score: 88 }), row({ score: 70 }), row({ score: null })] });
  assert.deepEqual(s.byScore.map(g => [g.label, g.n, g.wins]), [['90 and up', 1, 1], ['80 to 89', 2, 1], ['70 to 79', 1, 1], ['no score kept', 1, 1]]);
});
test('results are grouped by the kind of setup, most trades first, unrecorded ones last', () => {
  const s = score({ done: [row({ setup: 'breakout20', setup_name: 'New 20-day high' }), row({ setup: 'pullback', setup_name: 'Dip in an uptrend', exit_price: 99 }), row({ setup: 'breakout20', setup_name: 'New 20-day high', exit_price: 99 }), row(), row({ setup: 'leader' })] });
  assert.deepEqual(s.bySetup.map(g => [g.label, g.n, g.wins]), [['New 20-day high', 2, 1], ['Dip in an uptrend', 1, 0], ['leader', 1, 1], ['not recorded', 1, 1]]);
  assert.equal(s.bySetup[0].net, 7.99);                                        // +18.99 and -11.00, each after its own costs assert.deepEqual(score().bySetup, []);
});
test('compared with holding the market: the same money, the same days', () => {
  const s = score({ done: [row()], open: { n: 1, pl: 30 }, equity: 100050, market: { start: 600, last: 606 } });   // the account holds +$20 finished and +$30 still open
  assert.equal(s.market.base, 100000); assert.equal(s.market.usd, 1000); assert.equal(+s.market.pct.toFixed(4), 1);
  assert.equal(s.total, 48.99); assert.equal(s.market.diff, r(48.99 - 1000)); assert.equal(+s.market.autoPct.toFixed(5), 0.04899);
  assert.equal(score({ done: [row()], equity: 100020 }).market, null, 'no market prices, no comparison');
});
test('too few trades says so; with enough, it says ahead or behind', () => {
  const many = k => Array.from({ length: k }, (_, i) => row({ sym: 'S' + i, exit_t: at(10, i) }));
  assert.equal(score({ done: many(ENOUGH - 1), equity: 100000, market: { start: 600, last: 606 } }).verdict, 'early');
  assert.equal(score({ done: many(ENOUGH), equity: 100000 + 20 * ENOUGH, market: { start: 600, last: 606 } }).verdict, 'behind');   // about +$570 against the market's +$1,000
  assert.equal(score({ done: many(ENOUGH), equity: 100000 + 20 * ENOUGH, market: { start: 600, last: 594 } }).verdict, 'ahead');
  assert.equal(score({ done: many(ENOUGH) }).verdict, 'up');
  assert.equal(score({ done: many(ENOUGH).map(x => ({ ...x, exit_price: 99 })) }).verdict, 'down');
});
test('rows that never bought anything, or have no prices, are ignored', () => {
  const s = score({ done: [row(), { day: '2026-12-07', sym: 'X', filled_qty: 0, exit_how: 'none' }, row({ exit_price: null })] });
  assert.equal(s.n, 1);
});

function r(x) { return Math.round(x * 100) / 100; }
console.log(`\n${n} checks passed`);
