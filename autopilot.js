// Autopilot for the Alpaca PAPER account. It lives in the local server, so any page can switch it on or off,
// only one copy ever runs, and it keeps going while the Trader Workstation app is open.
// It always starts OFF when the app starts. Every order goes through broker.placeOrder with auto:true, which refuses a live account.
const fs = require('fs'), path = require('path'), broker = require('./broker.js'), agents = require('./agents.js');
const FILE = path.join(broker.DIR, 'autopilot.json'), Y = 'https://query1.finance.yahoo.com';
const HARD_TRADES = 5, HARD_POSITION_PCT = 50;                                 // caps, whatever the Rules say (broker.js enforces them again)
const DEFAULTS = { budget: 5000, max_position_pct: 75, max_order_usd: 4000, min_order_usd: 5, max_loss_per_trade_usd: 50, max_daily_loss_usd: 150,
  max_trades_per_day: 3, min_reward_risk: 1.0, no_entries_before: '09:45', no_entries_after: '15:30', flat_by: '15:55', blocked: '' };

const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
function ny(d = new Date()) { const p = {}; for (const x of nyFmt.formatToParts(d)) p[x.type] = x.value; return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute }; }
const hm = s => { const m = /^(\d{1,2}):(\d\d)$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
const money = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const readLog = () => { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(j.log) ? j.log : []; } catch { return []; } };
const saveLog = () => { try { fs.mkdirSync(broker.DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, JSON.stringify({ log: A.log.slice(-300) })); } catch (e) { console.log('[autopilot] could not save the log: ' + e.message); } };
const A = { on: false, state: '', cfg: null, minScore: 70, dismissed: new Set(), busy: false, lastTick: 0, events: [], log: readLog() };
const todays = () => { const d = ny().date; return A.log.filter(x => x.date === d); };

// the Rules sent by the page, with safe defaults and bounds
function clean(c) {
  c = c && typeof c === 'object' ? c : {};
  const num = (k, lo, hi) => { const v = Number(c[k]); return isFinite(v) && v >= lo ? Math.min(v, hi) : DEFAULTS[k]; }, time = k => hm(c[k]) != null ? String(c[k]) : DEFAULTS[k];
  return { budget: num('budget', 1, 1e9), max_position_pct: num('max_position_pct', 1, 100), max_order_usd: num('max_order_usd', 1, 1e9), min_order_usd: num('min_order_usd', 0, 1e6),
    max_loss_per_trade_usd: num('max_loss_per_trade_usd', 1, 1e7), max_daily_loss_usd: num('max_daily_loss_usd', 1, 1e7), max_trades_per_day: Math.floor(num('max_trades_per_day', 1, 100)),
    min_reward_risk: num('min_reward_risk', 0, 20), no_entries_before: time('no_entries_before'), no_entries_after: time('no_entries_after'), flat_by: time('flat_by'), blocked: String(c.blocked || '').slice(0, 500) };
}
const cleanScore = v => Math.max(50, Math.min(100, Math.round(Number(v)) || 70));
const limits = (c, minScore) => ({ minScore, trades: Math.min(c.max_trades_per_day, HARD_TRADES), lossEach: c.max_loss_per_trade_usd, lossDay: c.max_daily_loss_usd, from: c.no_entries_before, to: c.no_entries_after, flat: c.flat_by });

function event(kind, text, extra) { A.events.push({ t: Date.now(), kind, text, ...extra }); if (A.events.length > 60) A.events.shift(); console.log(`[autopilot] ${kind}: ${text}`); }
const set = s => { A.state = s; };
function stop(why) { if (!A.on) return; A.on = false; A.state = ''; event('off', why); }
async function quotes(syms) {                                                   // last price for each symbol (Yahoo, can be delayed)
  const r = await fetch(`${Y}/v8/finance/spark?symbols=${syms.map(encodeURIComponent).join(',')}&range=1d&interval=5m`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('prices not available (HTTP ' + r.status + ')'); const j = await r.json(), out = {};
  for (const [k, d] of Object.entries(j || {})) { const p = (d?.close || []).filter(x => x != null).at(-1); if (p > 0) out[k] = p; } return out;
}

async function tick() {
  if (!A.on || A.busy) return; A.busy = true;
  try {
    const c = broker.load(); if (!c) return stop('Autopilot stopped: Alpaca is not connected.');
    if (c.mode !== 'paper') return stop('Autopilot stopped: the broker is not on a paper account.');
    const st = await broker.statusOf(c), cfg = A.cfg, now = ny(), today = todays(), mine = new Set(today.map(x => x.sym));
    if (!st.clock) return set('waiting: could not read the market clock');
    if (!st.clock.is_open) return set('waiting for the market to open');
    const shift = Math.max(0, 960 - ny(new Date(st.clock.next_close)).min), at = k => hm(cfg[k]) - shift;   // the exchange's own clock: rule times move earlier on an early close
    const pos = await broker.positionsOf(c);
    if (now.min >= at('flat_by')) {
      for (const p of pos.filter(p => mine.has(p.symbol))) { await broker.closeSymbol(c, p.symbol); event('flat', `flat-by ${cfg.flat_by} ET: sold ${p.symbol}`, { sym: p.symbol }); }
      return set('flat for the day');
    }
    if (now.min < at('no_entries_before')) return set(`waiting for ${cfg.no_entries_before} ET`);
    if (now.min > at('no_entries_after')) return set('entry window closed · managing open trades');
    const cap = Math.min(cfg.max_trades_per_day, HARD_TRADES), acct = st.account, dayPL = acct.equity - acct.last_equity;
    if (today.length >= cap) return set(`daily trade limit reached (${cap})`);
    if (dayPL <= -cfg.max_daily_loss_usd) return set(`daily loss limit hit ($${money(-dayPL)}): no new trades`);
    const r = await agents.latest(); if (!r || Date.now() - r.at > 30 * 36e5) return set('ideas are stale: run the agents');
    const usedRisk = today.reduce((t, x) => t + x.maxLoss, 0), blocked = new Set(cfg.blocked.split(/[\s,]+/).filter(Boolean).map(s => s.toUpperCase())), held = new Set(pos.map(p => p.symbol));
    const cands = (r.ideas || []).filter(i => i.score >= A.minScore && !A.dismissed.has(i.id) && !mine.has(i.sym) && !held.has(i.sym) && !blocked.has(i.sym)).slice(0, 20);
    if (!cands.length) return set(`no ideas scoring ${A.minScore}+ left to watch`);
    const q = await quotes(cands.map(i => i.sym));
    for (const i of cands) {
      const p = q[i.sym]; if (!(p > 0)) continue;
      if (p < i.trigger || p <= i.stop) continue;                              // not above its buy level yet
      if (p > i.trigger + i.risk * .5) continue;                                // already ran: don't chase
      const rps = p - i.stop, rr = (i.target - p) / rps; if (rr < cfg.min_reward_risk) continue;
      const qty = Math.min(Math.floor(cfg.max_loss_per_trade_usd / rps), Math.floor(Math.min(cfg.budget, acct.equity) * Math.min(cfg.max_position_pct, HARD_POSITION_PCT) / 100 / p), Math.floor(cfg.max_order_usd / p)), maxLoss = qty * rps;
      if (qty < 1 || qty * p < cfg.min_order_usd || usedRisk + maxLoss > cfg.max_daily_loss_usd) continue;
      const o = await broker.placeOrder(c, { symbol: i.sym, qty, stop: i.stop, target: i.target, ref: p, auto: true }); if (o.error) throw new Error(o.error);
      A.log.push({ date: now.date, sym: i.sym, qty, entry: p, stop: i.stop, target: i.target, maxLoss, score: i.score, id: o.order.id, t: Date.now() }); saveLog();
      event('buy', `bought ${qty} ${i.sym} near $${money(p)} · stop ${money(i.stop)} · goal ${money(i.target)} · max loss $${money(maxLoss)} · idea score ${i.score}`, { sym: i.sym, qty });
      return set(`bought ${i.sym} · watching ${cands.length - 1} more`);      // one order per check
    }
    set(`watching ${cands.length} idea${cands.length === 1 ? '' : 's'}: ${cands.slice(0, 4).map(i => `${i.sym} > ${money(i.trigger)}`).join(', ')}`);
  } catch (e) { set('error: ' + e.message); event('error', e.message); }
  finally { A.busy = false; A.lastTick = Date.now(); }
}
setInterval(tick, 20000);

const pub = () => { const c = broker.load(); return { on: A.on, state: A.state, connected: !!c, mode: c ? c.mode : null, minScore: A.minScore, limits: A.cfg ? limits(A.cfg, A.minScore) : null, today: todays(), events: A.events.slice(-40), lastTick: A.lastTick }; };

async function handle(req, res, u, port) {
  const { send, readBody } = broker;
  if (req.method === 'OPTIONS' || !broker.trusted(req, port)) { send(res, 403, { error: 'forbidden' }); return true; }
  const route = u.pathname.slice('/api/auto/'.length), post = req.method === 'POST';
  try {
    if (route === 'status') return send(res, 200, pub()), true;
    if (route === 'check' && post) {                                            // what turning it on would mean, without turning it on
      const b = await readBody(req), c = broker.load();
      return send(res, 200, { connected: !!c, mode: c ? c.mode : null, on: A.on, limits: limits(clean(b.cfg), cleanScore(b.minScore)) }), true;
    }
    if (route === 'start' && post) {
      const b = await readBody(req), c = broker.load();
      if (!c) return send(res, 400, { error: 'Connect an Alpaca paper account first (Broker box in the Workstation).' }), true;
      if (c.mode !== 'paper') return send(res, 400, { error: 'Autopilot is for the practice account only. Connect your Alpaca Paper keys.' }), true;
      await broker.statusOf(c);                                                 // the keys must still work
      const was = A.on; A.cfg = clean(b.cfg); A.minScore = cleanScore(b.minScore); if (Array.isArray(b.dismissed)) A.dismissed = new Set(b.dismissed.slice(-300).map(String));
      A.on = true; if (!was) { A.state = 'starting…'; event('on', `Autopilot on (Alpaca paper, ideas scoring ${A.minScore}+)`); }
      tick(); return send(res, 200, pub()), true;
    }
    if (route === 'stop' && post) { stop('Autopilot turned off. Open trades keep their stop and goal at Alpaca.'); return send(res, 200, pub()), true; }
    if (route === 'dismissed' && post) { const b = await readBody(req); if (Array.isArray(b.ids)) A.dismissed = new Set(b.ids.slice(-300).map(String)); return send(res, 200, { ok: true }), true; }
    send(res, 404, { error: 'unknown autopilot route' }); return true;
  } catch (e) { send(res, e.status && e.status < 500 ? 400 : 502, { error: e.message }); return true; }
}
module.exports = { handle };
