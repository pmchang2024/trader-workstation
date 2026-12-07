// Shows the phone page on this Mac against a pretend login, a pretend broker and a pretend database.
// No network, no keys, no real account: it is for looking at the page and trying its buttons safely.
//   node cloud/test/phone-preview.mjs      then open http://localhost:8795
// It runs the real engine (the same code the cloud runs) once every 3 seconds, the way the database schedule does.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tick, control } from '../supabase/functions/autopilot/engine.js';
import { T, IDEA, world } from './pretend.mjs';

const PORT = +process.env.PORT || 8795, DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../docs');
// The pretend login. It only works on this pretend server; it is not a real account anywhere.
const LOGIN = { email: 'preview@example.test', password: 'pretend-only-4821' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// a pretend Monday morning with four ideas, one of them about to cross its buy level, and one position of your own
const began = Date.now(), START = T(10, 30).getTime();
const W = world({ at: new Date(START), ideas: { ideas: [IDEA('NVDA', 142.5, 86), IDEA('AMD', 171.2, 81), IDEA('MSFT', 448, 77), IDEA('PLTR', 71.4, 74)] }, prices: { NVDA: 142.1, AMD: 169.9, MSFT: 452.6, PLTR: 70.3, AAPL: 229.45 } });
W.positions.push({ symbol: 'AAPL', qty: '10', avg_entry_price: '228.10', current_price: '229.45', market_value: '2294.50', unrealized_pl: '13.50', unrealized_plpc: '0.0059' });
// some finished trades from the week before, so the scorecard has something to show
[['MSFT', 20, 440, 446.2, 'goal', 82, 'breakout20'], ['AMD', 50, 168, 166.3, 'stop', 76, 'pullback'], ['NVDA', 60, 139, 141.8, 'goal', 91, 'leader'], ['PLTR', 120, 70, 70.4, 'close', 73, 'breakout20'], ['AVGO', 15, 232, 229.7, 'stop', 84, 'breakout20'], ['COST', 2, 1108.25, 1106.18, 'close', null, null]]
  .forEach(([sym, q, buy, sell, how, score, setup], i) => { const day = `2026-12-0${1 + (i >> 1)}`, setup_name = { breakout20: 'New 20-day high', pullback: 'Dip in an uptrend', leader: 'Strong trend leader' }[setup] || null;
    W.trades.set(`twsauto-${day.replaceAll('-', '')}-${sym}`, { client_order_id: `twsauto-${day.replaceAll('-', '')}-${sym}`, day, sym, qty: q, score, setup, setup_name, settled: true, filled_qty: q, buy_price: buy, exit_price: sell, exit_t: `${day}T${15 + i}:00:00Z`, exit_how: how, pl: (sell - buy) * q }); });
W.market = { start: 734.21, last: 728.16 };
setInterval(() => {
  W.set(new Date(START + Date.now() - began));
  for (const s of Object.keys(W.prices)) W.prices[s] = +(W.prices[s] * (1 + (Math.random() - .42) * .0012)).toFixed(2);   // prices wander, mostly up
  for (const p of W.positions) { const px = W.prices[p.symbol]; if (!px) continue; const pl = (px - +p.avg_entry_price) * +p.qty;
    Object.assign(p, { current_price: String(px), market_value: String(px * +p.qty), unrealized_pl: String(pl), unrealized_plpc: String(px / +p.avg_entry_price - 1) }); }
  const pl = W.positions.reduce((t, p) => t + +p.unrealized_pl, 0); W.acct.equity = String(100000 + pl);
}, 1000);
setInterval(() => { tick(W.h).catch(e => console.error('tick failed:', e.message)); }, 3000);

const access = new Set(), refreshes = new Set(), rnd = () => crypto.randomBytes(18).toString('hex');
const session = () => { const a = 'pa-' + rnd(), r = 'pr-' + rnd(); access.add(a); refreshes.add(r);
  return { access_token: a, refresh_token: r, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'preview-owner', email: LOGIN.email } }; };
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(obj == null ? '' : JSON.stringify(obj)); };
const read = req => new Promise(ok => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } }); });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && u.pathname === '/auth/v1/token') {
      const b = await read(req), grant = u.searchParams.get('grant_type');
      if (grant === 'password' && b.email === LOGIN.email && b.password === LOGIN.password) return send(res, 200, session());
      if (grant === 'refresh_token' && refreshes.delete(b.refresh_token)) return send(res, 200, session());
      return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
    }
    if (req.method === 'POST' && u.pathname === '/auth/v1/logout') { access.delete((req.headers.authorization || '').replace(/^Bearer\s+/i, '')); return send(res, 204); }
    if (req.method === 'POST' && u.pathname === '/functions/v1/autopilot/control') {
      if (!access.has((req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) return send(res, 401, { error: 'Sign in first.' });
      const b = await read(req);
      try { return send(res, 200, await control(W.h, String(b.action || 'status'), b)); }
      catch (e) { return send(res, e.http || 500, { error: e.http ? e.message : 'Something went wrong on the server. Try again in a moment.' }); }
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'not here' });
    if (u.pathname === '/config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' }); return res.end("window.TWS_CLOUD = { url: location.origin, key: 'pretend' };\n"); }
    const file = path.join(DOCS, u.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(u.pathname)));
    if (!file.startsWith(DOCS + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(file));
  } catch (e) { send(res, 500, { error: e.message }); }
}).listen(PORT, '127.0.0.1', () => console.log(`phone page preview: http://localhost:${PORT}  (pretend login is at the top of cloud/test/phone-preview.mjs)`));
