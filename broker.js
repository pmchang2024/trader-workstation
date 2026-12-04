// Alpaca broker bridge for Trader Workstation (official Alpaca Trading API v2).
// Keys live only in a 0600 file on this Mac and are never sent back to the page.
// Every route needs the X-TWS header and a localhost Host/Origin, so other websites can't call it.
const fs = require('fs'), path = require('path'), os = require('os'), ledger = require('./ledger.js');
let book = {};

const BASE = {
  paper: process.env.ALPACA_BASE_PAPER || 'https://paper-api.alpaca.markets',
  live: process.env.ALPACA_BASE_LIVE || 'https://api.alpaca.markets',
};
const DIR = process.env.TWS_DATA_DIR || (process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Trader Workstation')
  : path.join(os.homedir(), '.trader-workstation'));
const FILE = path.join(DIR, 'broker.json');
const SYM = /^[A-Z][A-Z0-9.]{0,9}$/;
const AUTO_MAX_PER_DAY = 5, AUTO_MAX_POSITION = 0.5;       // hard caps for Autopilot, whatever the page asks for

function load() { try { const c = JSON.parse(fs.readFileSync(FILE, 'utf8')); return c.key && c.secret && BASE[c.mode] ? c : null; } catch { return null; } }
function saveCfg(c) { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(FILE, JSON.stringify(c), { mode: 0o600 }); fs.chmodSync(FILE, 0o600); }

async function alpaca(c, method, p, body) {
  const r = await fetch(BASE[c.mode] + p, {
    method, signal: AbortSignal.timeout(15000),
    headers: { 'APCA-API-KEY-ID': c.key, 'APCA-API-SECRET-KEY': c.secret, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
  if (!r.ok) { const e = new Error(data?.message || `Alpaca HTTP ${r.status}`); e.status = r.status; throw e; }
  return data;
}

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
function readBody(req) {
  return new Promise((ok, no) => { let b = ''; req.on('data', d => { b += d; if (b.length > 8192) { no(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('bad JSON')); } }); req.on('error', no); });
}
function trusted(req, port) {
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!hosts.has(req.headers.host)) return false;                               // blocks DNS-rebinding
  const o = req.headers.origin; if (o && !hosts.has(o.replace(/^https?:\/\//, ''))) return false;
  return req.headers['x-tws'] === '1';                                          // custom header = browsers must preflight, which we never allow
}
const money = n => (Math.round(n * 100) / 100).toFixed(2);
const price = n => n >= 1 ? money(n) : (Math.round(n * 10000) / 10000).toFixed(4);
const mask = k => k ? '••••' + k.slice(-4) : '';
const pubAcct = a => a && ({ status: a.status, equity: +a.equity, cash: +a.cash, buying_power: +a.buying_power, last_equity: +a.last_equity,
  daytrade_count: a.daytrade_count, pattern_day_trader: a.pattern_day_trader, trading_blocked: a.trading_blocked, account_blocked: a.account_blocked, currency: a.currency });
const pubOrder = o => ({ id: o.id, symbol: o.symbol, side: o.side, qty: +o.qty, filled_qty: +o.filled_qty, type: o.type, order_class: o.order_class,
  status: o.status, limit_price: o.limit_price && +o.limit_price, stop_price: o.stop_price && +o.stop_price, filled_avg_price: o.filled_avg_price && +o.filled_avg_price,
  submitted_at: o.submitted_at, filled_at: o.filled_at, auto: String(o.client_order_id || '').startsWith('twsauto-'), legs: (o.legs || []).map(pubOrder) });

// ---------- the broker actions, shared by the page routes and by Autopilot (autopilot.js) ----------
async function statusOf(c) {
  const [a, clock] = await Promise.all([alpaca(c, 'GET', '/v2/account'), alpaca(c, 'GET', '/v2/clock').catch(() => null)]);
  return { connected: true, mode: c.mode, key: mask(c.key), account: pubAcct(a), clock: clock && { is_open: clock.is_open, next_open: clock.next_open, next_close: clock.next_close } };
}
async function positionsOf(c) {
  const p = await alpaca(c, 'GET', '/v2/positions');
  return p.map(x => ({ symbol: x.symbol, qty: +x.qty, avg: +x.avg_entry_price, price: +x.current_price, value: +x.market_value, pl: +x.unrealized_pl, plpc: +x.unrealized_plpc, today: +x.unrealized_intraday_pl }));
}
// Buy with a stop and a goal attached. Returns { error } or { mode, order }.
async function placeOrder(c, b) {
  const sym = String(b.symbol || '').toUpperCase(), qty = Number(b.qty), stop = Number(b.stop), target = Number(b.target), ref = Number(b.ref);
  const no = m => ({ error: m });
  if (!SYM.test(sym)) return no('Bad symbol.');
  if (!Number.isInteger(qty) || qty < 1 || qty > 10000) return no('Shares must be a whole number from 1 to 10,000.');
  if (!(stop > 0) || !(target > stop)) return no('Need a stop below the target.');
  if (ref > 0 && !(stop < ref && target > ref)) return no('The current price must sit between the stop and the target.');
  if (c.mode === 'live' && b.confirm !== sym) return no(`Live order not confirmed: type ${sym} to confirm.`);
  if (b.auto) {                                                                 // Autopilot orders: practice account only, with hard server-side caps
    if (c.mode !== 'paper') return no('Autopilot only trades the Alpaca paper account.');
    if (!(ref > 0)) return no('Autopilot order needs a current price.');
    const nyDay = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), today = nyDay(Date.now());
    const [acct, pos, recent] = await Promise.all([alpaca(c, 'GET', '/v2/account'), alpaca(c, 'GET', '/v2/positions'),
      alpaca(c, 'GET', `/v2/orders?status=all&limit=200&direction=desc&after=${encodeURIComponent(new Date(Date.now() - 20 * 36e5).toISOString())}`)]);
    const mine = recent.filter(o => String(o.client_order_id || '').startsWith('twsauto-') && nyDay(o.submitted_at) === today);
    if (mine.length >= AUTO_MAX_PER_DAY) return no(`Autopilot daily limit reached (${AUTO_MAX_PER_DAY} orders).`);
    if (mine.some(o => o.symbol === sym) || pos.some(x => x.symbol === sym)) return no(`Autopilot already traded or holds ${sym} today.`);
    if (qty * ref > +acct.equity * AUTO_MAX_POSITION) return no(`Autopilot order is over ${AUTO_MAX_POSITION * 100}% of the account.`);
  }
  const body = { symbol: sym, qty: String(qty), side: 'buy', type: 'market', time_in_force: 'day', order_class: 'bracket',
    take_profit: { limit_price: price(target) }, stop_loss: { stop_price: price(stop) }, client_order_id: (b.auto ? 'twsauto-' : 'tws-') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
  const o = await alpaca(c, 'POST', '/v2/orders', body);
  console.log(`[broker ${c.mode}${b.auto ? ' AUTOPILOT' : ''}] BUY ${qty} ${sym} bracket stop ${body.stop_loss.stop_price} target ${body.take_profit.limit_price} → ${o.status} ${o.id}`);
  return { mode: c.mode, order: pubOrder(o) };
}
// Sell everything held in one symbol: cancel its open orders first (bracket legs hold the shares), then sell at market.
async function closeSymbol(c, sym) {
  const open = await alpaca(c, 'GET', `/v2/orders?status=open&symbols=${sym}&nested=true`);
  await Promise.all(open.map(o => alpaca(c, 'DELETE', `/v2/orders/${o.id}`).catch(() => null)));
  const o = await alpaca(c, 'DELETE', `/v2/positions/${encodeURIComponent(sym)}`);
  console.log(`[broker ${c.mode}] CLOSE ${sym} → ${o?.status || 'sent'}`);
  return { ok: true, order: o && pubOrder(o) };
}

async function handle(req, res, u, port) {
  if (!u.pathname.startsWith('/api/broker/')) return false;
  if (req.method === 'OPTIONS' || !trusted(req, port)) { send(res, 403, { error: 'forbidden' }); return true; }
  const route = u.pathname.slice(12), c = load();
  try {
    if (route === 'status') return send(res, 200, c ? await statusOf(c) : { connected: false }), true;
    if (route === 'connect' && req.method === 'POST') {
      const b = await readBody(req), key = String(b.key || '').trim(), secret = String(b.secret || '').trim(), mode = b.mode === 'live' ? 'live' : 'paper';
      if (!/^[A-Za-z0-9]{8,64}$/.test(key) || !/^[A-Za-z0-9/+=]{8,128}$/.test(secret)) return send(res, 400, { error: 'That key or secret does not look right.' }), true;
      if (mode === 'live' && b.ack !== 'REAL MONEY') return send(res, 400, { error: 'Type REAL MONEY to connect a live account.' }), true;
      const n = { key, secret, mode };
      const a = await alpaca(n, 'GET', '/v2/account');                         // only save keys that work
      saveCfg(n);
      return send(res, 200, { connected: true, mode, key: mask(key), account: pubAcct(a) }), true;
    }
    if (route === 'disconnect' && req.method === 'POST') { try { fs.unlinkSync(FILE); } catch {} return send(res, 200, { connected: false }), true; }
    if (!c) return send(res, 400, { error: 'No broker connected.' }), true;

    if (route === 'positions') return send(res, 200, await positionsOf(c)), true;
    if (route === 'book') {                                                     // the trade book: every fill matched into trades with a gain or loss (read-only, see ledger.js)
      if (!book.data || book.key !== c.key || Date.now() - book.at > 4000) book = { key: c.key, at: Date.now(), data: await ledger.read(c, alpaca) };
      return send(res, 200, book.data), true;
    }
    if (route === 'orders') {
      const since = new Date(Date.now() - 3 * 864e5).toISOString();
      const o = await alpaca(c, 'GET', `/v2/orders?status=all&limit=60&nested=true&direction=desc&after=${encodeURIComponent(since)}`);
      return send(res, 200, o.map(pubOrder)), true;
    }
    if (route === 'order' && req.method === 'POST') { const r = await placeOrder(c, await readBody(req)); return send(res, r.error ? 400 : 200, r), true; }
    let m;
    if ((m = route.match(/^cancel\/([0-9a-f-]{36})$/)) && req.method === 'POST') { await alpaca(c, 'DELETE', `/v2/orders/${m[1]}`); return send(res, 200, { ok: true }), true; }
    if ((m = route.match(/^close\/([A-Z][A-Z0-9.]{0,9})$/)) && req.method === 'POST') {
      const b = await readBody(req); if (c.mode === 'live' && b.confirm !== m[1]) return send(res, 400, { error: `Type ${m[1]} to confirm.` }), true;
      return send(res, 200, await closeSymbol(c, m[1])), true;
    }
    send(res, 404, { error: 'unknown broker route' }); return true;
  } catch (e) {
    const keys = e.status === 401 || (e.status === 403 && route === 'connect');
    send(res, keys ? 401 : e.status && e.status < 500 ? 400 : 502, { error: keys ? 'Alpaca rejected the keys (wrong key, or paper keys used for live / live keys for paper).' : 'Alpaca: ' + e.message });
    return true;
  }
}
module.exports = { handle, DIR, load, statusOf, positionsOf, placeOrder, closeSymbol, trusted, send, readBody };
