// A pretend broker and a pretend database for the cloud Autopilot, so it can be run on this Mac with no network and no keys.
// Used by engine.test.mjs and by phone-preview.mjs.

export const T = (h, m) => new Date(Date.UTC(2026, 11, 7, h + 5, m));               // Monday 2026-12-07, New York time (UTC-5 in December)
export const IDEA = (sym, trigger, score = 80) => ({ id: `${sym}-test`, sym, name: sym, setup: 'tst', setupName: 'test', score, trigger, stop: +(trigger * .99).toFixed(2), target: +(trigger * 1.02).toFixed(2), risk: +(trigger * .01).toFixed(2) });

export function world(o = {}) {
  let clock = o.at || T(10, 30), seq = 0;
  const W = {
    calls: [], posts: 0, keys: o.keys ?? true,
    acct: { equity: '100000', last_equity: '100000', cash: '100000', status: 'ACTIVE' },
    open: o.open ?? true, positions: [], orders: [], prices: o.prices || {}, ideas: o.ideas === undefined ? { at: 0, ideas: [] } : o.ideas,
    market: o.market === undefined ? { start: 600, last: 606 } : o.market,
    state: { mode: 'off', estop: false, cfg: {}, min_score: 70, next_check: null, last_tick: null, tick_lock: null, mem: {} }, events: [], trades: new Map(), failSave: 0, onState: null,
    set(d) { clock = d; },
  };
  const err = (status, message) => Object.assign(new Error(message), { status });
  // selling a position leaves a plain filled sell order behind, as the real broker does
  const sold = x => { const id = 'o' + (++seq); W.orders.push({ id, client_order_id: 'close-' + id, symbol: x.symbol, side: 'sell', type: 'market', qty: x.qty, filled_qty: x.qty,
    filled_avg_price: String(W.prices[x.symbol] || x.current_price), status: 'filled', submitted_at: clock.toISOString(), filled_at: clock.toISOString() }); };
  // a trade reaches its goal ('tp') or its stop ('sl'): that order fills, the other one is cancelled, the shares are gone
  W.hit = (sym, tag, price) => { const o = W.orders.find(x => x.symbol === sym && x.side === 'buy' && x.legs); for (const l of o.legs) { if (l.id.endsWith(tag)) Object.assign(l, { status: 'filled', filled_qty: l.qty, filled_avg_price: String(price), filled_at: clock.toISOString() }); else l.status = 'canceled'; }
    W.positions = W.positions.filter(x => x.symbol !== sym); };
  async function alpaca(method, path, body) {
    W.calls.push(method + ' ' + path.split('?')[0]);
    const [p, qs = ''] = path.split('?'), q = new URLSearchParams(qs);
    if (method === 'GET' && p === '/v2/account') return W.acct;
    if (method === 'GET' && p === '/v2/clock') return { is_open: W.open, next_open: T(33, 30).toISOString(), next_close: T(16, 0).toISOString() };
    if (method === 'GET' && p === '/v2/positions') return W.positions.map(x => ({ ...x }));
    if (method === 'GET' && p === '/v2/orders') { let l = W.orders; if (q.get('status') === 'open') l = l.filter(x => x.status === 'new' || x.status === 'held' || x.status === 'accepted');
      if (q.get('status') === 'closed') l = l.filter(x => x.status === 'filled' || x.status === 'canceled' || x.status === 'expired');
      if (q.get('symbols')) l = l.filter(x => x.symbol === q.get('symbols')); if (q.get('side')) l = l.filter(x => x.side === q.get('side'));
      if (q.get('after')) l = l.filter(x => Date.parse(x.submitted_at) > Date.parse(q.get('after')));
      if (W.hideOrders) return []; return l.map(x => ({ ...x })); }
    if (method === 'GET' && p.startsWith('/v2/orders/')) { const x = W.orders.find(x => x.id === p.slice(11)); if (!x) throw err(404, 'order not found'); return { ...x }; }
    if (method === 'GET' && p === '/v2/orders:by_client_order_id') { const x = W.orders.find(x => x.client_order_id === q.get('client_order_id')); if (!x) throw err(404, 'order not found'); return { ...x }; }
    if (method === 'POST' && p === '/v2/orders') {
      W.posts++;
      if (W.orders.some(x => x.client_order_id === body.client_order_id)) throw err(422, 'client_order_id must be unique');
      const id = 'o' + (++seq), px = W.prices[body.symbol];
      const leg = (tag, x) => ({ id: id + tag, client_order_id: 'leg-' + id + tag, symbol: body.symbol, side: 'sell', qty: body.qty, filled_qty: '0', filled_avg_price: null, submitted_at: clock.toISOString(), ...x });
      const legs = [leg('tp', { type: 'limit', limit_price: body.take_profit.limit_price, status: 'new' }), leg('sl', { type: 'stop', stop_price: body.stop_loss.stop_price, status: 'held' })];
      const ord = { id, client_order_id: body.client_order_id, symbol: body.symbol, side: 'buy', type: 'market', qty: body.qty, filled_qty: body.qty, filled_avg_price: String(px), status: 'filled', submitted_at: clock.toISOString(), filled_at: clock.toISOString(), legs };
      W.orders.unshift(ord); W.orders.push(...legs);                           // the stop and goal are the same two orders whether read inside the buy or on their own
      W.positions.push({ symbol: body.symbol, qty: body.qty, avg_entry_price: String(px), current_price: String(px), market_value: String(px * body.qty), unrealized_pl: '0', unrealized_plpc: '0' });
      return ord;
    }
    if (method === 'DELETE' && p === '/v2/orders') { W.orders.forEach(x => { if (x.status === 'new' || x.status === 'held') x.status = 'canceled'; }); return []; }
    if (method === 'DELETE' && p.startsWith('/v2/orders/')) { const x = W.orders.find(x => x.id === p.slice(11)); if (x) x.status = 'canceled'; return null; }
    if (method === 'DELETE' && p === '/v2/positions') { W.positions.forEach(sold); W.positions = []; return []; }
    if (method === 'DELETE' && p.startsWith('/v2/positions/')) { const s = decodeURIComponent(p.slice(14)); W.positions.filter(x => x.symbol === s).forEach(sold); W.positions = W.positions.filter(x => x.symbol !== s); return { status: 'accepted', symbol: s }; }
    throw err(404, 'pretend broker has no ' + method + ' ' + p);
  }
  W.h = {
    get keys() { return W.keys; }, now: () => clock, sleep: async () => {}, alpaca,
    prices: async syms => Object.fromEntries(syms.filter(s => W.prices[s] > 0).map(s => [s, W.prices[s]])),
    market: async () => W.market,
    ideas: async () => W.ideas && { ...W.ideas, at: W.ideas.at || clock.getTime() - 36e5 },
    db: {
      state: async () => { const s = JSON.parse(JSON.stringify(W.state)); if (W.onState) W.onState(); return s; },
      claim: async () => { if (W.state.tick_lock) return false; W.state.tick_lock = 'x'; return true; },
      patch: async p => { for (const k of ['mode', 'estop', 'cfg', 'min_score']) if (p[k] != null) W.state[k] = p[k]; for (const k of ['next_check', 'last_tick', 'tick_lock']) if (k in p) W.state[k] = p[k]; if (p.mem) W.state.mem = { ...W.state.mem, ...p.mem }; },
      event: async (kind, body, x = {}) => { W.events.push({ t: clock.toISOString(), kind, body, ...x }); },
      events: async n => W.events.slice(-n).reverse(),
      trades: async d => [...W.trades.values()].filter(r => r.day === d),
      saveTrade: async r => { if (W.failSave > 0) { W.failSave--; throw new Error('database went away'); } if (!W.trades.has(r.client_order_id)) W.trades.set(r.client_order_id, r); },
      openTrades: async n => [...W.trades.values()].filter(r => !r.settled).slice(0, n).map(r => ({ ...r })),
      settleTrade: async r => { const x = W.trades.get(r.client_order_id); if (x && !x.settled) Object.assign(x, r, { settled: true }); },
      doneTrades: async () => [...W.trades.values()].filter(r => r.settled && r.filled_qty > 0).map(r => ({ ...r })),
    },
  };
  return W;
}
