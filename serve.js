// Local server for Trader Workstation: serves the page and proxies read-only Yahoo Finance data (avoids browser CORS blocks).
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), broker = require('./broker.js'), agents = require('./agents.js'), autopilot = require('./autopilot.js'), feeds = require('./feeds.js'), live = require('./live.js');
const PORT = +process.env.PORT || 8781;
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/pulse': ['pulse.html', 'text/html; charset=utf-8'], '/pulse.js': ['pulse.js', 'text/javascript; charset=utf-8'],
  '/theme.css': ['theme.css', 'text/css; charset=utf-8'], '/tron.css': ['tron.css', 'text/css; charset=utf-8'], '/nav.js': ['nav.js', 'text/javascript; charset=utf-8'], '/session.js': ['session.js', 'text/javascript; charset=utf-8'], '/simple.js': ['simple.js', 'text/javascript; charset=utf-8'], '/helper.js': ['helper.js', 'text/javascript; charset=utf-8'], '/broker-ui.js': ['broker-ui.js', 'text/javascript; charset=utf-8'], '/robinhood-ui.js': ['robinhood-ui.js', 'text/javascript; charset=utf-8'],
  '/agents-ui.js': ['agents-ui.js', 'text/javascript; charset=utf-8'],
  '/quant': ['quant.html', 'text/html; charset=utf-8'], '/quant.js': ['quant.js', 'text/javascript; charset=utf-8'],
  '/terminal': ['terminal.html', 'text/html; charset=utf-8'], '/terminal.js': ['terminal.js', 'text/javascript; charset=utf-8'],
  '/book': ['book.html', 'text/html; charset=utf-8'], '/book.js': ['book.js', 'text/javascript; charset=utf-8'], '/ledger.js': ['ledger.js', 'text/javascript; charset=utf-8'],
  '/trading': ['trading.html', 'text/html; charset=utf-8'], '/trading.js': ['trading.js', 'text/javascript; charset=utf-8'] };

// ---------- news for one stock (Yahoo's public feed for a ticker, cached 2 minutes). Market-wide news and the market desks live in live.js. ----------
const cache = new Map();
async function getFeed(url, ttl = 120000) { const hit = cache.get(url); if (hit && Date.now() - hit.at < ttl) return hit.items; const items = await feeds.read(url); cache.set(url, { at: Date.now(), items }); if (cache.size > 300) cache.delete(cache.keys().next().value); return items; }
const json = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const SYM = /^[A-Za-z0-9.^=-]{1,15}$/;
const INTERVALS = new Set(['1m','2m','5m','15m','30m','60m','1d','1wk']);
const RANGES = new Set(['1d','5d','1mo','60d','3mo','6mo','1y','2y','5y']);
const SPARK = new Set(['1d|5m','5d|15m','3mo|1d']);
const MOVERS = new Set(['day_gainers','day_losers','most_actives']);
const Y = 'https://query1.finance.yahoo.com';

function proxy(res, url) {
  https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' } }, r => {
    res.writeHead(r.statusCode, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); r.pipe(res);
  }).on('error', e => { res.writeHead(502); res.end(JSON.stringify({ error: e.message })); });
}
const bad = res => { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end('{"error":"bad request"}'); };

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), q = k => u.searchParams.get(k) || '';
  if (u.pathname.startsWith('/api/broker/')) return broker.handle(req, res, u, PORT);
  if (u.pathname.startsWith('/api/agents/')) return agents.handle(req, res, u, PORT);
  if (u.pathname.startsWith('/api/auto/')) return autopilot.handle(req, res, u, PORT);
  switch (u.pathname) {
    case '/api/chart': {
      const s = q('symbol'), i = q('interval'), r = q('range');
      if (!SYM.test(s) || !INTERVALS.has(i) || !RANGES.has(r)) return bad(res);
      return proxy(res, `${Y}/v8/finance/chart/${encodeURIComponent(s.toUpperCase())}?interval=${i}&range=${r}&includePrePost=false`);
    }
    case '/api/spark': {
      const list = q('symbols').split(',').filter(Boolean);
      const r = q('range') || '1d', i = q('interval') || '5m';
      if (!list.length || list.length > 20 || !list.every(s => SYM.test(s)) || !SPARK.has(r + '|' + i)) return bad(res);
      return proxy(res, `${Y}/v8/finance/spark?symbols=${list.map(s => encodeURIComponent(s.toUpperCase())).join(',')}&range=${r}&interval=${i}`);
    }
    case '/api/search': {
      const s = q('q').slice(0, 40); if (!s) return bad(res);
      return proxy(res, `${Y}/v1/finance/search?q=${encodeURIComponent(s)}&quotesCount=8&newsCount=10`);
    }
    case '/api/movers': {
      const id = q('id'); if (!MOVERS.has(id)) return bad(res);
      return proxy(res, `${Y}/v1/finance/screener/predefined/saved?scrIds=${id}&count=12`);
    }
  }
  if (u.pathname === '/api/feeds' || u.pathname === '/api/live') return live.handle(req, res, u).catch(e => { res.writeHead(500); res.end(JSON.stringify({ error: e.message })); });
  if (u.pathname === '/api/tickernews') {
    const list = q('symbols').split(',').filter(Boolean).slice(0, 15);
    if (!list.length || !list.every(s => /^[A-Za-z.-]{1,10}$/.test(s))) return bad(res);
    return Promise.all(list.map(async s => { try { return [s.toUpperCase(), (await getFeed(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(s)}&region=US&lang=en-US`)).slice(0, 8)]; } catch (e) { return [s.toUpperCase(), []]; } }))
      .then(rs => json(res, Object.fromEntries(rs)));
  }
  const f = FILES[u.pathname];
  if (!f) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(__dirname, f[0])).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log('Trader Workstation ready on http://localhost:' + PORT + ' (this Mac only)'));
