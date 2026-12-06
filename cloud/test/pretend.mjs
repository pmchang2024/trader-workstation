// A pretend broker and a pretend database for the cloud Autopilot, so it can be run on this Mac with no network and no keys.
// Used by engine.test.mjs and by phone-preview.mjs.

export const T = (h, m) => new Date(Date.UTC(2026, 11, 7, h + 5, m));               // Monday 2026-12-07, New York time (UTC-5 in December)
export const IDEA = (sym, trigger, score = 80) => ({ id: `${sym}-test`, sym, name: sym, setupName: 'test', score, trigger, stop: +(trigger * .99).toFixed(2), target: +(trigger * 1.02).toFixed(2), risk: +(trigger * .01).toFixed(2) });

export function world(o = {}) {
  let clock = o.at || T(10, 30), seq = 0;
  const W = {
    calls: [], posts: 0, keys: o.keys ?? true,
    acct: { equity: '100000', last_equity: '100000', cash: '100000', status: 'ACTIVE' },
    open: o.open ?? true, positions: [], orders: [], prices: o.prices || {}, ideas: o.ideas === undefined ? { at: 0, ideas: [] } : o.ideas,
    state: { mode: 'off', estop: false, cfg: {}, min_score: 70, next_check: null, last_tick: null, tick_lock: null, mem: {} }, events: [], trades: new Map(), failSave: 0, onState: null,
    set(d) { clock = d; },
  };
  const err = (status, message) => Object.assign(new Error(message), { status });
  async function alpaca(method, path, body) {
    W.calls.push(method + ' ' + path.split('?')[0]);
    const [p, qs = ''] = path.split('?'), q = new URLSearchParams(qs);
    if (method === 'GET' && p === '/v2/account') return W.acct;
    if (method === 'GET' && p === '/v2/clock') return { is_open: W.open, next_open: T(33, 30).toISOString(), next_close: T(16, 0).toISOString() };
    if (method === 'GET' && p === '/v2/positions') return W.positions.map(x => ({ ...x }));
    if (method === 'GET' && p === '/v2/orders') { let l = W.orders; if (q.get('status') === 'open') l = l.filter(x => x.status === 'new' || x.status === 'held' || x.status === 'accepted'); if (q.get('symbols')) l = l.filter(x => x.symbol === q.get('symbols')); if (W.hideOrders) return []; return l.map(x => ({ ...x })); }
    if (method === 'POST' && p === '/v2/orders') {
      W.posts++;
      if (W.orders.some(x => x.client_order_id === body.client_order_id)) throw err(422, 'client_order_id must be unique');
      const id = 'o' + (++seq), px = W.prices[body.symbol];
      const legs = [{ id: id + 'tp', symbol: body.symbol, side: 'sell', type: 'limit', limit_price: body.take_profit.limit_price, status: 'new' }, { id: id + 'sl', symbol: body.symbol, side: 'sell', type: 'stop', stop_price: body.stop_loss.stop_price, status: 'held' }];
      const ord = { id, client_order_id: body.client_order_id, symbol: body.symbol, side: 'buy', qty: body.qty, filled_qty: body.qty, filled_avg_price: String(px), status: 'filled', submitted_at: clock.toISOString(), legs };
      W.orders.unshift(ord); W.orders.push(...legs.map(l => ({ ...l, client_order_id: 'leg-' + l.id, submitted_at: clock.toISOString() })));
      W.positions.push({ symbol: body.symbol, qty: body.qty, avg_entry_price: String(px), current_price: String(px), market_value: String(px * body.qty), unrealized_pl: '0', unrealized_plpc: '0' });
      return ord;
    }
    if (method === 'DELETE' && p === '/v2/orders') { W.orders.forEach(x => { if (x.status === 'new' || x.status === 'held') x.status = 'canceled'; }); return []; }
    if (method === 'DELETE' && p.startsWith('/v2/orders/')) { const x = W.orders.find(x => x.id === p.slice(11)); if (x) x.status = 'canceled'; return null; }
    if (method === 'DELETE' && p === '/v2/positions') { W.positions = []; return []; }
    if (method === 'DELETE' && p.startsWith('/v2/positions/')) { const s = decodeURIComponent(p.slice(14)); W.positions = W.positions.filter(x => x.symbol !== s); return { status: 'accepted', symbol: s }; }
    throw err(404, 'pretend broker has no ' + method + ' ' + p);
  }
  W.h = {
    get keys() { return W.keys; }, now: () => clock, sleep: async () => {}, alpaca,
    prices: async syms => Object.fromEntries(syms.filter(s => W.prices[s] > 0).map(s => [s, W.prices[s]])),
    ideas: async () => W.ideas && { ...W.ideas, at: W.ideas.at || clock.getTime() - 36e5 },
    db: {
      state: async () => { const s = JSON.parse(JSON.stringify(W.state)); if (W.onState) W.onState(); return s; },
      claim: async () => { if (W.state.tick_lock) return false; W.state.tick_lock = 'x'; return true; },
      patch: async p => { for (const k of ['mode', 'estop', 'cfg', 'min_score']) if (p[k] != null) W.state[k] = p[k]; for (const k of ['next_check', 'last_tick', 'tick_lock']) if (k in p) W.state[k] = p[k]; if (p.mem) W.state.mem = { ...W.state.mem, ...p.mem }; },
      event: async (kind, body, x = {}) => { W.events.push({ t: clock.toISOString(), kind, body, ...x }); },
      events: async n => W.events.slice(-n).reverse(),
      trades: async d => [...W.trades.values()].filter(r => r.day === d),
      saveTrade: async r => { if (W.failSave > 0) { W.failSave--; throw new Error('database went away'); } if (!W.trades.has(r.client_order_id)) W.trades.set(r.client_order_id, r); },
    },
  };
  return W;
}
