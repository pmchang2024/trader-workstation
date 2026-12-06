// The Autopilot rules, shared word for word with the Mac app (autopilot.js): the limits, the clock helpers, and the pure
// "look" that decides what each idea is at a given price. Nothing in this file talks to a broker or a database.
// cloud/test/rules_parity.mjs checks that this file and autopilot.js give the same answers.

export const HARD_TRADES = 5, HARD_POSITION_PCT = 50, HARD_ORDER_SHARE = 0.5;   // caps, whatever the Rules say
export const DEFAULTS = { budget: 5000, max_position_pct: 75, max_order_usd: 4000, min_order_usd: 5, max_loss_per_trade_usd: 50, max_daily_loss_usd: 150,
  max_trades_per_day: 3, min_reward_risk: 1.0, no_entries_before: '09:45', no_entries_after: '15:30', flat_by: '15:55', blocked: '' };

// Timestamps are kept in UTC; the session rules run on New York time, so daylight saving is handled by the time zone, not by an offset.
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
export function ny(d = new Date()) { const p = {}; for (const x of nyFmt.formatToParts(d)) p[x.type] = x.value; return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute }; }
export const hm = s => { const m = /^(\d{1,2}):(\d\d)$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
export const money = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const two = n => (Math.round(n * 100) / 100).toFixed(2);
export const tick = n => n >= 1 ? two(n) : (Math.round(n * 10000) / 10000).toFixed(4);   // order prices: cents, or 1/100 of a cent under $1

// the Rules, with safe defaults and bounds
export function clean(c) {
  c = c && typeof c === 'object' ? c : {};
  const num = (k, lo, hi) => { const v = Number(c[k]); return isFinite(v) && v >= lo ? Math.min(v, hi) : DEFAULTS[k]; }, time = k => hm(c[k]) != null ? String(c[k]) : DEFAULTS[k];
  return { budget: num('budget', 1, 1e9), max_position_pct: num('max_position_pct', 1, 100), max_order_usd: num('max_order_usd', 1, 1e9), min_order_usd: num('min_order_usd', 0, 1e6),
    max_loss_per_trade_usd: num('max_loss_per_trade_usd', 1, 1e7), max_daily_loss_usd: num('max_daily_loss_usd', 1, 1e7), max_trades_per_day: Math.floor(num('max_trades_per_day', 1, 100)),
    min_reward_risk: num('min_reward_risk', 0, 20), no_entries_before: time('no_entries_before'), no_entries_after: time('no_entries_after'), flat_by: time('flat_by'), blocked: String(c.blocked || '').slice(0, 500) };
}
export const cleanScore = v => Math.max(50, Math.min(100, Math.round(Number(v)) || 70));
export const limits = (c, minScore) => ({ minScore, trades: Math.min(c.max_trades_per_day, HARD_TRADES), lossEach: c.max_loss_per_trade_usd, lossDay: c.max_daily_loss_usd, from: c.no_entries_before, to: c.no_entries_after, flat: c.flat_by });

// What Autopilot sees for each idea at these prices, and what it would do. Pure: it places nothing.
export function look(ideas, q, x) {
  const cfg = x.cfg, used = x.usedRisk;
  return ideas.map(i => {
    const p = q[i.sym], row = { id: i.id, sym: i.sym, name: i.name || i.sym, setup: i.setupName || i.setup || '', score: i.score, trigger: i.trigger, stop: i.stop, target: i.target, risk: i.risk,
      chase: Math.round((i.trigger + i.risk * .5) * 100) / 100, price: p > 0 ? p : null, gap: p > 0 ? p / i.trigger - 1 : null };
    const is = (verdict, why) => ({ ...row, verdict, why });
    if (!(p > 0)) return is('noprice', 'no price yet');
    if (p <= i.stop) return is('off', 'fell under its stop: this idea is off');
    if (p < i.trigger) return is('wait', 'not above its buy level yet');
    if (p > i.trigger + i.risk * .5) return is('ran', 'ran past its buy level too fast: not chasing it');
    const rps = p - i.stop, rr = (i.target - p) / rps; if (rr < cfg.min_reward_risk) return is('thin', 'too little left to gain for the risk');
    const qty = Math.min(Math.floor(cfg.max_loss_per_trade_usd / rps), Math.floor(Math.min(cfg.budget, x.equity) * Math.min(cfg.max_position_pct, HARD_POSITION_PCT) / 100 / p), Math.floor(cfg.max_order_usd / p)), maxLoss = qty * rps;
    if (qty < 1 || qty * p < cfg.min_order_usd) return is('small', 'too small to trade inside your limits');
    if (used + maxLoss > cfg.max_daily_loss_usd) return is('budget', 'would go over the loss limit for today');
    return { ...is('buy', 'above its buy level'), qty, maxLoss };
  });
}
// The ideas worth watching: good enough score, not dismissed, not already traded today, not held, not on the blocked list.
export function pick(r, cfg, mine, held, minScore, dismissed) {
  const blocked = new Set(cfg.blocked.split(/[\s,]+/).filter(Boolean).map(s => s.toUpperCase()));
  return (r?.ideas || []).filter(i => i.score >= minScore && !dismissed.has(i.id) && !mine.has(i.sym) && !held.has(i.sym) && !blocked.has(i.sym)).slice(0, 20);
}
