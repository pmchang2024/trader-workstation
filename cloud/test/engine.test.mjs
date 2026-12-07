// Runs the cloud Autopilot against a pretend broker and a pretend database, on this Mac, with no network and no keys.
//   node cloud/test/engine.test.mjs
import assert from 'node:assert/strict';
import { tick, control, status } from '../supabase/functions/autopilot/engine.js';
import { T, IDEA, world } from './pretend.mjs';

const kinds = W => W.events.map(e => e.kind);
let n = 0; async function test(name, fn) { await fn(); n++; console.log('ok  ' + name); }

await test('off: nothing runs and the broker is never called', async () => {
  const W = world(); const r = await tick(W.h);
  assert.equal(r.ran, false); assert.equal(W.calls.length, 0);
});
await test('no keys on the server: start is refused, and a running Autopilot switches itself off', async () => {
  const W = world({ keys: false });
  await assert.rejects(control(W.h, 'start'), /keys are not set/);
  W.state.mode = 'on'; await tick(W.h);
  assert.equal(W.state.mode, 'off'); assert.equal(W.posts, 0); assert.equal(W.state.tick_lock, null);
});
await test('market closed: waits, and sleeps until the open', async () => {
  const W = world({ open: false }); W.state.mode = 'on'; await tick(W.h);
  assert.match(W.state.mem.status, /waiting for the market to open/); assert.ok(Date.parse(W.state.next_check) > W.h.now().getTime()); assert.equal(W.posts, 0);
});
await test('buys one idea above its buy level, with a stop and goal, and a fixed order name', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100), IDEA('AMD', 200, 75)] }, prices: { NVDA: 100.2, AMD: 199 } });
  await control(W.h, 'start');
  assert.equal(W.state.mode, 'on'); assert.equal(W.posts, 1);
  const o = W.orders[0]; assert.equal(o.client_order_id, 'twsauto-20261207-NVDA'); assert.equal(o.legs.length, 2);
  assert.equal(o.qty, '24');                                                   // the smallest of: $50 risk / $1.20 a share (41), half of the $5,000 budget (24), the $4,000 order cap (39)
  assert.ok(W.trades.has('twsauto-20261207-NVDA')); assert.ok(kinds(W).includes('buy'));
  await tick(W.h); await tick(W.h);
  assert.equal(W.posts, 1, 'the same stock is not bought twice, and AMD is still under its buy level');
  assert.match(W.state.mem.status, /watching 1 idea: AMD/);
});
await test('restart between the order and the note: no duplicate, nothing lost', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } }); W.state.mode = 'on'; W.failSave = 1;
  await tick(W.h);
  assert.equal(W.posts, 1); assert.equal(W.trades.size, 0); assert.match(W.state.mem.status, /^error/); assert.equal(W.state.tick_lock, null);
  await tick(W.h); await tick(W.h);
  assert.equal(W.posts, 1, 'no second order'); assert.equal(W.trades.size, 1, 'the trade was written down from Alpaca\'s record');
  assert.equal(W.events.filter(e => e.kind === 'buy').length, 1);
});
await test('even if our own checks miss it, Alpaca refuses a repeat of the same order name', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } }); W.state.mode = 'on';
  await tick(W.h); assert.equal(W.posts, 1);
  W.positions = []; W.hideOrders = true;                                       // pretend our view of today's orders and positions is empty
  await tick(W.h);
  assert.equal(W.posts, 2); assert.equal(W.orders.filter(o => o.side === 'buy').length, 1, 'the second attempt was refused');
  assert.doesNotMatch(W.state.mem.status, /^error/);
});
await test('paused: no new buys, but it still sells before the close', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100), IDEA('AMD', 200)] }, prices: { NVDA: 100.2, AMD: 199 } });
  await control(W.h, 'start'); assert.equal(W.posts, 1);
  await control(W.h, 'pause'); W.prices.AMD = 200.5; await tick(W.h);
  assert.equal(W.posts, 1); assert.match(W.state.mem.status, /^paused/);
  W.positions.push({ symbol: 'MINE', qty: '3', avg_entry_price: '10', current_price: '10', market_value: '30', unrealized_pl: '0', unrealized_plpc: '0' });   // a position you bought yourself
  W.set(T(15, 56)); await tick(W.h);
  assert.deepEqual(W.positions.map(p => p.symbol), ['MINE'], 'Autopilot sold its own trade and left yours alone');
  assert.ok(kinds(W).includes('flat')); assert.match(W.state.mem.status, /flat for the day/);
});
await test('stop: off means off, and open trades keep their stop and goal', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } });
  await control(W.h, 'start'); await control(W.h, 'stop');
  const before = W.calls.length; W.set(T(15, 56)); await tick(W.h);
  assert.equal(W.calls.length, before); assert.equal(W.positions.length, 1); assert.equal(W.orders.filter(o => o.status === 'new' || o.status === 'held').length, 2);
});
await test('emergency stop: off, every order cancelled, everything sold, and no restart until it is reset', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } });
  await control(W.h, 'start'); assert.equal(W.positions.length, 1);
  const s = await control(W.h, 'estop');
  assert.equal(s.mode, 'off'); assert.equal(s.estop, true); assert.equal(W.positions.length, 0); assert.equal(W.orders.filter(o => o.status === 'new' || o.status === 'held').length, 0);
  await assert.rejects(control(W.h, 'start'), /emergency stop is set/);
  await control(W.h, 'reset'); assert.equal(W.state.estop, false); assert.equal(W.state.mode, 'off');
});
await test('emergency stop pressed while a check is running: that check does not buy', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } }); W.state.mode = 'on';
  let reads = 0; W.onState = () => { if (++reads === 1) { W.state.mode = 'off'; W.state.estop = true; } };   // pressed right after the check started
  await tick(W.h);
  assert.equal(W.posts, 0);
});
await test('limits hold: trades a day, the daily loss, the entry window, stale ideas', async () => {
  let W = world({ ideas: { ideas: [IDEA('A', 100), IDEA('B', 100), IDEA('C', 100), IDEA('D', 100)] }, prices: { A: 100.2, B: 100.2, C: 100.2, D: 100.2 } }); W.state.mode = 'on'; W.state.cfg = { max_trades_per_day: 3 };
  for (let i = 0; i < 6; i++) await tick(W.h);
  assert.equal(W.posts, 3); assert.match(W.state.mem.status, /daily trade limit reached \(3\)/);
  W = world({ ideas: { ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; W.acct.equity = '99800'; await tick(W.h);
  assert.equal(W.posts, 0); assert.match(W.state.mem.status, /daily loss limit hit/);
  W = world({ at: T(9, 40), ideas: { ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; await tick(W.h);
  assert.equal(W.posts, 0); assert.match(W.state.mem.status, /waiting for 09:45 ET/);
  W = world({ at: T(15, 31), ideas: { ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; await tick(W.h);
  assert.equal(W.posts, 0); assert.match(W.state.mem.status, /entry window closed/);
  W = world({ ideas: { at: T(10, 30).getTime() - 31 * 36e5, ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; await tick(W.h);
  assert.equal(W.posts, 0); assert.match(W.state.mem.status, /ideas are stale/);
  W = world({ ideas: null }); W.state.mode = 'on'; await tick(W.h); assert.match(W.state.mem.status, /ideas are stale/);
});
await test('rules from the phone are cleaned and capped on the server', async () => {
  const W = world(); const s = await control(W.h, 'rules', { cfg: { max_trades_per_day: 50, max_loss_per_trade_usd: -5, flat_by: 'soon' }, minScore: 500 });
  assert.equal(s.limits.trades, 50); assert.equal(s.cfg.max_loss_per_trade_usd, 50); assert.equal(s.cfg.flat_by, '15:55'); assert.equal(s.minScore, 100);
});
await test('no fixed number of trades a day unless one is set: the other limits decide', async () => {
  const syms = 'ABCDEFGH'.split(''), ideas = { ideas: syms.map(s => IDEA(s, 100)) }, prices = Object.fromEntries(syms.map(s => [s, 100.2]));
  let W = world({ ideas, prices }); W.state.mode = 'on'; W.state.cfg = { max_daily_loss_usd: 1000 };
  for (let i = 0; i < 12; i++) await tick(W.h);
  assert.equal(W.posts, 8, 'all eight ideas bought, one per check, one per stock'); assert.match(W.state.mem.status, /no ideas scoring 70\+ left/);
  assert.equal((await status(W.h)).limits.trades, null);
  W = world({ ideas, prices }); W.state.mode = 'on';                             // default Rules: the $150 a day at risk still stops it
  for (let i = 0; i < 12; i++) await tick(W.h);
  assert.equal(W.posts, 5); assert.equal(W.state.mem.watch.find(x => x.verdict === 'budget').why, 'would go over the loss limit for today');
  W = world(); let s = await control(W.h, 'rules', { cfg: { max_trades_per_day: 0 } }); assert.equal(s.limits.trades, null); assert.equal(s.cfg.max_trades_per_day, 0);
  assert.match(W.events.at(-1).body, /no limit on trades a day/);
  s = await control(W.h, 'rules', { cfg: { max_trades_per_day: '4' } }); assert.equal(s.limits.trades, 4);
  s = await control(W.h, 'rules', { cfg: { max_trades_per_day: '' } }); assert.equal(s.limits.trades, null);
});
await test('money limits can follow the account balance, as shares of it', async () => {
  const pc = { follow: true, use_pct: 100, max_position_pct: 10, risk_trade_pct: 1, risk_day_pct: 5 };
  let W = world({ ideas: { ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; W.state.cfg = pc; await tick(W.h);
  assert.equal(W.orders[0].qty, '99');                                         // 10% of $100,000 is $10,000 in one stock; the 1% ($1,000) at risk would allow more
  let s = await status(W.h); assert.equal(s.limits.lossEach, 1000); assert.equal(s.limits.lossDay, 5000); assert.equal(s.limits.each, 10000); assert.equal(s.limits.follow, true);
  W = world({ ideas: { ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; W.state.cfg = pc; W.acct.equity = '50000'; W.acct.last_equity = '50000'; await tick(W.h);
  assert.equal(W.orders[0].qty, '49'); s = await status(W.h); assert.equal(s.limits.lossEach, 500); assert.equal(s.limits.lossDay, 2500);   // half the balance, half the size
  W = world({ ideas: { ideas: [IDEA('A', 100)] }, prices: { A: 100.2 } }); W.state.mode = 'on'; W.state.cfg = pc; W.acct.equity = '94900'; await tick(W.h);
  assert.equal(W.posts, 0); assert.match(W.state.mem.status, /daily loss limit hit/);   // down more than 5% of the morning balance
  W = world(); s = await control(W.h, 'rules', { cfg: { follow: true, risk_trade_pct: 99, risk_day_pct: -1, use_pct: 'x' } });
  assert.equal(s.cfg.risk_trade_pct, 5); assert.equal(s.cfg.risk_day_pct, 5); assert.equal(s.cfg.use_pct, 100); assert.equal(s.cfg.max_loss_per_trade_usd, 5000);   // capped, defaulted, and the dollars saved alongside
  assert.match(W.events.at(-1).body, /sized to the account: 5% a trade, 5% a day, using 100% of it/);
  s = await control(W.h, 'rules', { cfg: { follow: false, max_loss_per_trade_usd: 75 } }); assert.equal(s.limits.follow, false); assert.equal(s.limits.lossEach, 75);
  W = world({ keys: false }); W.state.cfg = pc; s = await status(W.h); assert.equal(s.limits.follow, true);   // no broker: it still answers
});
await test('status shows the account, positions with their stop and goal, and never a key', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } });
  const s = await control(W.h, 'start');
  assert.equal(s.positions[0].sym, 'NVDA'); assert.equal(s.positions[0].stop, 99); assert.equal(s.positions[0].target, 102); assert.equal(s.account.equity, 100000);
  assert.doesNotMatch(JSON.stringify(s), /APCA|secret/i);
  await assert.rejects(control(W.h, 'sell-everything'), /Unknown action/);
  assert.equal((await status(W.h)).mode, 'on');
});
await test('scorecard: a trade that reached its goal is written down once and counted after costs', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100, 86)] }, prices: { NVDA: 100.2 } });
  await control(W.h, 'start');
  let s = await control(W.h, 'score');
  assert.equal(s.n, 0); assert.equal(s.verdict, 'none'); assert.equal(s.open.n, 1, 'the trade is still open');
  W.set(T(11, 15)); W.hit('NVDA', 'tp', 102);
  const posts = W.posts; s = await control(W.h, 'score');
  assert.equal(W.posts, posts, 'the scorecard only reads');
  const row = W.trades.get('twsauto-20261207-NVDA');
  assert.equal(row.setup, 'tst'); assert.equal(row.setup_name, 'test'); assert.equal(row.idea_id, 'NVDA-test');   // written down when it was bought
  assert.deepEqual(s.bySetup.map(g => [g.label, g.n]), [['test', 1]]);
  assert.equal(row.settled, true); assert.equal(row.exit_how, 'goal'); assert.equal(row.buy_price, 100.2); assert.equal(row.exit_price, 102); assert.equal(row.pl, 43.2);   // 24 shares
  assert.equal(s.n, 1); assert.equal(s.wins, 1); assert.equal(s.gross, 43.2); assert.equal(s.costs, 2.43); assert.equal(s.net, 40.77); assert.equal(s.open.n, 0);
  assert.equal(s.verdict, 'early'); assert.equal(s.since, '2026-12-07'); assert.deepEqual(s.byScore.map(g => g.label), ['80 to 89']); assert.equal(s.market.sym, 'SPY');
  row.exit_price = 999; s = await control(W.h, 'score');
  assert.equal(s.n, 1); assert.equal(row.exit_price, 999, 'a finished trade is never worked out a second time');
});
await test('scorecard: trades sold before the close are written down by the first check after the market shuts', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } });
  await control(W.h, 'start'); W.prices.NVDA = 99.7; W.set(T(15, 56)); await tick(W.h);
  assert.equal(W.trades.get('twsauto-20261207-NVDA').settled, undefined);
  W.open = false; W.set(T(16, 1)); await tick(W.h);
  const row = W.trades.get('twsauto-20261207-NVDA');
  assert.equal(row.settled, true); assert.equal(row.exit_how, 'close'); assert.equal(row.pl, -12);
  const s = await control(W.h, 'score'); assert.equal(s.losses, 1); assert.deepEqual(s.ended, { close: 1 });
});
await test('scorecard: an Autopilot trade the database never heard of is found at the broker and counted', async () => {
  const W = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 } });
  await control(W.h, 'start'); W.hit('NVDA', 'sl', 99); W.trades.clear();       // as if the Mac app's Autopilot had made the trade
  W.orders.unshift({ id: 'mine', client_order_id: 'tws-123', symbol: 'AAPL', side: 'buy', type: 'market', qty: '5', filled_qty: '5', filled_avg_price: '200', status: 'filled', submitted_at: T(10, 0).toISOString(), filled_at: T(10, 0).toISOString() });
  const s = await control(W.h, 'score');
  assert.equal(s.n, 1, 'your own trades are not Autopilot trades'); assert.equal(s.losses, 1); assert.deepEqual(s.byScore.map(g => g.label), ['no score kept']); assert.deepEqual(s.bySetup.map(g => g.label), ['not recorded']);
  assert.equal(W.trades.get('twsauto-20261207-NVDA').exit_how, 'stop'); assert.equal(W.trades.has('tws-123'), false);
});
await test('scorecard: still answers with no keys, with the broker down, or with no market prices', async () => {
  const W = world({ keys: false }); let s = await control(W.h, 'score');
  assert.equal(s.n, 0); assert.equal(s.market, null); assert.equal(W.calls.length, 0);
  const V = world({ ideas: { ideas: [IDEA('NVDA', 100)] }, prices: { NVDA: 100.2 }, market: null });
  await control(V.h, 'start'); V.hit('NVDA', 'tp', 102); s = await control(V.h, 'score');
  assert.equal(s.n, 1); assert.equal(s.market, null);
  V.h.alpaca = async () => { throw new Error('broker is down'); }; s = await control(V.h, 'score');
  assert.equal(s.n, 1, 'finished trades come from the database'); assert.match(s.brokerError, /broker is down/);
});
console.log(`\n${n} checks passed`);
