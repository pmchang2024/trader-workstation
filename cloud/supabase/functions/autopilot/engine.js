// Cloud Autopilot: the same checks the Mac app runs (autopilot.js + broker.js), written so they can run anywhere.
// Everything it needs from the outside world comes in through `h` (the host): the database, Alpaca, prices, ideas and the clock.
// That keeps this file free of keys and lets cloud/test run it against a pretend broker.
//
// Practice account only: the cloud host can only reach Alpaca's paper address (see host.js), and every order carries the
// "twsauto-" tag with a fixed name per stock per day, so Alpaca itself refuses a second copy of the same order.
import { HARD_ORDER_SHARE, HARD_POSITION_PCT, ny, hm, money, tick as px, clean, cleanScore, limits, look, pick } from './rules.js';
import { settle, scorecard } from './scorecard.js';

const AUTO = 'twsauto-', SYM = /^[A-Z][A-Z0-9.]{0,9}$/;
const nyDay = d => ny(new Date(d)).date;
const bad = (m, code = 400) => Object.assign(new Error(m), { http: code });

// Cloud only (the owner's choice, 2026-12-06): there is no fixed number of trades a day unless one is typed into the Rules.
// 0 means no limit, and that is what the Rules start as. Every other limit still holds: one buy per stock per day, the loss
// limits, position and order size, the buying hours. (The Mac app keeps its own cap of 5; rules.js is still its exact copy.)
const RUNAWAY = 100;                                                              // a backstop against a fault, far above any normal day: at most 20 ideas are watched at once
// Cloud only: with "follow" on, the money Rules are shares of the account, so they move with the balance. The base is the
// balance at the start of the day (Alpaca's last_equity), so the limits hold still while the day's trades play out.
const pct = (v, lo, hi, d) => { const n = Number(v); return isFinite(n) && n >= lo ? Math.min(n, hi) : d; }, r2 = n => Math.round(n * 100) / 100;
const rules = c => { const o = c && typeof c === 'object' ? c : {}, k = clean(o), n = Number(o.max_trades_per_day);
  return { ...k, max_trades_per_day: isFinite(n) && n >= 1 ? k.max_trades_per_day : 0, follow: o.follow === true || o.follow === 'true',
    use_pct: pct(o.use_pct, 1, 100, 100), risk_trade_pct: pct(o.risk_trade_pct, .05, 5, 1), risk_day_pct: pct(o.risk_day_pct, .1, 20, 5) }; };
function sized(cfg, base) {
  if (!cfg.follow || !(base > 0)) return cfg;
  const budget = Math.max(1, r2(base * cfg.use_pct / 100));
  return { ...cfg, budget, max_order_usd: Math.max(1, r2(budget * Math.min(cfg.max_position_pct, HARD_POSITION_PCT) / 100)),
    max_loss_per_trade_usd: Math.max(1, r2(base * cfg.risk_trade_pct / 100)), max_daily_loss_usd: Math.max(1, r2(base * cfg.risk_day_pct / 100)) };
}
const lim = (cfg, minScore) => ({ ...limits(cfg, minScore), trades: cfg.max_trades_per_day || null, follow: !!cfg.follow,   // trades: null = no limit
  use: cfg.budget, each: Math.min(cfg.max_order_usd, r2(cfg.budget * Math.min(cfg.max_position_pct, HARD_POSITION_PCT) / 100)) });
const tradesText = l => l.trades ? `up to ${l.trades} trades a day` : 'no limit on trades a day';

// Autopilot's own buys today, read from Alpaca's record (the source of truth, so nothing is lost or counted twice after a restart).
async function autoToday(h, now) {
  const after = new Date(now.getTime() - 20 * 36e5).toISOString(), today = ny(now).date;
  const orders = await h.alpaca('GET', `/v2/orders?status=all&limit=200&direction=desc&nested=true&after=${encodeURIComponent(after)}`);
  return orders.filter(o => String(o.client_order_id || '').startsWith(AUTO) && o.side === 'buy' && nyDay(o.submitted_at) === today);
}
// The most a trade can lose: what was written down when it was bought, else worked out from the fill and its stop, else the per-trade limit.
function riskOf(o, row, cfg) {
  if (row && row.max_loss != null) return +row.max_loss;
  const stop = (o.legs || []).map(l => +l.stop_price).find(v => v > 0), entry = +o.filled_avg_price;
  return entry > 0 && stop > 0 ? Math.max(0, (+o.filled_qty || +o.qty) * (entry - stop)) : cfg.max_loss_per_trade_usd;
}
// Sell everything held in one symbol: cancel its open orders first (the stop and goal hold the shares), then sell at the market.
async function closeSymbol(h, sym) {
  const open = await h.alpaca('GET', `/v2/orders?status=open&symbols=${encodeURIComponent(sym)}&nested=true`);
  await Promise.all(open.map(o => h.alpaca('DELETE', `/v2/orders/${o.id}`).catch(() => null)));
  return h.alpaca('DELETE', `/v2/positions/${encodeURIComponent(sym)}`);
}
// Buy with a stop and a goal attached, after the hard caps are checked again against Alpaca's own numbers.
async function placeAuto(h, b) {
  const no = m => ({ error: m });
  const sym = String(b.sym || '').toUpperCase(), qty = Number(b.qty), stop = Number(b.stop), target = Number(b.target), ref = Number(b.ref);
  if (!SYM.test(sym)) return no('Bad symbol.');
  if (!Number.isInteger(qty) || qty < 1 || qty > 10000) return no('Shares must be a whole number from 1 to 10,000.');
  if (!(stop > 0) || !(target > stop)) return no('Need a stop below the target.');
  if (!(ref > 0)) return no('Autopilot order needs a current price.');
  if (!(stop < ref && target > ref)) return no('The current price must sit between the stop and the target.');
  const [acct, pos, mine] = await Promise.all([h.alpaca('GET', '/v2/account'), h.alpaca('GET', '/v2/positions'), autoToday(h, h.now())]);
  if (mine.length >= RUNAWAY) return no(`Autopilot safety backstop reached (${RUNAWAY} orders today).`);
  if (mine.some(o => o.symbol === sym) || pos.some(x => x.symbol === sym)) return no(`Autopilot already traded or holds ${sym} today.`);
  if (qty * ref > +acct.equity * HARD_ORDER_SHARE) return no(`Autopilot order is over ${HARD_ORDER_SHARE * 100}% of the account.`);
  const cid = AUTO + b.day.replaceAll('-', '') + '-' + sym;                      // one name per stock per day: a repeat is refused by Alpaca
  const body = { symbol: sym, qty: String(qty), side: 'buy', type: 'market', time_in_force: 'day', order_class: 'bracket',
    take_profit: { limit_price: px(target) }, stop_loss: { stop_price: px(stop) }, client_order_id: cid };
  try { const o = await h.alpaca('POST', '/v2/orders', body); return { id: o.id, cid, status: o.status }; }
  catch (e) { if (e.status === 422 && /client_order_id/i.test(e.message)) return { dup: true, cid }; throw e; }
}
// Remember what was seen, and say so when an idea gets close or drops out.
async function see(mem, rows, ev, now) {
  const near = new Set(mem.near || []), was = { ...(mem.was || {}) };
  for (const r of rows) { const w = was[r.id];
    if (r.verdict === 'wait' && r.gap > -.003 && !near.has(r.id)) { near.add(r.id); await ev('near', `${r.sym} is within 0.3% of its buy level ($${money(r.trigger)})`, { sym: r.sym }); }
    if (r.verdict === 'wait' && r.gap < -.008) near.delete(r.id);
    if (w && w !== r.verdict && (r.verdict === 'ran' || r.verdict === 'off')) await ev(r.verdict, `${r.sym} ${r.why}`, { sym: r.sym });
    was[r.id] = r.verdict; }
  const keep = Object.entries(was).slice(-200);
  mem.near = [...near].slice(-200); mem.was = Object.fromEntries(keep); mem.watchAt = now.toISOString();
  mem.watch = rows.map(r => ({ sym: r.sym, score: r.score, trigger: r.trigger, stop: r.stop, target: r.target, price: r.price, gap: r.gap, verdict: r.verdict, why: r.why, qty: r.qty }));
}

// ---------- one check. The database schedule calls this every 30 seconds while Autopilot is on or paused. ----------
export async function tick(h) {
  const s0 = await h.db.state();
  if (!s0 || s0.mode === 'off') return { ran: false, why: 'off' };
  if (!(await h.db.claim())) return { ran: false, why: 'busy' };                 // one check at a time, even if two calls arrive together
  const now = h.now(), n = ny(now), prev = s0.mem || {}, mem = {}, patch = { next_check: null }, cfg0 = rules(s0.cfg), minScore = cleanScore(s0.min_score);
  const ev = (kind, text, extra) => h.db.event(kind, text, extra);
  const hold = t => { mem.status = t; mem.gate = false; };                       // a reason it is not buying right now
  const stop = async why => { patch.mode = 'off'; mem.status = ''; mem.gate = false; await ev('off', why); };
  try {
    if (!h.keys) return await stop('Autopilot stopped: the Alpaca practice keys are not set on the server.');
    const [acct, clock] = await Promise.all([h.alpaca('GET', '/v2/account'), h.alpaca('GET', '/v2/clock').catch(() => null)]);
    const equity = +acct.equity, cfg = sized(cfg0, +acct.last_equity || equity); mem.equity = equity;
    if (!clock) return hold('waiting: could not read the market clock');
    if (!clock.is_open) {                                                         // sleep until the open (checked again at least every 6 hours)
      const open = Date.parse(clock.next_open), cap = now.getTime() + 6 * 36e5;
      patch.next_check = new Date(isFinite(open) ? Math.min(open, cap) : cap).toISOString();
      await settle(h).catch(() => 0);                                           // the day is over: write down how each of Autopilot's trades ended, for the scorecard
      return hold('waiting for the market to open');
    }
    const shift = Math.max(0, 960 - ny(new Date(clock.next_close)).min), at = k => hm(cfg[k]) - shift;   // the exchange's own clock: rule times move earlier on an early close
    const [pos, mineOrders, rows] = await Promise.all([h.alpaca('GET', '/v2/positions'), autoToday(h, now), h.db.trades(n.date)]);
    const byId = new Map(rows.map(r => [r.client_order_id, r]));
    for (const o of mineOrders) if (!byId.has(o.client_order_id)) {               // bought, but the note was never written (a restart in between): write it now
      const stopLeg = (o.legs || []).map(l => +l.stop_price).find(v => v > 0), goalLeg = (o.legs || []).map(l => +l.limit_price).find(v => v > 0);
      const row = { client_order_id: o.client_order_id, day: n.date, sym: o.symbol, qty: +o.qty, entry: +o.filled_avg_price || null, stop: stopLeg || null, target: goalLeg || null, max_loss: riskOf(o, null, cfg), score: null, order_id: o.id };
      await h.db.saveTrade(row); byId.set(o.client_order_id, row);
      await ev('buy', `found at Alpaca: ${+o.qty} ${o.symbol} bought earlier today (written down after a restart)`, { sym: o.symbol, qty: +o.qty });
    }
    const mine = new Set(mineOrders.map(o => o.symbol)), held = new Set(pos.map(p => p.symbol));
    if (n.min >= at('flat_by')) {
      for (const p of pos.filter(p => mine.has(p.symbol))) { await closeSymbol(h, p.symbol); await ev('flat', `flat-by ${cfg.flat_by} ET: sold ${p.symbol}`, { sym: p.symbol }); }
      return hold('flat for the day');
    }
    if (s0.mode === 'paused') return hold('paused: no new buys · open trades keep their stop and goal');
    if (n.min < at('no_entries_before')) return hold(`waiting for ${cfg.no_entries_before} ET`);
    if (n.min > at('no_entries_after')) return hold('entry window closed · managing open trades');
    const cap = cfg.max_trades_per_day || RUNAWAY, dayPL = equity - +acct.last_equity;
    if (mineOrders.length >= cap) return hold(cfg.max_trades_per_day ? `daily trade limit reached (${cap})` : `safety backstop reached (${cap} trades today)`);
    if (dayPL <= -cfg.max_daily_loss_usd) return hold(`daily loss limit hit ($${money(-dayPL)}): no new trades`);
    const r = await h.ideas(); mem.ideasAt = r ? r.at : null;
    if (!r || now.getTime() - r.at > 30 * 36e5) return hold('ideas are stale: waiting for the next research run');
    mem.gate = true;
    const usedRisk = mineOrders.reduce((t, o) => t + riskOf(o, byId.get(o.client_order_id), cfg), 0);
    const cands = pick(r, cfg, mine, held, minScore, new Set(prev.dismissed || []));
    mem.near = prev.near; mem.was = prev.was;
    if (!cands.length) { await see(mem, [], ev, now); mem.status = `no ideas scoring ${minScore}+ left to watch`; return; }
    const seenRows = look(cands, await h.prices(cands.map(i => i.sym)), { cfg, equity, usedRisk });
    await see(mem, seenRows, ev, now);
    const b = seenRows.find(x => x.verdict === 'buy');                            // the first idea, best score first, that is above its buy level and fits every limit
    if (b) {
      const fresh = await h.db.state();                                          // stop, pause or the emergency stop may have been pressed while this check was running
      if (!fresh || fresh.mode !== 'on' || fresh.estop) { mem.gate = false; return; }
      const o = await placeAuto(h, { sym: b.sym, qty: b.qty, stop: b.stop, target: b.target, ref: b.price, day: n.date }); if (o.error) throw new Error(o.error);
      if (!o.dup) {
        const idea = cands.find(i => i.id === b.id) || {};                       // which kind of setup this was, kept so results can be graded by setup later
        await h.db.saveTrade({ client_order_id: o.cid, day: n.date, sym: b.sym, qty: b.qty, entry: b.price, stop: b.stop, target: b.target, max_loss: b.maxLoss, score: b.score, order_id: o.id || null,
          setup: idea.setup || null, setup_name: b.setup || null, idea_id: b.id || null });
        await ev('buy', `bought ${b.qty} ${b.sym} near $${money(b.price)} · stop ${money(b.stop)} · goal ${money(b.target)} · max loss $${money(b.maxLoss)} · idea score ${b.score}`, { sym: b.sym, qty: b.qty });
      }
      const w = mem.watch.find(x => x.sym === b.sym); if (w) { w.verdict = 'bought'; w.why = 'bought just now'; }
      mem.status = `bought ${b.sym} · watching ${cands.length - 1} more`; return;   // one order per check
    }
    mem.status = `watching ${cands.length} idea${cands.length === 1 ? '' : 's'}: ${cands.slice(0, 4).map(i => `${i.sym} > ${money(i.trigger)}`).join(', ')}`;
  } catch (e) {
    const t = 'error: ' + e.message; if (prev.status !== t) await ev('error', e.message).catch(() => {});   // say it once, not every 30 seconds
    mem.status = t; mem.gate = false;
  } finally {
    await h.db.patch({ ...patch, last_tick: now.toISOString(), tick_lock: null, mem });
  }
  return { ran: true, status: mem.status };
}

// ---------- what the phone page shows ----------
export async function status(h) {
  const s = await h.db.state(), now = h.now(), mem = s.mem || {}, cfg = rules(s.cfg), minScore = cleanScore(s.min_score);
  const out = { mode: s.mode, estop: !!s.estop, status: s.mode === 'off' ? '' : mem.status || '', buying: s.mode === 'on' && !!mem.gate, paper: true, keys: !!h.keys, cfg, minScore, limits: lim(cfg, minScore),
    lastTick: s.last_tick, nextCheck: s.next_check, watch: mem.watch || [], watchAt: mem.watchAt || null, ideasAt: mem.ideasAt || null, now: now.toISOString(), events: await h.db.events(40),
    account: null, clock: null, positions: [], today: [] };
  if (!h.keys) return out;
  try {
    const [a, clock, pos, open, mine] = await Promise.all([h.alpaca('GET', '/v2/account'), h.alpaca('GET', '/v2/clock').catch(() => null), h.alpaca('GET', '/v2/positions'),
      h.alpaca('GET', '/v2/orders?status=open&limit=200&nested=false'), autoToday(h, now)]);
    if (cfg.follow) out.limits = lim(sized(cfg, +a.last_equity || +a.equity), minScore);
    out.account = { equity: +a.equity, cash: +a.cash, last_equity: +a.last_equity, dayPL: +a.equity - +a.last_equity, status: a.status, trading_blocked: !!a.trading_blocked };
    out.clock = clock && { is_open: clock.is_open, next_open: clock.next_open, next_close: clock.next_close };
    const sells = open.filter(o => o.side === 'sell');
    out.positions = pos.map(p => { const mineSells = sells.filter(o => o.symbol === p.symbol);
      return { sym: p.symbol, qty: +p.qty, avg: +p.avg_entry_price, price: +p.current_price, value: +p.market_value, pl: +p.unrealized_pl, plPct: +p.unrealized_plpc * 100,
        stop: mineSells.map(o => +o.stop_price).find(v => v > 0) || null, target: mineSells.filter(o => o.type === 'limit').map(o => +o.limit_price).find(v => v > 0) || null }; });
    out.today = mine.map(o => ({ sym: o.symbol, qty: +o.qty, status: o.status, price: +o.filled_avg_price || null, t: o.submitted_at }));
  } catch (e) { out.brokerError = e.message; }
  return out;
}

// ---------- the switches on the phone page ----------
export async function control(h, action, body = {}) {
  const s = await h.db.state(), ev = (kind, text, extra) => h.db.event(kind, text, extra);
  if (action === 'status') return status(h);
  if (action === 'score') return scorecard(h);
  if (action === 'start') {
    if (s.estop) throw bad('The emergency stop is set. Reset it before starting again.');
    if (!h.keys) throw bad('The Alpaca practice keys are not set on the server yet.');
    try { await h.alpaca('GET', '/v2/account'); } catch (e) { throw bad('Alpaca did not accept the practice keys: ' + e.message); }   // the keys must work on the practice account
    await h.db.patch({ mode: 'on', next_check: null, mem: { status: 'starting…', gate: false } });
    if (s.mode !== 'on') await ev('on', `Autopilot on (Alpaca practice account, ideas scoring ${cleanScore(s.min_score)}+)`);
    await tick(h).catch(() => {});
  } else if (action === 'pause') {
    if (s.mode === 'off') throw bad('Autopilot is off. Start it first.');
    await h.db.patch({ mode: 'paused', next_check: null, mem: { status: 'paused: no new buys · open trades keep their stop and goal', gate: false } });
    if (s.mode !== 'paused') await ev('pause', 'Autopilot paused: no new buys. Open trades keep their stop and goal, and are still sold before the close.');
  } else if (action === 'stop') {
    await h.db.patch({ mode: 'off', mem: { status: '', gate: false } });
    if (s.mode !== 'off') await ev('off', 'Autopilot turned off. Open trades keep their stop and goal at Alpaca.');
  } else if (action === 'estop') {
    await h.db.patch({ mode: 'off', estop: true, mem: { status: '', gate: false } });   // off first, so nothing new can be bought while the rest runs
    await ev('estop', 'EMERGENCY STOP pressed: Autopilot is off.');
    if (h.keys) {
      let cancelled = 0, sold = [], err = '';
      try { const open = await h.alpaca('GET', '/v2/orders?status=open&limit=500&nested=false'); cancelled = open.length; if (open.length) await h.alpaca('DELETE', '/v2/orders'); } catch (e) { err += ' Cancelling orders failed: ' + e.message + '.'; }
      await h.sleep(1200);                                                        // give the cancels a moment, so the shares are free to sell
      try { const pos = await h.alpaca('GET', '/v2/positions'); sold = pos.map(p => p.symbol); if (pos.length) await h.alpaca('DELETE', '/v2/positions?cancel_orders=true'); } catch (e) { err += ' Selling positions failed: ' + e.message + '.'; }
      await ev('estop', `Emergency stop: cancelled ${cancelled} open order${cancelled === 1 ? '' : 's'}; ${sold.length ? 'sent sells for ' + sold.join(', ') : 'nothing was held'}.${err}`);
    }
  } else if (action === 'reset') {
    await h.db.patch({ estop: false });
    if (s.estop) await ev('reset', 'Emergency stop cleared. Autopilot stays off until you start it.');
  } else if (action === 'rules') {
    let cfg = rules(body.cfg); const minScore = cleanScore(body.minScore ?? s.min_score);
    if (cfg.follow && h.keys) try { const a = await h.alpaca('GET', '/v2/account'); cfg = sized(cfg, +a.last_equity || +a.equity); } catch { /* keep the saved dollar numbers until the account can be read */ }
    const l = lim(cfg, minScore), share = cfg.follow ? ` · sized to the account: ${cfg.risk_trade_pct}% a trade, ${cfg.risk_day_pct}% a day, using ${cfg.use_pct}% of it` : '';
    await h.db.patch({ cfg, min_score: minScore });
    await ev('rules', `Rules saved: ${tradesText(l)} · $${money(l.lossEach)} at risk each · stop for the day at -$${money(l.lossDay)}${share} · buys ${l.from} to ${l.to} ET · flat by ${l.flat} ET · ideas scoring ${minScore}+`);
  } else throw bad('Unknown action.');
  return status(h);
}
