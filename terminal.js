// Terminal: one dense, command-driven home screen that keeps itself up to date.
// Read-only: it shows prices, news, the morning brief, ideas, positions and automation status. Trades are planned and placed in the Workstation.
const $ = s => document.querySelector(s);
const LS = { get(k, d) { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('tws.' + k, JSON.stringify(v)); } catch (e) {} } };
const SYMRE = /^[A-Z0-9.^=-]{1,15}$/;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (n, d = 2) => n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = n => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
const ud = n => n > 0 ? 'up' : n < 0 ? 'dn' : 'd';
const big = n => n == null ? '—' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(0) + 'K' : String(n);
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
function ny(d = new Date()) { const p = {}; for (const x of nyFmt.formatToParts(d)) p[x.type] = x.value; const h = +p.hour % 24; return { date: `${p.year}-${p.month}-${p.day}`, min: h * 60 + +p.minute, wd: p.weekday, hms: `${String(h).padStart(2, '0')}:${p.minute}:${p.second}`, hm: `${String(h).padStart(2, '0')}:${p.minute}` }; }
const hm2min = s => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : (m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd') + ' ago'; };
const get = async (u, own) => { const r = await fetch(u, own ? { headers: { 'X-TWS': '1' } } : undefined); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const post = async (u, body) => { const r = await fetch(u, { method: 'POST', headers: { 'X-TWS': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
const say = (t, c = 'w') => { $('#msg').className = c; $('#msg').textContent = t; clearTimeout(say.t); say.t = setTimeout(() => $('#msg').textContent = '', 6000); };

const MARKETS = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq 100'], ['DIA', 'Dow'], ['IWM', 'Small caps'], ['^VIX', 'Fear gauge'], ['^TNX', '10-yr rate'], ['GC=F', 'Gold'], ['CL=F', 'Oil'], ['BTC-USD', 'Bitcoin']];
const T = { sym: (new URLSearchParams(location.search).get('sym') || LS.get('sym', 'SPY')).toUpperCase(), q: {}, agents: null, news: [], newsMode: 'top', broker: null, pos: [], busy: false, name: '', hist: null, rel: [], hover: null };
const watch = () => LS.get('watch', ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AMD', 'GOOGL']).filter(s => SYMRE.test(s));
const ideas = () => { const dis = new Set(LS.get('ideas.dismissed', [])); return (T.agents?.result?.ideas || []).filter(i => !dis.has(i.id)); };

const GENERIC = new Set(['THE', 'SPDR', 'ISHARES', 'INVESCO', 'VANGUARD', 'PROSHARES', 'DIREXION', 'ADVANCED', 'AMERICAN', 'GENERAL', 'UNITED', 'INTERNATIONAL', 'FIRST', 'NATIONAL', 'GLOBAL']);
function namer(sym, name) {                                                     // does a headline name this stock? (ticker in capitals, or the company's first name)
  const t = sym.replace(/[^A-Z]/g, ''), res = []; if (t.length >= 3) res.push(new RegExp('(^|[^A-Za-z])' + t + '(?![A-Za-z])')); else if (t) res.push(new RegExp('\\$' + t + '(?![A-Za-z])'));
  const w = (name || '').split(/[\s,.]+/)[0] || ''; if (w.length >= 4 && !GENERIC.has(w.toUpperCase())) res.push(new RegExp('\\b' + w.replace(/[^A-Za-z0-9]/g, '') + '\\b', 'i'));
  return s => res.some(r => r.test(s));
}

// ---------- markets + my stocks ----------
async function quotes() {
  const syms = [...new Set([...MARKETS.map(m => m[0]), ...watch(), T.sym, ...T.pos.map(p => p.symbol)])];
  try {
    for (let i = 0; i < syms.length; i += 20) { const j = await get(`/api/spark?symbols=${syms.slice(i, i + 20).map(encodeURIComponent).join(',')}&range=1d&interval=5m`);
      for (const [k, d] of Object.entries(j || {})) { const cl = (d.close || []).filter(x => x != null); if (cl.length) T.q[k] = { price: cl.at(-1), prev: d.chartPreviousClose ?? d.previousClose }; } }
    $('#mkAge').textContent = 'updated ' + ny().hms; renderQuotes();
  } catch (e) { $('#mkAge').textContent = 'data server not reachable'; }
}
function row(s, label) { const q = T.q[s] || {}, ch = q.price != null && q.prev ? (q.price - q.prev) / q.prev * 100 : null;
  return `<tr class="c ${s === T.sym ? 'sel' : ''}" data-sym="${esc(s)}"><td class="w">${esc(s.replace('^', ''))}</td><td class="d">${esc(label || '')}</td><td class="r w">${s === '^TNX' ? nf(q.price, 3) : nf(q.price)}</td><td class="r ${ud(ch)}">${pct(ch)}</td></tr>`; }
function renderQuotes() {
  $('#mk').innerHTML = MARKETS.map(([s, n]) => row(s, n)).join(''); $('#wl').innerHTML = watch().map(s => row(s)).join('');
  const q = T.q[T.sym]; if (q) { const ch = (q.price - q.prev) / q.prev * 100; $('#sPx').textContent = nf(q.price); $('#sPx').className = 'px ' + ud(ch); $('#sChg').innerHTML = `<span class="${ud(ch)}">${q.price - q.prev >= 0 ? '+' : ''}${nf(q.price - q.prev)} (${pct(ch)})</span>`; }
  renderAccount();
}

// ---------- security panel ----------
let chart, series, secSeq = 0;
const sma = (c, n) => c.length < n ? null : c.slice(-n).reduce((a, b) => a + b, 0) / n;
function rsi(c, n = 14) { if (c.length <= n) return null; let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d >= 0 ? g += d : l -= d; } g /= n; l /= n; for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; } return l === 0 ? 100 : 100 - 100 / (1 + g / l); }
async function security(sym, quiet) {
  sym = sym.toUpperCase(); if (!SYMRE.test(sym)) return say('Not a ticker: ' + sym, 'dn');
  const my = ++secSeq; T.sym = sym; LS.set('sym', sym); history.replaceState(null, '', '?sym=' + encodeURIComponent(sym));
  $('#sSym').textContent = sym; $('#secT').textContent = sym + ' · SECURITY'; $('#kWs').href = '/?sym=' + encodeURIComponent(sym); $('#kQ').href = '/quant?sym=' + encodeURIComponent(sym);
  if (!quiet) { $('#sRead').innerHTML = '<span class="d">loading…</span>'; $('#sKv').innerHTML = ''; }
  try {
    const [intra, day] = await Promise.all([get(`/api/chart?symbol=${encodeURIComponent(sym)}&interval=5m&range=1d`), get(`/api/chart?symbol=${encodeURIComponent(sym)}&interval=1d&range=1y`)]); if (my !== secSeq) return;
    const ri = intra.chart?.result?.[0], rd = day.chart?.result?.[0]; if (!ri || !rd) throw new Error('No data for ' + sym);
    const m = ri.meta, off = m.gmtoffset || 0, qi = ri.indicators.quote[0], pts = (ri.timestamp || []).map((t, i) => ({ time: t + off, value: qi.close[i] })).filter(p => p.value != null);
    const qd = rd.indicators.quote[0], d = (rd.timestamp || []).map((t, i) => ({ h: qd.high[i], l: qd.low[i], c: qd.close[i], v: qd.volume[i] || 0 })).filter(b => b.c != null), c = d.map(b => b.c), L = c.length - 1;
    const price = m.regularMarketPrice ?? c[L], prev = m.chartPreviousClose ?? m.previousClose ?? c[L - 1], chg = (price - prev) / prev * 100; T.q[sym] = { price, prev }; T.name = m.shortName || m.longName || sym;
    $('#sName').textContent = `${T.name} · ${m.exchangeName || ''}`; $('#secAge').textContent = 'updated ' + ny().hms;
    if (!chart) { chart = LightweightCharts.createChart($('#chart'), { layout: { background: { color: '#000' }, textColor: '#8a6a2c', fontFamily: 'JetBrains Mono, monospace', fontSize: 10 }, grid: { vertLines: { color: '#15110a' }, horzLines: { color: '#15110a' } },
      rightPriceScale: { borderColor: '#2a2110' }, timeScale: { borderColor: '#2a2110', timeVisible: true, secondsVisible: false }, handleScroll: false, handleScale: false, crosshair: { mode: 0 } });
      new ResizeObserver(() => chart.applyOptions({ width: $('#chart').clientWidth, height: $('#chart').clientHeight })).observe($('#chart')); }
    if (series) chart.removeSeries(series); const col = chg >= 0 ? '#32d74b' : '#ff453a';
    series = chart.addAreaSeries({ lineColor: col, topColor: col + '55', bottomColor: col + '05', lineWidth: 2, priceLineVisible: false }); series.setData(pts);
    series.createPriceLine({ price: prev, color: '#8a6a2c', lineStyle: 2, lineWidth: 1, axisLabelVisible: false, title: 'prev close' }); chart.timeScale().fitContent();
    const s20 = sma(c, 20), s50 = sma(c, 50), s200 = sma(c, 200), r = rsi(c), av = d.slice(-21, -1).reduce((a, b) => a + b.v, 0) / 20, hi = Math.max(...d.map(b => b.h)), lo = Math.min(...d.map(b => b.l)), mo = c[L] / c[Math.max(0, L - 20)] - 1;
    const vs = v => v == null ? '—' : `<span class="${price >= v ? 'up' : 'dn'}">${price >= v ? 'above' : 'below'}</span>`, kv = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    $('#sKv').innerHTML = kv('Yesterday', nf(prev)) + kv('Today range', `${nf(m.regularMarketDayLow)}–${nf(m.regularMarketDayHigh)}`) + kv('1-year range', `${nf(lo)}–${nf(hi)}`) + kv('Shares traded', `${big(m.regularMarketVolume)} (${av ? (m.regularMarketVolume / av).toFixed(1) : '—'}× usual)`) +
      kv('1-month', `<span class="${ud(mo)}">${pct(mo * 100)}</span>`) + kv('Speed 0–100', r == null ? '—' : r.toFixed(0)) + kv('vs 1-mo avg', vs(s20)) + kv('vs 10-mo avg', vs(s200));
    const up = s50 && price > s50 && (s200 == null || s50 > s200), down = s50 && price < s50 && s200 != null && s50 < s200, idea = ideas().find(i => i.sym === sym), men = T.agents?.result?.brief?.mentions.find(x => x.sym === sym);
    $('#sRead').innerHTML = `<b>READ</b> The longer chart is <span class="${up ? 'up' : down ? 'dn' : 'y'}">${up ? 'rising' : down ? 'falling' : 'sideways'}</span>${r > 70 ? ' and it ran up fast, so it may pause' : r < 30 ? ' and it dropped fast, so it may bounce' : ''}. Today it is <span class="${ud(chg)}">${chg >= 0 ? 'up' : 'down'} ${Math.abs(chg).toFixed(2)}%</span>, ${price >= hi * 0.995 ? 'at its 1-year high' : Math.round((hi - price) / hi * 100) + '% below its 1-year high'}.` +
      (men ? `<br><b>NEWS</b> Named in ${men.count} headline${men.count === 1 ? '' : 's'} today: ${esc(men.read)}.` : '') +
      (idea ? `<br><b>IDEA</b> ${esc(idea.setupName)}, score ${idea.score}: buy above <span class="w">${nf(idea.trigger)}</span>, stop <span class="dn">${nf(idea.stop)}</span>, goal <span class="up">${nf(idea.target)}</span>. Type <span class="y">TRADE</span> to plan it.` : '');
    renderQuotes(); renderNews(); if (T.hist?.[sym] && Date.now() - T.histAt < 1800000) calcRel(); else related();
  } catch (e) { if (my === secSeq) $('#sRead').innerHTML = `<span class="dn">${esc(/Failed to fetch/.test(e.message) ? 'The data server is not running. Open the Trader Workstation app.' : e.message)}</span>`; }
}

// ---------- ideas + morning brief ----------
async function agents() { try { T.agents = await get('/api/agents/ideas', true); renderAgents(); } catch (e) { $('#idNote').textContent = 'Research not reachable: ' + e.message; } }
function renderAgents() {
  const r = T.agents?.result, list = ideas(), B = r?.brief;
  $('#idAge').textContent = r ? `${r.source || 'this Mac'} · ${ago(r.at)}` : ''; $('#brAge').textContent = B ? `${B.total} headlines · last ${B.hours} h` : '';
  $('#ideas').innerHTML = list.map((i, k) => `<tr class="c" data-idea="${esc(i.id)}" data-sym="${esc(i.sym)}"><td class="y">${k + 1}</td><td><span class="sc ${i.score >= 70 ? 'hi' : ''}" title="${esc((i.memory?.notes || []).join(' · '))}">${i.score}</span>${i.memory?.delta ? `<br><span class="${ud(i.memory.delta)}" title="Changed by the track record">${i.memory.delta > 0 ? '+' : ''}${i.memory.delta}</span>` : ''}</td><td class="w">${esc(i.sym)}</td>
    <td>${esc(i.setupName)}<br><span class="d">buy &gt;</span> <span class="w">${nf(i.trigger)}</span> <span class="d">stop</span> <span class="dn">${nf(i.stop)}</span> <span class="d">goal</span> <span class="up">${nf(i.target)}</span><br><span class="d">${esc(i.reasons[0] || '')}${i.cautions[0] ? ' · ⚠ ' + esc(i.cautions[0]) : ''}</span></td></tr>`).join('');
  $('#idNote').innerHTML = T.busy ? 'Researching…' : !r ? 'No research yet. Type <span class="y">RUN</span>.' : !list.length ? 'No idea passed your targets this run. That is normal on most days.' : 'Click a row to look at it · type its number (1–9) to open it in the trade plan. Ideas are leads, not predictions.';
  const M = r?.memory, sg = v => v == null ? '—' : `<span class="${ud(v)}">${v > 0 ? '+' : ''}${v.toFixed(2)}</span>`, mrow = g => `<tr><td class="${g.n && g.n < 20 ? 'd' : 'w'}">${esc(g.name)}</td><td class="r">${g.n}</td><td class="r">${g.n ? Math.round(g.wins / g.n * 100) + '%' : '—'}</td><td class="r">${g.n ? sg(g.avg) : '—'}</td><td class="r">${sg(g.swing)}</td></tr>`;
  $('#mem').innerHTML = M ? `<tr><th>Setup</th><th>Bought</th><th>Made money</th><th>Same day</th><th>Held 10 d</th></tr>` + M.setups.map(mrow).join('') + mrow(M.all) : '';
  $('#memNote').innerHTML = M ? `${M.replayed} past ideas replayed · ${M.liveDone} of ${M.live} real ideas checked · results in multiples of the risk · the agents raise or lower each new score from this record` : 'No memory yet. Type <span class="y">RUN</span>.';
  $('#brLine').innerHTML = B ? esc(B.market?.line || '') + (B.topics.length ? `<br><span class="d">Talk of the day:</span> ${B.topics.map(([n, c]) => `${esc(n)} <span class="d">${c}</span>`).join(' · ')}` : '') : '<span class="d">No brief yet. It runs each trading morning, or type RUN.</span>';
  $('#brief').innerHTML = B ? B.mentions.map(m => `<tr class="c" data-sym="${esc(m.sym)}"><td class="w">${esc(m.sym)}</td><td class="d">${m.count}×</td><td class="${m.news === 'good' ? 'up' : m.news === 'bad' ? 'dn' : 'd'}">${m.news}</td>
    <td>${m.chart ? `<span class="${m.chart.trend === 'up' ? 'up' : m.chart.trend === 'down' ? 'dn' : 'd'}">${m.chart.trend === 'up' ? '▲' : m.chart.trend === 'down' ? '▼' : '•'}</span>` : ''}</td><td class="${m.agree === 'agree' ? 'w' : m.agree === 'conflict' ? 'y' : 'd'}">${esc(m.read)}${m.idea ? ' <span class="up">[idea]</span>' : ''}</td></tr>`).join('') : '';
  renderAccount(); renderStatus();
}
async function runResearch(quiet) {
  if (T.busy) return; T.busy = true; renderAgents(); if (!quiet) say('Research agents running…', 'y');
  try { const r = await post('/api/agents/run', { watch: watch() }); T.agents = { ...T.agents, result: r.result }; say(`Research done: ${ideas().length} idea${ideas().length === 1 ? '' : 's'}`, 'up'); } catch (e) { say('Research failed: ' + e.message, 'dn'); }
  T.busy = false; renderAgents(); security(T.sym, true);
}
async function morning() {                                                      // once each weekday morning, whichever page is open first
  const mt = hm2min(T.agents?.targets?.morning_time), n = ny(), r = T.agents?.result; if (mt == null || T.busy || ['Sat', 'Sun'].includes(n.wd) || n.min < mt || LS.get('brief.day', '') === n.date) return;
  if (r) { const rn = ny(new Date(r.at)); if (rn.date === n.date && rn.min >= mt) return LS.set('brief.day', n.date); }
  LS.set('brief.day', n.date); await runResearch(true); const B = T.agents?.result?.brief;
  if (B) try { new Notification('☀ Morning brief ready', { body: `${B.market?.line || ''} ${ideas().length} ideas in the inbox.` }); } catch (e) {}
}

// ---------- news wire ----------
async function news() { try { const j = await get('/api/feeds'); T.news = j.items || []; $('#nwAge').textContent = `${T.news.length} headlines · ${j.sources.filter(s => s.ok).length} sources`; renderNews(); } catch (e) { $('#nwAge').textContent = 'news not reachable'; } }
function renderNews() {
  const hit = namer(T.sym, T.name), list = T.newsMode === 'sym' ? T.news.filter(i => hit(i.title)) : T.news;
  $('#nwT').textContent = T.newsMode === 'sym' ? `NEWS · ${T.sym}` : 'NEWS WIRE · ALL';
  $('#news').innerHTML = list.slice(0, 60).map(i => `<tr${hit(i.title) ? ` data-rel="${esc(i.title.slice(0, 40))}"` : ''}><td>${i.t ? ny(new Date(i.t)).hm : ''}</td><td><a href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.title)}</a> <span class="src">${esc(i.srcName || '')}</span></td></tr>`).join('') || `<tr><td class="d">No recent headlines name ${esc(T.sym)}. Type TOP for all news.</td></tr>`;
}

// ---------- strings: what is related to what ----------
function corr(a, b) { const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; } return ab / Math.sqrt(aa * bb); }
async function related() {                                                      // 3 months of daily prices for everything on the left, to see what moves with what
  const syms = [...new Set([...MARKETS.map(m => m[0]), ...watch(), T.sym])], D = {};
  try { for (let i = 0; i < syms.length; i += 20) { const j = await get(`/api/spark?symbols=${syms.slice(i, i + 20).map(encodeURIComponent).join(',')}&range=3mo&interval=1d`);
      for (const [k, d] of Object.entries(j || {})) { const m = new Map(); (d.timestamp || []).forEach((t, x) => { if (d.close?.[x] != null) m.set(Math.floor(t / 86400), d.close[x]); }); D[k] = m; } }
    T.hist = D; T.histAt = Date.now(); calcRel(); } catch (e) {}
}
const MK = new Set(MARKETS.map(m => m[0]));
const rankOf = a => { const ix = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); for (let i = 0; i < ix.length;) { let j = i; while (j + 1 < ix.length && ix[j + 1][0] === ix[i][0]) j++; for (let k = i; k <= j; k++) r[ix[k][1]] = (i + j) / 2 + 1; i = j + 1; } return r; };
function calcRel() {
  // How "related" is decided (checked against real data): take day-to-day % moves over 3 months and measure the match two ways, straight-line (Pearson) and by rank (Spearman).
  // The lower of the two is used, so one wild day cannot fake a link. A link must clear a bar set by how many days there are and how many pairs are tested (about 0.37 for 62 days).
  // "own" is the match left after the overall market (SPY) is removed: most stocks move together simply because the market moves.
  const a = T.hist?.[T.sym], spy = T.hist?.SPY, out = []; T.rel = [];
  if (a) for (const [k, b] of Object.entries(T.hist)) { if (k === T.sym) continue;
    const useS = spy && k !== 'SPY' && T.sym !== 'SPY', days = [...a.keys()].filter(d => b.has(d) && (!useS || spy.has(d))).sort((x, y) => x - y); if (days.length < 30) continue;
    const ra = [], rb = [], rs = []; for (let i = 1; i < days.length; i++) { const d0 = days[i - 1], d1 = days[i]; ra.push(a.get(d1) / a.get(d0) - 1); rb.push(b.get(d1) / b.get(d0) - 1); if (useS) rs.push(spy.get(d1) / spy.get(d0) - 1); }
    const p = corr(ra, rb), sp = corr(rankOf(ra), rankOf(rb)), n = ra.length; if (!isFinite(p) || !isFinite(sp)) continue;
    const r = p * sp <= 0 ? 0 : Math.sign(p) * Math.min(Math.abs(p), Math.abs(sp)), bar = Math.tanh(3 / Math.sqrt(n - 3));
    let own = null; if (useS) { const ax = corr(ra, rs), bx = corr(rb, rs); own = (p - ax * bx) / Math.sqrt((1 - ax * ax) * (1 - bx * bx)); }
    out.push({ sym: k, r, p, sp, n, bar, own, mkt: MK.has(k), real: MK.has(k) || own == null || (own * r > 0 && Math.abs(own) >= bar) }); }
  out.sort((x, y) => y.r - x.r);
  const pos = out.filter(x => x.r >= Math.max(0.4, x.bar)), neg = out.filter(x => x.r <= -Math.max(0.4, x.bar));
  T.rel = [...pos.filter(x => x.mkt).slice(0, 1), ...pos.filter(x => !x.mkt).slice(0, 3), ...neg.slice(-1)];
  const lab = s => `<span class="tagp${s.real ? '' : ' mk'}" data-sym="${esc(s.sym)}" title="${s.n} trading days. Straight-line match ${s.p.toFixed(2)}, rank match ${s.sp.toFixed(2)} (the lower one is shown).${s.own != null ? ` With the overall market taken out: ${s.own.toFixed(2)}.` : ''} Click to look at it.">${esc(s.sym.replace('^', ''))} ${Math.abs(s.r).toFixed(2)}</span>`, wi = T.rel.filter(x => x.r > 0), ag = T.rel.filter(x => x.r < 0);
  $('#sRel').innerHTML = `<b>LINKED</b> ` + (T.rel.length ? `${wi.length ? 'Moves together with ' + wi.map(lab).join(' ') : ''}${ag.length ? `${wi.length ? ' · ' : ''}moves opposite to ` + ag.map(lab).join(' ') : ''} <span class="d">(3 months of daily moves · 1.00 = always together · faded tag = mostly because the whole market moves · a link, not a cause or a forecast)</span>`
    : a ? '<span class="d">Nothing on your lists has moved reliably with it over the last 3 months.</span>' : '');
}
function links() {                                                              // every string on screen: [pin A, pin B, colour]
  if (!LS.get('strings', true)) return [];
  const hub = document.querySelector('.sec-h'), out = [], S = T.sym, row = (root, s) => document.querySelector(`${root} tr[data-sym="${CSS.escape(s)}"]`);
  const add = (id, b, kind, tag) => { if (b) out.push({ id, a: hub, b, kind, tag, hub: true }); };
  add('row', row('#mk', S) || row('#wl', S), 'same'); add('idea', row('#ideas', S), 'same'); add('brief', row('#brief', S), 'same'); add('pos', row('#pos', S), 'same');
  const nb = $('#news').closest('.body').getBoundingClientRect(); let k = 0;
  for (const el of document.querySelectorAll('#news tr[data-rel]')) { const r = el.getBoundingClientRect(); if (r.top < nb.top || r.top + 9 > nb.bottom) continue; add('news|' + el.dataset.rel, el, 'same'); if (++k >= 4) break; }
  for (const r of T.rel) { const b = row('#mk', r.sym) || row('#wl', r.sym), a = document.querySelector(`#sRel [data-sym="${CSS.escape(r.sym)}"]`); if (a && b) out.push({ id: 'rel|' + r.sym, a, b, kind: r.r > 0 ? 'with' : 'against', aSide: 'below', w: r.real ? 0.75 + Math.abs(r.r) * 0.6 : 0.7 }); }   // from its paper tag to its row
  const h = T.hover; if (h && h.el.isConnected && h.sym !== S) { const hit = namer(h.sym, ''); let n = 0;
    for (const el of document.querySelectorAll(`tr[data-sym="${CSS.escape(h.sym)}"]`)) if (el !== h.el) out.push({ id: `hv|${h.sym}|${n++}`, a: h.el, b: el, kind: 'hover' });
    for (const el of document.querySelectorAll('#news tr')) { if (n >= 6) break; const r = el.getBoundingClientRect(); if (r.top >= nb.top && r.top + 9 <= nb.bottom && hit(el.textContent)) out.push({ id: `hv|${h.sym}|${n++}`, a: h.el, b: el, kind: 'hover' }); } }
  return out;
}
function stringsBtn() { const on = LS.get('strings', true); $('#kStr').textContent = on ? 'STRINGS ON' : 'STRINGS OFF'; $('#kStr').style.opacity = on ? 1 : 0.55; }
document.addEventListener('mouseover', e => { const r = e.target.closest?.('tr[data-sym]'); T.hover = r ? { sym: r.dataset.sym, el: r } : null; });
window.Strings?.source(links); stringsBtn();

// ---------- positions + automation ----------
async function broker() {
  try { T.broker = await get('/api/broker/status', true); T.pos = T.broker.connected ? await get('/api/broker/positions', true) : []; } catch (e) { T.broker = { connected: false, error: e.message }; T.pos = []; }
  renderAccount(); renderStatus();
}
function renderAccount() {
  const b = T.broker, kv = (k, v) => `<tr><td class="d">${k}</td><td class="r">${v}</td></tr>`;
  if (b?.connected) { const a = b.account, day = a.equity - a.last_equity;
    $('#acAge').textContent = `Alpaca ${b.mode}`; $('#acct').innerHTML = kv('Account value', `<span class="w">$${nf(a.equity)}</span>`) + kv('Today', `<span class="${ud(day)}">${day >= 0 ? '+' : '−'}$${nf(Math.abs(day))}</span>`) + kv('Buying power', `$${nf(a.buying_power)}`);
    $('#pos').innerHTML = T.pos.length ? T.pos.map(p => `<tr class="c" data-sym="${esc(p.symbol)}"><td class="w">${esc(p.symbol)}</td><td class="r">${p.qty}</td><td class="r d">@${nf(p.avg)}</td><td class="r w">${nf(p.price)}</td><td class="r ${ud(p.pl)}">${p.pl >= 0 ? '+' : '−'}$${nf(Math.abs(p.pl))}</td></tr>`).join('') : '<tr><td class="d">None.</td></tr>';
  } else { const tr = LS.get('trades', []), open = tr.filter(t => t.status === 'open'), cash = LS.get('cash', LS.get('cfg', {}).budget ?? 5000), mv = open.reduce((s, t) => s + t.qty * (T.q[t.sym]?.price ?? t.entry), 0);
    $('#acAge').textContent = 'practice account (no broker connected)'; $('#acct').innerHTML = kv('Practice value', `<span class="w">$${nf(cash + mv)}</span>`) + kv('Cash', `$${nf(cash)}`);
    $('#pos').innerHTML = open.length ? open.map(t => { const p = T.q[t.sym]?.price ?? t.entry, pl = (p - t.entry) * t.qty; return `<tr class="c" data-sym="${esc(t.sym)}"><td class="w">${esc(t.sym)}</td><td class="r">${t.qty}</td><td class="r d">@${nf(t.entry)}</td><td class="r w">${nf(p)}</td><td class="r ${ud(pl)}">${pl >= 0 ? '+' : '−'}$${nf(Math.abs(pl))}</td></tr>`; }).join('') : '<tr><td class="d">None.</td></tr>'; }
  const Tg = T.agents?.targets, st = LS.get('auto.status', null), live = st && st.on && Date.now() - st.t < 60000, log = LS.get('auto.log', []).filter(x => x.date === ny().date), r = T.agents?.result;
  $('#auto').innerHTML = `<tr><td class="${Tg?.morning_time ? 'up' : 'd'}">●</td><td>Morning brief</td><td>${Tg?.morning_time ? `every weekday at ${esc(Tg.morning_time)} ET${LS.get('brief.day', '') === ny().date ? ' · <span class="w">done today</span>' : ''}` : 'off'}</td></tr>
    <tr><td class="${r ? 'up' : 'd'}">●</td><td>Research</td><td>${r ? `last run ${ago(r.at)} · ${ideas().length} ideas` : 'not run yet'}${Tg?.auto_minutes ? ` · repeats every ${Tg.auto_minutes} min` : ''}</td></tr>
    <tr><td class="${r?.memory ? 'up' : 'd'}">●</td><td>Memory</td><td>${r?.memory ? `${r.memory.replayed} replayed + ${r.memory.live} real ideas remembered · checked on every run` : 'starts on the next research run'}</td></tr>
    <tr><td class="up">●</td><td>Prices &amp; news</td><td>refresh by themselves (15 s / 2 min)</td></tr>
    <tr><td class="${live ? 'up' : 'd'}">●</td><td>Autopilot</td><td>${live ? `<span class="up">ON</span> · ${esc(st.state || '')}` : 'off · turn it on in the Workstation (practice account only; it runs while the Workstation is open)'}${log.length ? `<br><span class="d">today:</span> ${log.map(x => `${esc(x.sym)} ×${x.qty}`).join(', ')}` : ''}</td></tr>`;
}
function renderStatus() {
  const n = ny(), wk = !['Sat', 'Sun'].includes(n.wd), open = T.broker?.clock ? T.broker.clock.is_open : wk && n.min >= 570 && n.min < 960, B = T.agents?.result?.brief, st = LS.get('auto.status', null), live = st && st.on && Date.now() - st.t < 60000;
  $('#stMkt').innerHTML = `MARKET <b class="${open ? 'up' : ''}">${open ? 'OPEN' : wk && n.min < 570 ? 'PRE-MARKET' : 'CLOSED'}</b>`;
  $('#stBrief').innerHTML = B ? `NEWS <b>${esc(B.mood.word)}</b>` : ''; $('#stAuto').innerHTML = `AUTOPILOT <b class="${live ? 'up' : ''}">${live ? 'ON' : 'off'}</b>`;
  $('#stBroker').innerHTML = `BROKER <b>${T.broker?.connected ? 'Alpaca ' + esc(T.broker.mode) : 'not connected'}</b>`;
}

// ---------- command line ----------
function run(text) {
  const parts = text.trim().toUpperCase().split(/\s+/).filter(Boolean); if (!parts.length) return;
  const VERB = { T: 'TRADE', TRADE: 'TRADE', WS: 'TRADE', Q: 'QUANT', QUANT: 'QUANT', N: 'NEWS', NEWS: 'NEWS', TOP: 'TOP', RUN: 'RUN', HELP: 'HELP', '?': 'HELP', HOME: 'HOME', ADD: 'ADD', DEL: 'DEL', IDEAS: 'IDEAS', STRINGS: 'STRINGS', STRING: 'STRINGS' };
  let sym = null, verb = null;
  if (/^[1-9]$/.test(parts[0])) { const i = ideas()[+parts[0] - 1]; if (!i) return say('No idea number ' + parts[0], 'dn'); return location.href = `/?sym=${encodeURIComponent(i.sym)}&idea=${encodeURIComponent(i.id)}`; }
  if (VERB[parts[0]] && parts.length === 1) verb = VERB[parts[0]]; else { sym = parts[0]; verb = VERB[parts[1]] || null; if (parts[1] && !verb) return say('Unknown command: ' + parts[1] + ' · type HELP', 'dn'); }
  if (sym && !SYMRE.test(sym)) return say('Not a ticker: ' + sym, 'dn');
  const s = sym || T.sym;
  switch (verb) {
    case 'TRADE': return location.href = '/?sym=' + encodeURIComponent(s);
    case 'QUANT': return location.href = '/quant?sym=' + encodeURIComponent(s);
    case 'NEWS': T.newsMode = 'sym'; if (sym) security(sym); else renderNews(); return;
    case 'TOP': T.newsMode = 'top'; return renderNews();
    case 'RUN': return runResearch();
    case 'HELP': return $('#help').classList.toggle('on');
    case 'HOME': T.newsMode = 'top'; renderNews(); return security('SPY');
    case 'STRINGS': { const on = !LS.get('strings', true); LS.set('strings', on); stringsBtn(); return say(on ? 'Strings on: red = same stock, tan = moves together, blue = moves opposite' : 'Strings off'); }
    case 'IDEAS': return say(`${ideas().length} ideas · type a number to open one`);
    case 'ADD': { const w = watch(); if (!w.includes(s)) { LS.set('watch', [...w, s]); say(s + ' added to My Stocks', 'up'); quotes(); related(); } return; }
    case 'DEL': LS.set('watch', watch().filter(x => x !== s)); say(s + ' removed from My Stocks'); return renderQuotes();
    default: security(sym);
  }
}
$('#cmd').addEventListener('keydown', e => { if (e.key === 'Enter') { run($('#cmd').value); $('#cmd').value = ''; } if (e.key === 'Escape') { $('#cmd').value = ''; $('#help').classList.remove('on'); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#help').classList.remove('on'); if (e.target === $('#cmd') || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key.length === 1) $('#cmd').focus(); });
document.addEventListener('click', e => {
  const k = e.target.closest('[data-cmd]'); if (k) return run(k.dataset.cmd);
  if (e.target.closest('a')) return; if (!e.target.closest('#help')) $('#help').classList.remove('on');
  const r = e.target.closest('[data-sym]'); if (r) security(r.dataset.sym);
});
window.addEventListener('storage', () => { renderQuotes(); renderAgents(); });

// ---------- go ----------
setInterval(() => { $('#clock').textContent = ny().hms + ' ET'; }, 1000);
security(T.sym); quotes(); news(); broker(); agents().then(morning);
setInterval(quotes, 15000); setInterval(() => security(T.sym, true), 60000); setInterval(news, 120000); setInterval(related, 1800000); setInterval(broker, 20000);
setInterval(async () => { await agents(); await morning(); const m = T.agents?.targets?.auto_minutes, r = T.agents?.result; if (m > 0 && !T.busy && (!r || Date.now() - r.at > m * 60000)) runResearch(true); }, 60000);
