'use strict';
/* Market Pulse — scans public market news feeds and prices through the local Trader Workstation server. */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const LS = { get(k, d) { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tws.' + k, JSON.stringify(v)); } catch (e) {} } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 2) => n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = n => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2) + '%';
const ud = n => n >= 0 ? 'up' : 'dn';
const TZ = 'America/New_York';
const hmFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
function nyNow() { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit', hour12: false }).formatToParts(new Date())) p[x.type] = x.value;
  const h = +p.hour % 24; return { date: `${p.year}-${p.month}-${p.day}`, wd: p.weekday, min: h * 60 + +p.minute, hms: `${String(h).padStart(2, '0')}:${p.minute}:${p.second}` }; }
const HOL = new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']);
const EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

// ---------- classification (keyword based) ----------
const TOPICS = [
  ['Fed & rates', /\bfed\b|fomc|powell|warsh|rate (cut|hike)|interest rate|treasur|yields?\b|bond market|central bank/i],
  ['Economy & data', /\bcpi\b|\bppi\b|inflation|payroll|jobless|unemployment|\bjobs\b|\bgdp\b|retail sales|\bpmi\b|consumer (confidence|sentiment|spending)|housing|recession|economy/i],
  ['Earnings', /earnings|\beps\b|revenue|quarterly|\bq[1-4]\b|guidance|forecast|results|beats|misses|outlook/i],
  ['Deals & IPOs', /merger|acqui|buyout|takeover|\bipo\b|listing|to buy\b|stake|spin-?off|nasdaq-100/i],
  ['Analysts', /upgrade|downgrade|price target|analyst|rating|initiat|overweight|underweight|outperform/i],
  ['AI & tech', /\bai\b|artificial intelligence|chip|semiconductor|nvidia|openai|anthropic|data cent|cloud|gpu|software/i],
  ['Energy & commodities', /\boil\b|crude|opec|natural gas|\bgold\b|silver|copper|commodit|brent|wti/i],
  ['Crypto', /bitcoin|crypto|ether|stablecoin|blockchain|coinbase|\btoken/i],
  ['Regulation & legal', /\bsec\b|\bftc\b|\bdoj\b|antitrust|lawsuit|probe|regulat|court|settle|charges|fine[sd]?\b/i],
  ['Politics & world', /china|russia|ukraine|israel|iran|\bwar\b|election|trump|congress|white house|tariff|sanction|geopolit/i],
  ['Insider trades', /director .* (sells|buys)|officer .* (sells|buys)|executive .* (sells|buys)|insider/i],
];
const POS = /\b(surge|soar|jump|rall(y|ies)|gain|beat|record high|upgrade|rebound|climb|boost|top estimates|raises?)\w*/i;
const NEG = /\b(plunge|tumble|slump|sink|fall|drop|miss|downgrade|cut|layoff|slide|selloff|sell-off|rout|warn|lawsuit|probe|loss|crash|lower)\w*/i;
const NAMES = { apple: 'AAPL', nvidia: 'NVDA', tesla: 'TSLA', microsoft: 'MSFT', amazon: 'AMZN', meta: 'META', alphabet: 'GOOGL', google: 'GOOGL', netflix: 'NFLX', intel: 'INTC',
  broadcom: 'AVGO', oracle: 'ORCL', salesforce: 'CRM', palantir: 'PLTR', coinbase: 'COIN', jpmorgan: 'JPM', 'goldman sachs': 'GS', 'morgan stanley': 'MS', boeing: 'BA', walmart: 'WMT',
  costco: 'COST', nike: 'NKE', disney: 'DIS', exxon: 'XOM', chevron: 'CVX', pfizer: 'PFE', 'eli lilly': 'LLY', unitedhealth: 'UNH', berkshire: 'BRK-B', 'bank of america': 'BAC',
  'wells fargo': 'WFC', citigroup: 'C', visa: 'V', mastercard: 'MA', paypal: 'PYPL', uber: 'UBER', airbnb: 'ABNB', shopify: 'SHOP', adobe: 'ADBE', qualcomm: 'QCOM', micron: 'MU',
  'super micro': 'SMCI', dell: 'DELL', ibm: 'IBM', cisco: 'CSCO', starbucks: 'SBUX', "mcdonald's": 'MCD', 'coca-cola': 'KO', pepsico: 'PEP', 'home depot': 'HD', target: 'TGT',
  ford: 'F', 'general motors': 'GM', rivian: 'RIVN', 'advanced micro': 'AMD', amd: 'AMD', 'taiwan semiconductor': 'TSM', tsmc: 'TSM', asml: 'ASML', alibaba: 'BABA', docusign: 'DOCU',
  crowdstrike: 'CRWD', snowflake: 'SNOW', robinhood: 'HOOD', 'palo alto': 'PANW', moderna: 'MRNA', 'johnson & johnson': 'JNJ', merck: 'MRK', abbvie: 'ABBV', caterpillar: 'CAT',
  bitcoin: 'BTC-USD', ethereum: 'ETH-USD', 'bloom energy': 'BE', 'micro strategy': 'MSTR', microstrategy: 'MSTR', strategy: null, spotify: 'SPOT', snap: 'SNAP' };
const NAME_RE = new RegExp(`\\b(${Object.keys(NAMES).filter(k => NAMES[k]).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
const STOP = new Set(['A', 'I', 'AI', 'IT', 'ON', 'ALL', 'ARE', 'FOR', 'NOW', 'ONE', 'CEO', 'CFO', 'IPO', 'SEC', 'FED', 'GDP', 'CPI', 'PPI', 'US', 'USA', 'UK', 'EU', 'ETF', 'Q1', 'Q2', 'Q3', 'Q4', 'EPS', 'AND', 'THE', 'NEW', 'BIG', 'OPEN', 'ANY', 'CAN', 'GO', 'SO', 'BE', 'HAS', 'TWO', 'WSJ', 'FTC', 'DOJ', 'OPEC', 'NYSE', 'ARR', 'IAM', 'GPT']);
let watch = LS.get('watch', ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AMD', 'GOOGL']);
function classify(it) {
  const text = it.title + ' ' + it.desc;
  it.topics = TOPICS.filter(([, re]) => re.test(text)).map(([n]) => n);
  const p = POS.test(it.title), n = NEG.test(it.title); it.tone = p && !n ? 'pos' : n && !p ? 'neg' : null;
  const tk = new Set();
  for (const m of text.matchAll(/\$([A-Z]{1,5})\b/g)) tk.add(m[1]);
  for (const m of text.matchAll(/\((?:NASDAQ|NYSE|NYSEAMERICAN|AMEX|OTC)\s*:\s*([A-Z.]{1,6})\)/gi)) tk.add(m[1].toUpperCase());
  for (const m of it.title.matchAll(NAME_RE)) { const s = NAMES[m[1].toLowerCase()]; if (s) tk.add(s); }
  for (const s of watch) if (s.length >= 2 && !STOP.has(s) && new RegExp(`\\b${s.replace(/[.^=-]/g, '\\$&')}\\b`).test(it.title)) tk.add(s);
  it.tickers = [...tk].filter(s => !STOP.has(s)).slice(0, 6);
  return it;
}

// ---------- state ----------
const S = { items: [], sources: [], topic: null, src: null, q: '', seen: new Set(LS.get('pulse.seen', [])), kws: LS.get('pulse.kws', ['Fed', 'earnings']), first: true, newIds: new Set(), mover: 'day_gainers', quotes: {} };
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
function serverDown(on) {
  const b = $('#banner'); b.style.display = on ? 'block' : 'none';
  if (on) b.innerHTML = `<b>The data server isn't answering.</b> Prices and headlines come through it. Start it by double-clicking <b>Start Trader Workstation.command</b> in the trader-workstation folder, or run <code>node serve.js</code> there, then press Refresh.`;
}

// ---------- prices ----------
const STRIP = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq 100'], ['DIA', 'Dow'], ['IWM', 'Russell'], ['^VIX', 'VIX'], ['^TNX', '10Y yield'], ['DX-Y.NYB', 'Dollar'], ['CL=F', 'Oil'], ['GC=F', 'Gold'], ['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ether']];
const SECTORS = [['XLK', 'Tech'], ['XLC', 'Comms'], ['XLY', 'Discretionary'], ['XLF', 'Financials'], ['XLV', 'Health'], ['XLI', 'Industrials'], ['XLE', 'Energy'], ['XLB', 'Materials'], ['XLP', 'Staples'], ['XLU', 'Utilities'], ['XLRE', 'Real estate'], ['SMH', 'Semis']];
async function loadPrices() {
  const syms = [...STRIP.map(s => s[0]), ...SECTORS.map(s => s[0]), ...watch.filter(s => !STRIP.some(x => x[0] === s))];
  for (let i = 0; i < syms.length; i += 20) {
    try { const j = await getJSON(`/api/spark?symbols=${syms.slice(i, i + 20).map(encodeURIComponent).join(',')}&range=1d&interval=5m`);
      for (const [k, d] of Object.entries(j || {})) { const c = (d.close || []).filter(x => x != null); if (c.length) S.quotes[k] = { p: c.at(-1), prev: d.chartPreviousClose ?? d.previousClose }; }
      serverDown(false); } catch (e) { serverDown(true); }
  }
  const chg = s => { const q = S.quotes[s]; return q && q.prev ? (q.p - q.prev) / q.prev * 100 : null; };
  $('#strip').innerHTML = STRIP.map(([s, n]) => { const q = S.quotes[s], c = chg(s);
    return `<div class="card"><span class="lbl">${n}</span><b>${q ? (s === '^TNX' ? nf(q.p, 3) + '%' : nf(q.p, q.p < 10 ? 3 : 2)) : '—'}</b><span class="${c == null ? 'dim' : ud(c)}">${pct(c)}</span></div>`; }).join('');
  const sec = SECTORS.map(([s, n]) => ({ s, n, c: chg(s) })).sort((a, b) => (b.c ?? -99) - (a.c ?? -99));
  $('#heat').innerHTML = sec.map(x => { const a = Math.min(1, Math.abs(x.c ?? 0) / 2.5), bg = x.c == null ? '#141b24' : x.c >= 0 ? `rgba(61,220,132,${.12 + a * .55})` : `rgba(255,77,94,${.12 + a * .55})`;
    return `<div style="background:${bg}" data-q="${x.s}" title="Filter headlines for ${x.n}"><b>${x.s}</b>${x.n}<br><span>${pct(x.c)}</span></div>`; }).join('');
  const up = sec.filter(x => x.c > 0).length, wu = watch.filter(s => chg(s) > 0).length, wk = watch.filter(s => chg(s) != null).length;
  $('#breadth').innerHTML = `${up} of ${sec.length} sectors up · watchlist ${wu} of ${wk} up · leader <span class="up">${sec[0]?.n}</span>, laggard <span class="dn">${sec.at(-1)?.n}</span>`;
}
async function loadMovers() {
  try { const j = await getJSON(`/api/movers?id=${S.mover}`); const qs = j?.finance?.result?.[0]?.quotes || [];
    $('#movers').innerHTML = qs.slice(0, 8).map(q => `<tr><td><a href="/?sym=${encodeURIComponent(q.symbol)}"><b>${esc(q.symbol)}</b></a> <span class="dim" style="font-size:10px">${esc((q.shortName || '').slice(0, 18))}</span></td><td class="${ud(q.regularMarketChangePercent)}">${pct(q.regularMarketChangePercent)}</td></tr>`).join('');
  } catch (e) { $('#movers').innerHTML = '<tr><td class="dim">Unavailable.</td></tr>'; }
}

// ---------- headlines ----------
async function loadFeeds() {
  $('#upd').textContent = 'scanning feeds…';
  try {
    const j = await getJSON('/api/feeds'); serverDown(false);
    S.sources = j.sources; const fresh = [];
    S.items = j.items.map(classify);
    const had = S.seen.size > 0;
    for (const it of S.items) { const unseen = !S.seen.has(it.link); if (had && unseen) S.newIds.add(it.link); it.isNew = S.newIds.has(it.link); if (unseen && !S.first) fresh.push(it); }
    S.items.forEach(it => S.seen.add(it.link)); LS.set('pulse.seen', [...S.seen].slice(-2000));
    for (const it of fresh) { const hit = S.kws.find(k => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(it.title)); if (hit) ring(hit, it); }
    S.first = false;
    $('#upd').textContent = `${S.items.length} headlines from ${j.sources.filter(s => s.ok).length}/${j.sources.length} sources · updated ${hmFmt.format(new Date())} ET`;
    render();
  } catch (e) { serverDown(true); $('#upd').textContent = 'feeds unavailable'; }
}
let actx = null; addEventListener('pointerdown', () => { if (!actx) try { actx = new AudioContext(); } catch (e) {} }, { once: true });
function ring(kw, it) {
  const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = `<b class="am">“${esc(kw)}”</b> · ${esc(it.srcName)}<br><a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer" style="color:#fff">${esc(it.title)}</a>`;
  $('#toasts').appendChild(d); setTimeout(() => d.remove(), 12000);
  if (actx) { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 990; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(.1, actx.currentTime); g.gain.exponentialRampToValueAtTime(.001, actx.currentTime + .3); o.start(); o.stop(actx.currentTime + .31); }
  try { if (Notification.permission === 'granted') new Notification(`News: ${kw}`, { body: it.title }); } catch (e) {}
}
function itemHTML(it) {
  const t = it.t ? new Date(it.t) : null, recent = it.t && Date.now() - it.t < 30 * 60000;
  const kw = S.kws.filter(k => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(it.title));
  return `<div class="item ${recent ? 'fresh' : ''}"><div class="tm">${t ? hmFmt.format(t) : '—'}<br>${t ? ago(it.t) + ' ago' : ''}</div><div>
    <a class="h" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>${it.desc && it.desc !== it.title ? `<p>${esc(it.desc)}</p>` : ''}
    <div class="meta"><span class="tag src">${esc(it.srcName)}</span>${it.isNew ? '<span class="tag new">NEW</span>' : ''}${it.tone ? `<span class="tag ${it.tone}">${it.tone === 'pos' ? '▲ upbeat' : '▼ downbeat'}</span>` : ''}
    ${it.tickers.map(s => { const q = S.quotes[s], c = q && q.prev ? (q.p - q.prev) / q.prev * 100 : null; return `<span class="tag tk" data-sym="${esc(s)}" title="Open ${esc(s)} in the workstation">${esc(s)}${c != null ? ` <span class="${ud(c)}">${pct(c)}</span>` : ''}</span>`; }).join('')}
    ${it.topics.map(x => `<span class="tag">${x}</span>`).join('')}${kw.map(k => `<span class="tag kw">★ ${esc(k)}</span>`).join('')}</div></div></div>`;
}
function render() {
  const now = Date.now(), q = S.q.toLowerCase();
  const list = S.items.filter(it => (!S.topic || it.topics.includes(S.topic)) && (!S.src || it.src === S.src) &&
    (!q || (it.title + ' ' + it.desc + ' ' + it.tickers.join(' ')).toLowerCase().includes(q)));
  $('#count').textContent = list.length;
  $('#feed').innerHTML = list.slice(0, 250).map(itemHTML).join('') || '<div class="dim" style="padding:20px;text-align:center">No headlines match.</div>';
  // topic radar (12h)
  const recent = S.items.filter(it => it.t && now - it.t < 12 * 3600e3), counts = TOPICS.map(([n]) => [n, recent.filter(it => it.topics.includes(n)).length]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...counts.map(c => c[1]));
  $('#topics').innerHTML = counts.map(([n, c]) => { const pos = recent.filter(it => it.topics.includes(n) && it.tone === 'pos').length, neg = recent.filter(it => it.topics.includes(n) && it.tone === 'neg').length;
    return `<div data-topic="${n}" title="${pos} upbeat · ${neg} downbeat"><span class="${S.topic === n ? 'up' : ''}">${n}</span><i style="width:${c / max * 100}%;background:${pos > neg ? 'var(--green)' : neg > pos ? 'var(--red)' : 'var(--teal)'}"></i><em>${c}</em></div>`; }).join('');
  // trending tickers (24h)
  const day = S.items.filter(it => it.t && now - it.t < 24 * 3600e3), tc = {};
  for (const it of day) for (const s of it.tickers) (tc[s] ||= { n: 0, pos: 0, neg: 0 }), tc[s].n++, it.tone && tc[s][it.tone]++;
  $('#trend').innerHTML = Object.entries(tc).sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([s, v]) => { const q2 = S.quotes[s], c = q2 && q2.prev ? (q2.p - q2.prev) / q2.prev * 100 : null;
    return `<tr><td><a href="#" data-q="${esc(s)}"><b>${esc(s)}</b></a> <span class="dim">${v.n} stories</span> ${v.pos ? `<span class="up">▲${v.pos}</span>` : ''} ${v.neg ? `<span class="dn">▼${v.neg}</span>` : ''}</td><td>${c != null ? `<span class="${ud(c)}">${pct(c)}</span>` : `<a href="/?sym=${encodeURIComponent(s)}" class="dim">chart →</a>`}</td></tr>`; }).join('') || '<tr><td class="dim">None yet.</td></tr>';
  // filters
  $('#fTopics').innerHTML = `<button class="${!S.topic ? 'on' : ''}" data-topic="">All topics</button>` + TOPICS.map(([n]) => `<button class="${S.topic === n ? 'on' : ''}" data-topic="${n}">${n}</button>`).join('');
  const okSrc = S.sources.filter(s => s.ok), shown = S.srcOpen ? okSrc : okSrc.filter(s => s.id === S.src);   // with dozens of sources the full row of buttons stays folded until asked for
  $('#fSources').innerHTML = `<button class="${!S.src ? 'on' : ''}" data-src="">All ${okSrc.length} sources</button>` + shown.map(s => `<button class="${S.src === s.id ? 'on' : ''}" data-src="${s.id}">${esc(s.name)}</button>`).join('') + `<button data-srcmore="1">${S.srcOpen ? 'Hide the list ▴' : 'Pick one source ▾'}</button>`;
  // official
  $('#official').innerHTML = S.items.filter(it => it.src === 'fed' || it.src === 'sec').slice(0, 8).map(it => `<div class="item" style="grid-template-columns:44px 1fr"><div class="tm">${it.t ? dayFmt.format(new Date(it.t)) : ''}</div><div><a class="h" style="font-size:11.5px" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a><div class="meta"><span class="tag src">${esc(it.srcName)}</span></div></div></div>`).join('') || '<div class="dim">None.</div>';
  $('#sources').innerHTML = S.sources.map(s => `<div><span>${s.ok ? '<span class="up">●</span>' : '<span class="dn">●</span>'} ${esc(s.name)}</span><span class="dim">${s.ok ? s.count + ' items' : esc(s.error || 'failed')}</span></div>`).join('');
  $('#kws').innerHTML = S.kws.map(k => `<span>${esc(k)} <b data-kw="${esc(k)}">✕</b></span>`).join('') || '<span class="dim" style="border:0">No keywords yet.</span>';
  S.firstRender = false;
}
async function loadWatchNews() {
  const syms = watch.filter(s => /^[A-Z.-]{1,10}$/.test(s)).slice(0, 15); if (!syms.length) { $('#wnews').innerHTML = '<div class="dim">Your watchlist is empty.</div>'; return; }
  try {
    const j = await getJSON(`/api/tickernews?symbols=${syms.join(',')}`);
    $('#wnews').innerHTML = syms.map(s => { const items = (j[s] || []).filter(i => i.t && Date.now() - i.t < 3 * 86400e3), q = S.quotes[s], c = q && q.prev ? (q.p - q.prev) / q.prev * 100 : null;
      return `<details class="wn"><summary><span><b>${s}</b> <span class="${c == null ? 'dim' : ud(c)}">${pct(c)}</span>${c != null && Math.abs(c) >= 3 ? ' <span class="tag new">MOVING</span>' : ''}</span><span class="dim">${items.length} stories${c != null && Math.abs(c) >= 3 && !items.length ? ' · move, no headline' : ''} ▾</span></summary>
        ${items.slice(0, 5).map(i => `<a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${esc(i.title)} <span class="dim">· ${ago(i.t)}</span></a>`).join('') || '<div class="dim" style="padding:4px 10px">No headlines in 3 days.</div>'}</details>`; }).join('');
  } catch (e) { $('#wnews').innerHTML = '<div class="dim">Unavailable.</div>'; }
}

// ---------- clock & events ----------
function tick() {
  const n = nyNow(), trading = !(n.wd === 'Sat' || n.wd === 'Sun' || HOL.has(n.date)), close = EARLY.has(n.date) ? 780 : 960;
  const open = trading && n.min >= 570 && n.min < close;
  $('#clock').textContent = `${n.hms} ET · ${n.wd}`;
  $('#mkt').className = 'pill ' + (open ? 'g' : 'a');
  const mc = window.MarketClock ? MarketClock.at(n.date, n.min) : null;   // which part of the day it is, in words (session.js)
  $('#mkt').innerHTML = `<span class="dot"></span>${open ? 'MARKET OPEN' : mc && mc.key !== 'regular' ? mc.label : !trading ? 'CLOSED' : n.min < 570 ? 'PRE-MARKET' : 'AFTER HOURS'}`; if (mc) $('#mkt').dataset.tip = mc.tip;
}
document.body.addEventListener('click', e => {
  const t = e.target.closest('[data-topic]'); if (t) { S.topic = t.dataset.topic && S.topic !== t.dataset.topic ? t.dataset.topic : null; render(); return; }
  if (e.target.closest('[data-srcmore]')) { S.srcOpen = !S.srcOpen; render(); return; }
  const s = e.target.closest('[data-src]'); if (s) { S.src = s.dataset.src || null; render(); return; }
  const k = e.target.closest('[data-kw]'); if (k) { S.kws = S.kws.filter(x => x !== k.dataset.kw); LS.set('pulse.kws', S.kws); render(); return; }
  const tk = e.target.closest('[data-sym]'); if (tk) { location.href = '/?sym=' + encodeURIComponent(tk.dataset.sym); return; }
  const qq = e.target.closest('[data-q]'); if (qq) { e.preventDefault(); const map = { XLK: 'tech', XLC: 'media', XLY: 'retail', XLF: 'bank', XLV: 'health', XLI: 'industrial', XLE: 'oil', XLB: 'material', XLP: 'consumer', XLU: 'utilit', XLRE: 'real estate', SMH: 'chip' };
    S.q = map[qq.dataset.q] || qq.dataset.q; $('#search').value = S.q; render(); $('#feed').scrollTop = 0; return; }
  const mv = e.target.closest('[data-mv]'); if (mv) { S.mover = mv.dataset.mv; $$('[data-mv]').forEach(b => b.classList.toggle('on', b === mv)); loadMovers(); }
});
let st; $('#search').addEventListener('input', e => { clearTimeout(st); st = setTimeout(() => { S.q = e.target.value.trim(); render(); }, 150); });
$('#kwForm').onsubmit = e => { e.preventDefault(); const v = $('#kwIn').value.trim().slice(0, 40); if (v && !S.kws.includes(v)) { S.kws.push(v); LS.set('pulse.kws', S.kws); render(); }
  $('#kwIn').value = ''; try { if (Notification.permission === 'default') Notification.requestPermission(); } catch (err) {} };
$('#refresh').onclick = () => { loadPrices(); loadFeeds(); loadWatchNews(); loadMovers(); };

S.firstRender = true; tick(); setInterval(tick, 1000);
loadPrices().then(() => { loadFeeds(); loadWatchNews(); }); loadMovers();
setInterval(loadFeeds, 45000); setInterval(loadPrices, 60000); setInterval(loadWatchNews, 300000); setInterval(loadMovers, 120000);
