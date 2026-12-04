// The live room. Two things run here for as long as a page is watching:
//   the newsroom  reads every news feed in turn (one feed about every 1.5 seconds, each feed again every 1 to 15 minutes) and notes each new headline
//   market desks  eight small agents, one per market; every 4 seconds the next desk pulls fresh prices for its market and says what it sees
// Everything is read-only public data. Pages ask /api/live for what happened since they last asked, so what they draw is what really happened.
const { FEEDS, read, key } = require('./feeds.js');
const Y = 'https://query1.finance.yahoo.com';

// [symbol, plain name, 'pt' when the number is an interest rate (its change is shown in points, not percent)]
const DESKS = [
  { id: 'us', name: 'US STOCKS', what: 'The big US stock indexes, stock futures (which trade nearly all night) and the fear gauge', big: 1.2,
    syms: [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq 100'], ['DIA', 'Dow'], ['IWM', 'Small companies'], ['ES=F', 'S&P futures'], ['NQ=F', 'Nasdaq futures'], ['^VIX', 'Fear gauge']],
    words: /\b(stocks?|wall street|s&p|nasdaq|dow jones|equit(y|ies)|shares|earnings|rally|sell-?off|ipo|bull market|bear market)\b/i },
  { id: 'sectors', name: 'SECTORS', what: 'The eleven slices of the US stock market, plus chip makers', big: 1.5,
    syms: [['XLK', 'Tech'], ['XLF', 'Banks'], ['XLE', 'Energy'], ['XLV', 'Health'], ['XLY', 'Shopping'], ['XLP', 'Staples'], ['XLI', 'Industry'], ['XLB', 'Materials'], ['XLU', 'Utilities'], ['XLRE', 'Real estate'], ['XLC', 'Media'], ['SMH', 'Chips']],
    words: /\b(tech|banks?|lenders?|energy|health ?care|pharma|drugmakers?|retail(ers)?|chips?|chipmakers?|semiconductors?|software|utilit(y|ies)|real estate|housing|industrials?|airlines?|automakers?|insurers?)\b/i },
  { id: 'rates', name: 'RATES', what: 'What the US government pays to borrow, from 3 months to 30 years, and how bonds are trading', big: 1,
    syms: [['^IRX', '3-month rate', 'pt'], ['^FVX', '5-year rate', 'pt'], ['^TNX', '10-year rate', 'pt'], ['^TYX', '30-year rate', 'pt'], ['ZN=F', '10-year note futures'], ['TLT', 'Long bonds'], ['HYG', 'Junk bonds']],
    words: /\b(fed|fomc|powell|rate (cut|hike|rise|decision)s?|interest rates?|treasur(y|ies)|yields?|bonds?|inflation|cpi|pce|jobs report|payrolls|unemployment|central banks?|ecb|boj|rbi|bank of (england|japan))\b/i },
  { id: 'commodities', name: 'COMMODITIES', what: 'Oil, gas, metals and crops, traded as futures nearly around the clock', big: 2,
    syms: [['GC=F', 'Gold'], ['SI=F', 'Silver'], ['HG=F', 'Copper'], ['CL=F', 'Oil (US)'], ['BZ=F', 'Oil (Brent)'], ['NG=F', 'Natural gas'], ['ZC=F', 'Corn'], ['ZW=F', 'Wheat'], ['ZS=F', 'Soybeans']],
    words: /\b(oil|crude|brent|opec|gold|silver|copper|natural gas|lng|commodit(y|ies)|wheat|corn|soybeans?|metals?|mining|miners?|lithium|rare earths?)\b/i },
  { id: 'crypto', name: 'CRYPTO', what: 'The biggest cryptocurrencies. This market never closes', big: 4,
    syms: [['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ether'], ['SOL-USD', 'Solana'], ['XRP-USD', 'XRP'], ['BNB-USD', 'BNB'], ['DOGE-USD', 'Dogecoin']],
    words: /\b(bitcoin|btc|ether|ethereum|crypto\w*|stablecoins?|solana|xrp|dogecoin|tokens?|blockchain|coinbase|binance|defi)\b/i },
  { id: 'fx', name: 'CURRENCIES', what: 'The US dollar against the other big currencies. Trades all day and night on weekdays', big: .7,
    syms: [['DX-Y.NYB', 'Dollar index'], ['EURUSD=X', 'Euro in dollars'], ['GBPUSD=X', 'Pound in dollars'], ['AUDUSD=X', 'Aussie in dollars'], ['USDJPY=X', 'Yen per dollar'], ['USDCNY=X', 'Yuan per dollar'], ['USDCAD=X', 'Canadian per dollar'], ['USDMXN=X', 'Pesos per dollar']],
    words: /\b(dollar|euro|yen|pound|sterling|yuan|renminbi|rupee|peso|franc|currenc(y|ies)|forex|fx|exchange rate)\b/i },
  { id: 'world', name: 'WORLD', what: 'Stock markets outside the US: Europe, Asia and Brazil', big: 1.5,
    syms: [['^FTSE', 'London'], ['^GDAXI', 'Germany'], ['^FCHI', 'France'], ['^STOXX50E', 'Europe 50'], ['^N225', 'Japan'], ['^HSI', 'Hong Kong'], ['000001.SS', 'Shanghai'], ['^KS11', 'South Korea'], ['^NSEI', 'India'], ['^BVSP', 'Brazil']],
    words: /\b(china|chinese|japan(ese)?|europe(an)?|india(n)?|german(y)?|france|french|uk|britain|british|hong kong|korea(n)?|brazil|asia(n)?|emerging markets?|nikkei|ftse|dax|hang seng|tariffs?|trade war)\b/i },
  { id: 'big', name: 'BIG NAMES', what: 'The largest US companies, the ones that move the indexes', big: 3,
    syms: [['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'Nvidia'], ['AMZN', 'Amazon'], ['GOOGL', 'Alphabet'], ['META', 'Meta'], ['TSLA', 'Tesla'], ['AVGO', 'Broadcom'], ['JPM', 'JPMorgan'], ['BRK-B', 'Berkshire'], ['LLY', 'Eli Lilly'], ['WMT', 'Walmart'], ['XOM', 'Exxon'], ['UNH', 'UnitedHealth']],
    words: /\b(apple|microsoft|nvidia|amazon|alphabet|google|meta|facebook|tesla|broadcom|jpmorgan|berkshire|buffett|eli lilly|walmart|exxon|unitedhealth|musk|openai|anthropic)\b/i },
];
const desksFor = title => DESKS.filter(d => d.words.test(title)).map(d => d.id);

const N = { items: new Map(), src: new Map(FEEDS.map(f => [f.id, { id: f.id, name: f.name, beat: f.beat, ok: null, error: '', at: 0, count: 0, newest: null, fresh: 0, ms: 0 }])), i: 0, busy: false, priming: null, primed: false };
const D = new Map(DESKS.map(d => [d.id, { id: d.id, name: d.name, what: d.what, rows: [], at: 0, line: '', up: 0, down: 0, live: 0, heads: [], n: 0, ms: 0, error: '' }]));
const E = []; let seq = 0, lastAsk = 0, di = 0, deskBusy = false;
const emit = e => { e.seq = ++seq; e.t = Date.now(); E.push(e); if (E.length > 400) E.shift(); };
const watched = () => Date.now() - lastAsk < 90000;

// ---------- newsroom ----------
async function readFeed(f, quiet) {
  const s = N.src.get(f.id), t0 = Date.now(), first = !s.at; let fresh = 0;
  try {
    const items = await read(f.url, f.kind, 9000); let newest = null;
    for (const it of items) { if (it.t && (!newest || it.t > newest)) newest = it.t; const k = key(it.title); if (N.items.has(k)) continue;
      const item = { title: it.title, link: it.link, t: it.t, desc: it.desc, src: f.id, srcName: it.by || f.name, first: Date.now(), desks: desksFor(it.title) }; N.items.set(k, item);
      if (!first && !quiet && it.t && Date.now() - it.t < 6 * 3600e3) { fresh++; emit({ kind: 'news', src: f.id, srcName: item.srcName, title: it.title, link: it.link, at: it.t, desks: item.desks }); } }
    Object.assign(s, { ok: true, error: '', at: Date.now(), count: items.length, newest, fresh, ms: Date.now() - t0 });
  } catch (e) { Object.assign(s, { ok: false, error: String(e.cause?.code || e.message).slice(0, 60), at: Date.now(), fresh: 0, ms: Date.now() - t0 }); }
  if (!quiet) emit({ kind: 'read', src: f.id, name: f.name, ok: s.ok, n: s.count, fresh, ms: s.ms });
  if (N.items.size > 4000) { const cut = Date.now() - 48 * 3600e3; for (const [k, v] of N.items) if ((v.t || v.first) < cut) N.items.delete(k); }
}
function prime() {                                                               // the first pass reads every feed at once, so there is something to show right away
  if (!N.priming) N.priming = (async () => { const q = [...FEEDS]; await Promise.all(Array.from({ length: 10 }, async () => { while (q.length) await readFeed(q.shift(), true); }));
    N.primed = true; const ok = [...N.src.values()].filter(s => s.ok).length; emit({ kind: 'lap', ok, total: FEEDS.length, headlines: N.items.size }); })();
  return N.priming;
}
setInterval(async () => {
  if (!watched() || !N.primed || N.busy) return; const now = Date.now();
  for (let k = 0; k < FEEDS.length; k++) { const f = FEEDS[(N.i + k) % FEEDS.length]; if (now - N.src.get(f.id).at < f.every) continue;
    N.i = (N.i + k + 1) % FEEDS.length; N.busy = true; try { await readFeed(f); } finally { N.busy = false; } return; }
}, 1500);
const sorted = () => [...N.items.values()].sort((a, b) => (b.t || 0) - (a.t || 0));

// ---------- market desks ----------
const mag = r => r.unit === 'pt' ? Math.abs(r.chg) * 20 : Math.abs(r.chg);         // lets a rate move be compared with a price move: 0.05 of a point counts like 1%
const fmt = r => r.unit === 'pt' ? `${r.chg >= 0 ? 'up' : 'down'} ${Math.abs(r.chg).toFixed(2)} pt` : `${r.chg >= 0 ? 'up' : 'down'} ${Math.abs(r.chg).toFixed(2)}%`;
async function scan(d) {
  const o = D.get(d.id), t0 = Date.now();
  try {
    const r = await fetch(`${Y}/v8/finance/spark?symbols=${d.syms.map(s => encodeURIComponent(s[0])).join(',')}&range=1d&interval=1m`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('prices answered HTTP ' + r.status);
    const j = await r.json(), now = Date.now();
    const rows = d.syms.map(([sym, label, unit]) => { const q = j[sym]; if (!q) return null; const c = q.close || [], ts = q.timestamp || []; let i = c.length - 1; while (i >= 0 && c[i] == null) i--;
      const prev = q.chartPreviousClose ?? q.previousClose; if (i < 0 || !(prev > 0)) return null; const px = c[i], t = ts[i] * 1000;
      return { sym, label, px, chg: unit === 'pt' ? px - prev : (px - prev) / prev * 100, unit: unit || '%', t, live: now - t < 25 * 60000 }; }).filter(Boolean);
    if (!rows.length) throw new Error('no prices came back');
    const top = [...rows].sort((a, b) => mag(b) - mag(a))[0], up = rows.filter(r => r.chg > .004).length, down = rows.filter(r => r.chg < -.004).length, live = rows.filter(r => r.live).length;
    const hot = rows.filter(r => mag(r) >= d.big).map(r => r.label), cut = now - 12 * 3600e3, heads = sorted().filter(i => i.t > cut && i.desks.includes(d.id));
    const line = `${top.label} ${fmt(top)} is the biggest move. ${up} up, ${down} down${rows.length - up - down ? `, ${rows.length - up - down} flat` : ''}.${live ? '' : ' This market is closed: these are its last prices.'}`;
    Object.assign(o, { rows, at: now, line, up, down, live, hot, n: heads.length, heads: heads.slice(0, 3).map(({ title, link, t, srcName }) => ({ title, link, t, srcName })), ms: now - t0, error: '' });
    emit({ kind: 'desk', id: d.id, name: d.name, line, top: { label: top.label, chg: top.chg, unit: top.unit }, up, down, live, n: rows.length, heads: heads.length, hot, ms: o.ms });
  } catch (e) { o.error = String(e.message).slice(0, 80); o.at = Date.now(); emit({ kind: 'desk', id: d.id, name: d.name, error: o.error, ms: Date.now() - t0 }); }
}
let lastScan = 0;                                                                // the first lap goes quickly so every desk has something to show; after that, one desk every 4 seconds
setInterval(async () => { if (!watched() || deskBusy) return; const firstLap = [...D.values()].some(o => !o.at); if (!firstLap && Date.now() - lastScan < 3900) return;
  deskBusy = true; lastScan = Date.now(); const d = DESKS[di]; di = (di + 1) % DESKS.length; try { await scan(d); } finally { deskBusy = false; } }, 700);

// ---------- what pages ask for ----------
const json = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const sources = () => [...N.src.values()];
async function handle(req, res, u) {
  lastAsk = Date.now();
  if (u.pathname === '/api/live') {
    prime(); const since = +u.searchParams.get('since') || 0, src = sources(), newest = Math.max(0, ...src.map(s => s.newest || 0));
    return json(res, { seq, at: Date.now(), events: E.filter(e => e.seq > since).slice(since ? -150 : -25), desks: [...D.values()], sources: src,
      stats: { headlines: N.items.size, sources: FEEDS.length, ok: src.filter(s => s.ok).length, newest: newest || null, prices: [...D.values()].reduce((a, d) => a + d.rows.length, 0), desks: DESKS.length, cycle: DESKS.length * 4000 } });
  }
  if (u.pathname === '/api/feeds') {
    await prime(); const n = Math.min(1500, Math.max(1, +u.searchParams.get('n') || 1500)), lite = u.searchParams.get('lite') === '1';
    const items = sorted().slice(0, n).map(({ title, link, t, desc, src, srcName }) => lite ? { title, link, t, src, srcName } : { title, link, t, desc, src, srcName });
    return json(res, { at: Date.now(), sources: sources().map(({ id, name, beat, ok, error, count, at, newest }) => ({ id, name, beat, ok: !!ok, error, count, at, newest })), items });
  }
  res.writeHead(404); res.end('not found');
}
module.exports = { handle, DESKS };
