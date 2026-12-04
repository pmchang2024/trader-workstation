// The trade book: turns the broker's own record (fills, orders, positions, money moved in or out) into trades with a gain or a loss.
// Read-only. Nothing in this file places, changes or cancels an order.
(function () {                                                                   // wrapped so its names stay private when the page loads it
const NY = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });   // the New York calendar day
const r2 = n => Math.round(n * 100) / 100;
const CASH = new Set(['CSD', 'CSW', 'JNLC', 'TRANS', 'ACATC']);                              // money put in or taken out, not a gain or loss
const WAITING = new Set(['new', 'accepted', 'held', 'pending_new', 'partially_filled', 'accepted_for_bidding', 'pending_replace']);
const DEAD = new Set(['canceled', 'rejected', 'expired']);
const EPS = 1e-9;

const whoOf = o => { const id = String(o?.client_order_id || ''); return id.startsWith('twsauto-') ? 'auto' : id.startsWith('tws-') ? 'you' : 'other'; };
const howOf = o => !o ? 'sold' : o.type === 'limit' ? 'goal' : /stop/.test(o.type || '') ? 'stop' : 'sold';

// Pure: no network. Shares are matched first in, first out: the oldest shares bought are the first ones sold.
function build({ account, positions = [], activities = [], orders = [], complete = true, now = Date.now() }) {
  const om = new Map(), flat = []; (function walk(list, parent) { for (const o of list || []) { o.parent = parent; om.set(o.id, o); flat.push(o); walk(o.legs, o); } })(orders, null);

  // one line per order: an order filled in several pieces counts once, at its average price
  const ex = new Map(), cash = [], other = [];
  for (const a of activities) {
    if (a.activity_type === 'FILL') {
      const q = +a.qty, p = +a.price, t = Date.parse(a.transaction_time); if (!(q > 0) || !(p > 0) || !isFinite(t)) continue;
      let e = ex.get(a.order_id); if (!e) ex.set(a.order_id, e = { id: a.order_id, sym: a.symbol, side: a.side === 'buy' ? 'buy' : 'sell', qty: 0, cost: 0, t });
      e.qty += q; e.cost += q * p; e.t = Math.max(e.t, t);
    } else {
      const amount = +a.net_amount, t = Date.parse(a.created_at || a.transaction_time || a.date); if (!isFinite(amount) || !isFinite(t)) continue;
      (CASH.has(a.activity_type) ? cash : other).push({ t, day: a.date || NY(t), type: a.activity_type, amount, sym: a.symbol || '' });
    }
  }
  const execs = [...ex.values()].sort((a, b) => a.t - b.t || (a.side === 'buy' ? -1 : 1));

  const lots = new Map(), closed = [], activity = []; let gaps = !complete;
  for (const e of execs) {
    e.price = e.cost / e.qty; const o = om.get(e.id);
    if (e.side === 'buy') {
      if (!lots.has(e.sym)) lots.set(e.sym, []);
      lots.get(e.sym).push({ left: e.qty, price: e.price, t: e.t, id: e.id, who: whoOf(o) });
      activity.push({ t: e.t, kind: 'buy', sym: e.sym, qty: e.qty, price: e.price, who: whoOf(o) });
      continue;
    }
    let need = e.qty, pl = 0; const L = lots.get(e.sym) || [], parts = new Map(), how = howOf(o);
    while (need > EPS && L.length) {
      const lot = L[0], q = Math.min(lot.left, need);
      let tr = parts.get(lot.id); if (!tr) parts.set(lot.id, tr = { sym: e.sym, qty: 0, cost: 0, opened: lot.t, closed: e.t, sell: e.price, how, who: lot.who });
      tr.qty += q; tr.cost += q * lot.price; lot.left -= q; need -= q; if (lot.left <= EPS) L.shift();
    }
    for (const tr of parts.values()) { tr.buy = tr.cost / tr.qty; tr.pl = r2((tr.sell - tr.buy) * tr.qty); tr.plpc = tr.sell / tr.buy - 1; tr.day = NY(tr.closed); delete tr.cost; pl += tr.pl; closed.push(tr); }
    if (need > EPS) gaps = true;                                                // sold shares the record never shows being bought (a short sale, or history older than the record)
    activity.push({ t: e.t, kind: 'sell', sym: e.sym, qty: e.qty, price: e.price, how, pl: parts.size ? r2(pl) : null });
  }

  // open trades: the broker's own numbers, plus the stop and goal still waiting for each
  const open = positions.map(p => {
    const sym = p.symbol, qty = +p.qty, avg = +p.avg_entry_price, price = +p.current_price, L = lots.get(sym) || [];
    const wait = flat.filter(o => o.symbol === sym && o.side === 'sell' && WAITING.has(o.status));
    const goal = wait.find(o => o.type === 'limit'), stop = wait.find(o => /stop/.test(o.type || ''));
    const row = { sym, qty, avg, price, value: +p.market_value, pl: r2(+p.unrealized_pl), plpc: +p.unrealized_plpc, today: r2(+p.unrealized_intraday_pl),
      opened: L.length ? L[0].t : null, who: L.length ? (L.some(l => l.who === 'auto') ? 'auto' : L[0].who) : 'other',
      stop: stop ? +stop.stop_price : null, goal: goal ? +goal.limit_price : null };
    if (row.stop) row.atStop = r2((row.stop - avg) * qty); if (row.goal) row.atGoal = r2((row.goal - avg) * qty);
    return row;
  }).sort((a, b) => (b.opened || 0) - (a.opened || 0));

  for (const c of cash) activity.push({ t: c.t, kind: 'cash', amount: c.amount, type: c.type });
  for (const x of other) activity.push({ t: x.t, kind: 'other', amount: x.amount, type: x.type, sym: x.sym });
  for (const o of flat) {
    if (o.parent || +o.filled_qty > 0) continue;                               // stop and goal orders show with their trade, not here
    if (DEAD.has(o.status)) activity.push({ t: Date.parse(o.canceled_at || o.failed_at || o.expired_at || o.updated_at || o.submitted_at), kind: 'dead', status: o.status, side: o.side, sym: o.symbol, qty: +o.qty, who: whoOf(o) });
    else if (WAITING.has(o.status)) activity.push({ t: Date.parse(o.submitted_at), kind: 'waiting', side: o.side, sym: o.symbol, qty: +o.qty, who: whoOf(o) });
  }
  activity.sort((a, b) => b.t - a.t);

  // the totals
  const equity = +account.equity, last = +account.last_equity, today = NY(now);
  const paidIn = r2(cash.reduce((a, c) => a + c.amount, 0)), realized = r2(closed.reduce((a, t) => a + t.pl, 0)), openPl = r2(open.reduce((a, p) => a + p.pl, 0));
  const whole = complete && paidIn > 0;                                         // we saw the whole record, so "value now minus money put in" is exact
  const total = whole ? r2(equity - paidIn) : r2(realized + openPl);
  const day = last > 0 ? r2(equity - last - cash.filter(c => c.day === today).reduce((a, c) => a + c.amount, 0))
    : r2(closed.filter(t => t.day === today).reduce((a, t) => a + t.pl, 0) + open.reduce((a, p) => a + p.today, 0));
  const wins = closed.filter(t => t.pl > 0), losses = closed.filter(t => t.pl < 0), sum = l => l.reduce((a, t) => a + t.pl, 0);
  const stats = { closed: closed.length, wins: wins.length, losses: losses.length, even: closed.length - wins.length - losses.length,
    winRate: closed.length ? wins.length / closed.length : null, avgWin: wins.length ? r2(sum(wins) / wins.length) : null, avgLoss: losses.length ? r2(sum(losses) / losses.length) : null,
    best: closed.length ? closed.reduce((a, t) => t.pl > a.pl ? t : a) : null, worst: closed.length ? closed.reduce((a, t) => t.pl < a.pl ? t : a) : null,
    auto: closed.filter(t => t.who === 'auto').length + open.filter(p => p.who === 'auto').length, autoPl: r2(sum(closed.filter(t => t.who === 'auto')) + open.filter(p => p.who === 'auto').reduce((a, p) => a + p.pl, 0)) };

  // gain and loss over time: a step after every closed trade, ending at right now with the open trades counted in
  const first = Math.min(now, ...execs.map(e => e.t), ...cash.map(c => c.t)); let run = 0;
  const curve = [{ t: first, v: 0 }, ...closed.map(t => ({ t: t.closed, v: r2(run += t.pl), sym: t.sym }))];
  const since = Math.min(...open.map(p => p.opened || Infinity));               // the moving part starts when the oldest trade still open was bought
  if (isFinite(since) && since > curve.at(-1).t) curve.push({ t: since, v: realized, hold: true });
  curve.push({ t: now, v: r2(realized + openPl), now: true });
  const dm = new Map(); for (const t of closed) { const d = dm.get(t.day) || { day: t.day, n: 0, pl: 0 }; d.n++; d.pl = r2(d.pl + t.pl); dm.set(t.day, d); }

  return { at: now, account: { equity, cash: +account.cash, last_equity: last }, paidIn,
    totals: { total, realized, open: openPl, extra: whole ? r2(total - realized - openPl) : 0, day },
    stats, open, closed: closed.reverse(), activity: activity.slice(0, 300), curve, days: [...dm.values()].sort((a, b) => a.day < b.day ? 1 : -1).slice(0, 30), gaps };
}

// Reads everything the book needs from Alpaca (GET requests only), newest first, up to 2,000 account events and 500 orders.
async function read(c, alpaca) {
  const acts = []; let complete = false, token = '';
  for (let i = 0; i < 20; i++) {
    const page = await alpaca(c, 'GET', `/v2/account/activities?direction=desc&page_size=100${token ? '&page_token=' + encodeURIComponent(token) : ''}`);
    acts.push(...page); if (page.length < 100) { complete = true; break; } token = page.at(-1).id;
  }
  const [account, positions, orders] = await Promise.all([alpaca(c, 'GET', '/v2/account'), alpaca(c, 'GET', '/v2/positions'), alpaca(c, 'GET', '/v2/orders?status=all&limit=500&nested=true&direction=desc')]);
  return { mode: c.mode, ...build({ account, positions, activities: acts, orders, complete }) };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { build, read }; else window.Ledger = { build };   // the Trade Book page reuses build() for the practice account kept on this Mac
})();
