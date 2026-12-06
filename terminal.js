// Home screen: the research agents at work, drawn as a live graph.
// Orange hubs are the agents in the order they run; the dots around the hubs are real things (your stocks, today's headlines, every remembered idea).
// A pulse on a line is a real event: prices were checked, news was read, or an agent finished a step. Read-only: trades are planned in the Workstation.
const $ = s => document.querySelector(s);
const LS = { get(k, d) { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('tws.' + k, JSON.stringify(v)); } catch (e) {} } };
const SYMRE = /^[A-Z0-9.^=-]{1,15}$/;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (n, d = 2) => n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = n => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
const ud = n => n > 0 ? 'up' : n < 0 ? 'dn' : 'd', sg = v => v == null ? '—' : `<span class="${ud(v)}">${v > 0 ? '+' : ''}${v.toFixed(2)}</span>`;
const big = n => n == null ? '—' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(0) + 'K' : String(n);
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
function ny(d = new Date()) { const p = {}; for (const x of nyFmt.formatToParts(d)) p[x.type] = x.value; const h = +p.hour % 24; return { date: `${p.year}-${p.month}-${p.day}`, min: h * 60 + +p.minute, wd: p.weekday, hms: `${String(h).padStart(2, '0')}:${p.minute}:${p.second}`, hm: `${String(h).padStart(2, '0')}:${p.minute}` }; }
const nyOff = t => { const d = new Date(t * 1000), p = {}; for (const x of nyFmt.formatToParts(d)) p[x.type] = x.value; return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - d.getTime()) / 1000); };   // seconds New York is from UTC at that moment, so every chart reads in New York time
const hm2min = s => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : (m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd') + ' ago'; };
const sleep = ms => new Promise(r => setTimeout(r, ms)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const get = async (u, own) => { const r = await fetch(u, own ? { headers: { 'X-TWS': '1' } } : undefined); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const post = async (u, body) => { const r = await fetch(u, { method: 'POST', headers: { 'X-TWS': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; };
const say = (t, c = 'y') => { $('#msg').className = c; $('#msg').textContent = t; clearTimeout(say.t); say.t = setTimeout(() => $('#msg').textContent = '', 6000); };

const themeTok = (name, fallback) => (window.NAV && NAV.tok ? NAV.tok(name, fallback) : fallback);   // theme colours (tron.css tokens), else this page's own
const C = { or: '#ff7a3d', bl: themeTok('ch-blue', '#5aa7ff'), pk: themeTok('loss', '#ff5c8a'), gr: themeTok('gain', '#4be3a0'), yl: '#ffd23f', vi: '#b08cff', cy: themeTok('ch-line', '#52d6e8'), dim: '#55627a', mid: '#93a1b6' };
const MARKETS = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq 100'], ['DIA', 'Dow'], ['IWM', 'Small caps']];
const T = { sym: (new URLSearchParams(location.search).get('sym') || LS.get('sym', 'SPY')).toUpperCase(), q: {}, agents: null, news: [], newsMode: 'top', broker: null, pos: [], busy: false, name: '', lastAt: 0, seen: null, watch: {}, auto: null, autoSeen: null, live: null, liveSeq: null, deskRows: 0 };
const watch = () => LS.get('watch', ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AMD', 'GOOGL']).filter(s => SYMRE.test(s));
const ideas = () => { const dis = new Set(LS.get('ideas.dismissed', [])); return (T.agents?.result?.ideas || []).filter(i => !dis.has(i.id)); };
const universe = () => [...new Set([...(T.agents?.targets?.symbols || []), ...watch(), ...(T.agents?.result?.brief?.added || [])])].slice(0, 44);

// ---------- live log ----------
const LOG = [];
function log(tag, html, cls = '', t = Date.now()) { LOG.unshift({ t, tag, html, cls }); if (LOG.length > 160) LOG.pop();
  $('#log').innerHTML = LOG.map(l => `<div><span class="d">${ny(new Date(l.t)).hms}</span> <span class="tg ${l.cls}">${esc(l.tag)}</span> ${l.html}</div>`).join(''); }

// ---------- the graph ----------
const STEPS = ['universe', 'morning', 'quant', 'setups', 'news', 'plan', 'recall', 'rank', 'remember', 'brief'];
const DESK_IDS = ['us', 'sectors', 'rates', 'commodities', 'crypto', 'fx', 'world', 'big'];
const HUBS = [                                                                  // id, label, kind, x, y (0-1 inside the graph), colour, what it does, label above the hub?
  ['us', 'US STOCKS', 'desk', .070, .065, 'cy', 'Desk agent: the big US indexes, stock futures and the fear gauge'],
  ['sectors', 'SECTORS', 'desk', .193, .065, 'cy', 'Desk agent: the eleven slices of the US stock market, plus chip makers', 1],
  ['rates', 'RATES', 'desk', .316, .065, 'cy', 'Desk agent: what the US government pays to borrow, and how bonds trade'],
  ['commodities', 'COMMODITIES', 'desk', .439, .065, 'cy', 'Desk agent: oil, gas, metals and crops', 1],
  ['crypto', 'CRYPTO', 'desk', .562, .065, 'cy', 'Desk agent: the biggest cryptocurrencies, a market that never closes'],
  ['fx', 'CURRENCIES', 'desk', .685, .065, 'cy', 'Desk agent: the dollar against the other big currencies', 1],
  ['world', 'WORLD', 'desk', .808, .065, 'cy', 'Desk agent: stock markets in Europe, Asia and Brazil'],
  ['big', 'BIG NAMES', 'desk', .931, .065, 'cy', 'Desk agent: the largest US companies', 1],
  ['prices', 'LIVE PRICES', 'src', .50, .27, 'cy', 'Fresh prices: a desk pulls its market every 4 seconds, your stocks every 15'],
  ['targets', 'YOUR TARGETS', 'src', .04, .375, 'vi', 'The stocks, setups and limits you gave the agents', 1],
  ['universe', 'PICK STOCKS', 'agent', .09, .592, 'or', 'Pick the stocks to study'],
  ['feeds', 'NEWSROOM', 'src', .11, .926, 'bl', 'Reads every news source in turn, one about every 1.5 seconds'],
  ['morning', 'READ HEADLINES', 'agent', .23, .788, 'or', 'Read the market headlines since yesterday'],
  ['quant', 'MEASURE CHARTS', 'agent', .34, .527, 'or', 'Measure trend, speed, swings and volume'],
  ['setups', 'FIND SETUPS', 'agent', .45, .716, 'or', 'Look for the setups you asked for'],
  ['news', 'READ STOCK NEWS', 'agent', .54, .60, 'or', 'Read recent headlines for each candidate'],
  ['plan', 'PLAN TRADES', 'agent', .62, .81, 'or', 'Work out a buy level, stop and goal'],
  ['memory', 'MEMORY', 'src', .69, .404, 'pk', 'Every past idea and how it turned out', 1],
  ['recall', 'RECALL THE PAST', 'agent', .71, .665, 'or', 'Look up how ideas like these did before'],
  ['rank', 'SCORE & RANK', 'agent', .80, .752, 'or', 'Score, sort and keep the best'],
  ['remember', 'WRITE TO MEMORY', 'agent', .87, .578, 'or', "Write today's ideas into memory"],
  ['brief', 'NEWS VS CHARTS', 'agent', .95, .425, 'or', 'Compare the news with each chart', 1],
  ['ideas', 'IDEAS', 'out', .93, .926, 'gr', 'The ideas that passed, watched against live prices'],
  ['auto', 'AUTOPILOT', 'out', .70, .97, 'yl', 'Buys ideas on the practice account when you turn it on'],
  ['acct', 'ACCOUNT', 'out', .50, .97, 'gr', 'Your account and open positions'],
].map(([id, label, kind, x, y, col, what, up]) => ({ id, label, kind, x, y, col: C[col], what, up: !!up, ld: kind === 'desk' ? 33 : 21, state: 'idle', note: '', em: null, ms: null, flash: 0, every: 0, next: 0, hot: 0 }));
const HUB = Object.fromEntries(HUBS.map(h => [h.id, h]));
window.HUB_INFO = id => HUB[id];                                                // the desk helper (helper.js) reads this to explain an agent
const EDGES = [['targets', 'universe'], ['universe', 'morning'], ['feeds', 'morning'], ['morning', 'quant'], ['prices', 'quant'], ['quant', 'setups'], ['setups', 'news'], ['news', 'plan'], ['plan', 'recall'], ['memory', 'recall'],
  ['recall', 'rank'], ['rank', 'remember'], ['remember', 'memory', .25], ['remember', 'brief'], ['rank', 'ideas'], ['ideas', 'auto'], ['auto', 'acct'],
  ...DESK_IDS.map((id, i) => ['prices', id, i < 4 ? -.08 : .08])].map(([a, b, bend]) => ({ a: HUB[a], b: HUB[b], bend: bend ?? .12, hot: 0 }));
const cv = $('#g'), cx = cv.getContext('2d'), G = { W: 0, H: 0, dpr: 1, sats: [], xl: [], pulses: [], sel: null, last: 0, playing: false, signals: 0 };
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function resize() { const r = $('#gwrap').getBoundingClientRect(); G.W = r.width; G.H = r.height; G.dpr = Math.min(devicePixelRatio || 1, 2); cv.width = Math.round(G.W * G.dpr); cv.height = Math.round(G.H * G.dpr);
  const lw = $('#glist').offsetWidth ? 150 : 0; for (const h of HUBS) { h.px = lw + 34 + h.x * (G.W - lw - 78); h.py = 30 + h.y * (G.H - 66); } if (G.ready) draw(performance.now()); }
new ResizeObserver(resize).observe($('#gwrap')); resize();

function cluster(hub, items, R, o = {}) {                                       // spread items around a hub in a spiral, turning slowly
  const n = items.length, r0 = o.r0 ?? 12, dir = o.dir || 1;
  items.forEach((it, i) => G.sats.push({ ...it, h: HUB[hub], r: n === 1 ? R : r0 + (R - r0) * Math.sqrt((i + .5) / n), a: i * 2.39996 + (o.rot || 0), w: dir * (o.w ?? .000028) * (.6 + rnd() * .8), ph: rnd() * 6.28, line: it.line ?? (n < 60 || i % (o.lines || 6) === 0), hot: 0 }));
}
function rebuild() {                                                            // turn the current data into dots
  seed = 7; G.sats = []; G.xl = []; const r = T.agents?.result, M = r?.memory, B = r?.brief, syms = universe();
  cluster('universe', syms.map(s => { const q = T.q[s], ch = q && q.prev ? (q.price - q.prev) / q.prev * 100 : null; return { sym: s, kind: 'stock', c: ch == null ? C.mid : ch >= 0 ? C.gr : C.pk, s: 2.3, tip: `${s}${ch == null ? '' : ' · ' + pct(ch) + ' today'}` }; }), 40, { r0: 16 });
  const res = syms.filter(s => s.length >= 3).map(s => [s, new RegExp('(^|[^A-Za-z])' + s.replace(/[^A-Z]/g, '') + '(?![A-Za-z])')]);
  cluster('feeds', T.news.slice(0, 150).map(n => ({ kind: 'news', c: C.bl, s: 1.3, tip: n.title, link: n.link, about: (res.find(x => x[1].test(n.title)) || [])[0] })), 52, { r0: 14, dir: -1 });
  if (M) { const dots = []; for (const s of M.setups) { for (let i = 0; i < s.wins; i++) dots.push({ c: C.gr, tip: `${s.name}: made money` }); for (let i = 0; i < s.n - s.wins; i++) dots.push({ c: C.pk, tip: `${s.name}: lost money` }); for (let i = 0; i < s.seen - s.n; i++) dots.push({ c: C.dim, tip: `${s.name}: never reached its buy level` }); }
    for (let i = dots.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [dots[i], dots[j]] = [dots[j], dots[i]]; }
    if (dots.length > 900) dots.length = 900;                                    // a fair sample: the graph stays light when the memory holds thousands of ideas
    const real = [...M.recent.map(x => ({ c: C.yl, s: 2.6, sym: x.sym, kind: 'stock', line: true, tip: `Real idea ${x.sym} ${x.asOf}: ${!x.entered ? 'not bought' : `${x.day.R > 0 ? 'made' : 'lost'} ${Math.abs(x.day.R).toFixed(2)}× the risk`}` })), ...Array.from({ length: Math.max(0, M.live - M.liveDone) }, () => ({ c: C.yl, s: 2.2, line: true, tip: 'A real idea, waiting for its result' }))];
    cluster('memory', [...real, ...dots.map(d => ({ ...d, kind: 'mem', s: 1.15 }))], 58, { r0: 13, lines: 11, w: .000018 }); }
  cluster('ideas', ideas().map(i => ({ sym: i.sym, kind: 'idea', c: C.gr, s: 3.2, label: `${i.sym} ${i.score}`, tip: `${i.sym} · ${i.setupName} · buy above ${nf(i.trigger)} · stop ${nf(i.stop)} · goal ${nf(i.target)}` })), 32, { r0: 32, w: 0, rot: 2.6 });
  if (B) cluster('brief', B.mentions.slice(0, 8).map(m => ({ sym: m.sym, kind: 'stock', c: m.news === 'good' ? C.gr : m.news === 'bad' ? C.pk : C.mid, s: 2.2, label: m.sym, tip: `${m.sym}: ${m.read}` })), 28, { r0: 28, w: 0, rot: 1.2 });
  for (const dk of T.live?.desks || []) if (HUB[dk.id]) cluster(dk.id, dk.rows.map(r => ({ sym: r.sym, kind: 'mkt', line: true, ...mktDot(r) })), 19, { r0: 12, w: .00006, dir: DESK_IDS.indexOf(dk.id) % 2 ? -1 : 1 });
  cluster('acct', T.pos.map(p => ({ sym: p.symbol, kind: 'stock', c: p.pl >= 0 ? C.gr : C.pk, s: 3, label: p.symbol, tip: `${p.symbol}: ${p.qty} shares, ${p.pl >= 0 ? '+' : '−'}$${nf(Math.abs(p.pl))}` })), 26, { r0: 26, w: 0 });
  const stock = Object.fromEntries(G.sats.filter(s => s.h.id === 'universe').map(s => [s.sym, s]));
  for (const s of G.sats) if (s.kind === 'news' && s.about && stock[s.about] && G.xl.length < 28) { s.c = '#a9d1ff'; s.s = 1.9; G.xl.push([s, stock[s.about]]); }   // a headline that names one of your stocks is tied to it
  count(); draw(performance.now());
}
const count = () => $('#gcount').textContent = `nodes ${G.sats.length + HUBS.length} · links ${EDGES.length + G.xl.length + G.sats.filter(s => s.line).length} · signals ${G.signals}`;
const bez = (e, u, rev) => { const a = rev ? e.b : e.a, b = rev ? e.a : e.b, mx = (a.px + b.px) / 2, my = (a.py + b.py) / 2, dx = b.px - a.px, dy = b.py - a.py, k = e.bend * (rev ? -1 : 1), qx = mx - dy * k, qy = my + dx * k, v = 1 - u;
  return [v * v * a.px + 2 * v * u * qx + u * u * b.px, v * v * a.py + 2 * v * u * qy + u * u * b.py, qx, qy]; };
function pulse(a, b, col, n = 1, gap = 140) {                                   // send a signal along the line between two hubs
  const e = EDGES.find(e => (e.a.id === a && e.b.id === b) || (e.a.id === b && e.b.id === a)); if (!e) return; const rev = e.a.id !== a, now = performance.now(); e.hot = now + 900 + n * gap;
  for (let i = 0; i < n; i++) G.pulses.push({ e, rev, t0: now + i * gap, dur: 850, col: col || e.a.col }); G.signals += n; count(); }
function spark(hub, n, col) { const now = performance.now(), ss = G.sats.filter(s => s.h.id === hub); for (let i = 0; i < Math.min(n, ss.length); i++) { const s = ss[Math.floor(Math.random() * ss.length)]; s.hot = now + 500 + Math.random() * 900; G.pulses.push({ sat: s, out: true, t0: now + Math.random() * 500, dur: 600, col: col || s.h.col }); } G.signals += Math.min(n, ss.length); }
function flash(id) { HUB[id].flash = performance.now(); }
function beam(a, b, col) { const A = HUB[a], B = HUB[b]; if (!A || !B) return; G.pulses.push({ e: { a: A, b: B, bend: .16 }, rev: false, t0: performance.now(), dur: 1300, col }); G.signals++; }   // a signal across the open floor, where no line is drawn

function draw(now) {
  cx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0); cx.clearRect(0, 0, G.W, G.H); cx.lineCap = 'round';
  for (const e of EDGES) { const [, , qx, qy] = bez(e, 0), hot = e.hot > now; cx.beginPath(); cx.moveTo(e.a.px, e.a.py); cx.quadraticCurveTo(qx, qy, e.b.px, e.b.py);
    cx.strokeStyle = hot ? 'rgba(255,160,90,.75)' : 'rgba(120,150,205,.26)'; cx.lineWidth = hot ? 1.5 : 1; cx.setLineDash(e.a.kind === 'agent' && e.b.kind === 'agent' ? [] : [3, 4]); cx.stroke(); } cx.setLineDash([]);
  cx.beginPath(); for (const s of G.sats) { const ang = s.a + now * s.w; s.x = s.h.px + Math.cos(ang) * s.r; s.y = s.h.py + Math.sin(ang) * s.r * .9; if (s.line) { cx.moveTo(s.h.px, s.h.py); cx.lineTo(s.x, s.y); } }
  cx.strokeStyle = 'rgba(140,165,215,.11)'; cx.lineWidth = .7; cx.stroke();
  cx.beginPath(); for (const [a, b] of G.xl) { cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); } cx.strokeStyle = 'rgba(90,167,255,.22)'; cx.stroke();
  for (const s of G.sats) { const hot = s.hot > now, tw = .62 + .38 * Math.sin(now * .0016 + s.ph); cx.globalAlpha = hot ? 1 : s.s > 2 ? .95 : tw; cx.fillStyle = hot ? '#fff' : s.c; cx.beginPath(); cx.arc(s.x, s.y, hot ? s.s + 1.4 : s.s, 0, 7); cx.fill(); } cx.globalAlpha = 1;
  G.pulses = G.pulses.filter(p => now < p.t0 + p.dur);
  for (const p of G.pulses) { if (now < p.t0) continue; const u = (now - p.t0) / p.dur, k = u * u * (3 - 2 * u); let x, y;
    if (p.e) [x, y] = bez(p.e, k, p.rev); else { x = p.sat.h.px + (p.sat.x - p.sat.h.px) * k; y = p.sat.h.py + (p.sat.y - p.sat.h.py) * k; }
    cx.fillStyle = p.col; cx.globalAlpha = .22; cx.beginPath(); cx.arc(x, y, 6, 0, 7); cx.fill(); cx.globalAlpha = 1; cx.beginPath(); cx.arc(x, y, 2.3, 0, 7); cx.fill(); cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(x, y, 1, 0, 7); cx.fill(); }
  cx.font = '600 9px "JetBrains Mono", ui-monospace, monospace'; cx.textBaseline = 'middle';
  for (const h of HUBS) { const ag = h.kind === 'agent' || h.kind === 'desk', R = ag ? 6.5 : 5.5, g = cx.createRadialGradient(h.px, h.py, 1, h.px, h.py, 22); g.addColorStop(0, h.col + '66'); g.addColorStop(1, h.col + '00'); cx.fillStyle = g; cx.beginPath(); cx.arc(h.px, h.py, 22, 0, 7); cx.fill();
    if (h.state === 'work') { cx.strokeStyle = C.yl; cx.lineWidth = 2; for (const o of [0, Math.PI]) { cx.beginPath(); cx.arc(h.px, h.py, 12, now * .008 + o, now * .008 + o + 1.9); cx.stroke(); } }
    const f = (now - h.flash) / 700; if (f >= 0 && f < 1) { cx.strokeStyle = h.col; cx.globalAlpha = 1 - f; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(h.px, h.py, 8 + f * 26, 0, 7); cx.stroke(); cx.globalAlpha = 1; }
    if (h.every && h.next) { const u = clamp(1 - (h.next - Date.now()) / h.every, 0, 1); cx.strokeStyle = h.col; cx.globalAlpha = .7; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(h.px, h.py, 11, -Math.PI / 2, -Math.PI / 2 + u * 6.283); cx.stroke(); cx.globalAlpha = 1; }   // ring fills until its next check
    cx.fillStyle = h.state === 'fail' ? C.pk : h.col; cx.beginPath(); cx.arc(h.px, h.py, R, 0, 7); cx.fill(); cx.fillStyle = '#0a0d14'; cx.beginPath(); cx.arc(h.px, h.py, ag ? 2.2 : 0, 0, 7); cx.fill();
    if (G.sel === h) { cx.strokeStyle = '#fff'; cx.lineWidth = 1; cx.strokeRect(h.px - 15, h.py - 15, 30, 30); }
    const w = cx.measureText(h.label).width + 10, ly = h.up ? h.py - h.ld : h.py + h.ld, lx = clamp(h.px - w / 2, 2, G.W - w - 2);
    cx.fillStyle = 'rgba(8,11,18,.88)'; cx.fillRect(lx, ly - 7, w, 14); cx.strokeStyle = h.col + (h.state === 'work' ? 'ff' : '88'); cx.lineWidth = 1; cx.strokeRect(lx + .5, ly - 6.5, w - 1, 13); cx.fillStyle = h.state === 'work' ? '#fff' : ag ? '#e8eef7' : h.col; cx.textAlign = 'left'; cx.fillText(h.label, lx + 5, ly + .5); }
  cx.font = '9px "JetBrains Mono", ui-monospace, monospace'; for (const s of G.sats) if (s.label) { const right = s.x >= s.h.px; cx.textAlign = right ? 'left' : 'right'; cx.fillStyle = s.sym === T.sym ? C.or : '#dfe7f2'; cx.fillText(s.label, s.x + (right ? 6 : -6), s.y); }
}
function frame(now) { requestAnimationFrame(frame); if (document.hidden || now - G.last < 32) return; G.last = now; draw(now); }
G.ready = true; draw(performance.now()); requestAnimationFrame(frame);
setInterval(() => { const now = performance.now(); if (!document.hidden && now - G.last > 180) { G.last = now; draw(now); } }, 90);   // keeps the graph moving where the screen clock is slowed down

function nearest(ev) { const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; let best = null, bd = 16 * 16;
  for (const h of HUBS) { const d = (h.px - x) ** 2 + (h.py - y) ** 2; if (d < bd) { bd = d; best = { hub: h }; } } if (best) return best; bd = 64;
  for (const s of G.sats) { const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = { sat: s }; } } return best; }
cv.addEventListener('mousemove', ev => { const n = nearest(ev), tip = $('#gtip'); cv.style.cursor = n ? 'pointer' : 'crosshair';
  if (n) cv.dataset.tip = n.hub ? `${n.hub.label}: ${n.hub.what}.${n.hub.note ? ' Last time: ' + n.hub.note + '.' : ''}` : n.sat.tip || ''; else delete cv.dataset.tip;   // the desk helper says this
  if (!n || (window.__sterlingOn && window.__sterlingOn())) return tip.style.display = 'none';
  tip.textContent = n.hub ? `${n.hub.label}: ${n.hub.note || n.hub.what}` : n.sat.tip || ''; tip.style.display = 'block'; const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
  tip.style.left = Math.min(x + 12, G.W - tip.offsetWidth - 4) + 'px'; tip.style.top = (y + 14 + tip.offsetHeight > G.H ? y - tip.offsetHeight - 8 : y + 14) + 'px'; });
cv.addEventListener('mouseleave', () => $('#gtip').style.display = 'none');
cv.addEventListener('click', ev => { const n = nearest(ev); if (!n) return; if (n.hub) return select(n.hub); const s = n.sat; if (s.sym) return security(s.sym);
  if (s.link) $('#gsel').innerHTML = `<b>HEADLINE</b> <a href="${esc(s.link)}" target="_blank" rel="noopener" class="w">${esc(s.tip)}</a>`; else $('#gsel').textContent = s.tip || ''; });
function select(h) { G.sel = h; flash(h.id); $('#gsel').innerHTML = `<b>${esc(h.label)}</b> ${esc(h.what)}${h.note ? ` · <span class="w">${esc(h.note)}</span>` : ''}${h.ms != null ? ` <span class="d">(${h.ms} ms)</span>` : ''}`; renderList(); }

// ---------- agent list, pipeline checklist ----------
const lead = s => (/\d[\d,]*/.exec(s || '') || [''])[0];
function renderList() {
  const row = h => `<div class="${h.state} ${G.sel === h ? 'sel' : ''}" data-hub="${h.id}" style="--c:${h.col}"><u></u>${esc(h.label.toLowerCase())}<em>${h.state === 'work' ? '···' : h.state === 'fail' ? '✗' : esc(h.em ?? lead(h.note))}</em></div>`;
  $('#glist').innerHTML = DESK_IDS.map(id => row(HUB[id])).join('') + '<div class="sep"></div>' + STEPS.map(id => row(HUB[id])).join('') + '<div class="sep"></div>' + ['prices', 'feeds', 'memory', 'ideas', 'auto', 'acct'].map(id => row(HUB[id])).join('');
}
function renderSteps() {
  const r = T.agents?.result, done = STEPS.filter(id => HUB[id].state === 'done').length, mt = T.agents?.targets?.morning_time;
  $('#steps').innerHTML = STEPS.map(id => { const h = HUB[id]; return `<div class="${h.state}" data-hub="${id}"><u>${h.state === 'done' ? '☑' : h.state === 'work' ? '▣' : h.state === 'fail' ? '☒' : '☐'}</u><b>${esc(h.label.toLowerCase())}</b><span>${h.state === 'work' ? 'working…' : esc(h.note)}</span><em>${h.ms != null && h.state !== 'work' ? h.ms + ' ms' : ''}</em></div>`; }).join('');
  $('#pBar').style.width = done / STEPS.length * 100 + '%'; $('#pCount').textContent = `${done}/${STEPS.length}`;
  $('#pNote').textContent = r ? `Last run ${ago(r.at)} on ${r.source || 'this Mac'}, took ${(r.ms / 1000).toFixed(1)} s${mt ? ` · runs by itself every weekday at ${mt} ET` : ''}` : 'No run yet. Press RUN THE AGENTS.';
}
function setFromTrace(r) { for (const id of STEPS) Object.assign(HUB[id], { state: 'idle', note: '', ms: null }); for (const s of r?.trace || []) if (HUB[s.id]) Object.assign(HUB[s.id], { state: s.ok ? 'done' : 'fail', note: s.note, ms: s.ms }); }
async function play(r) {                                                        // show a run step by step: each agent lights up, works, and passes its result on
  if (G.playing) return; G.playing = true; $('#gState').textContent = 'agents working'; $('#gState').className = 'rt y';
  for (const id of STEPS) Object.assign(HUB[id], { state: 'idle', note: '', ms: null });
  for (const s of r.trace) { const h = HUB[s.id]; if (!h) continue; h.state = 'work'; renderSteps(); renderList();
    for (const e of EDGES) if (e.b === h) pulse(e.a.id, h.id, e.a.col, 3); if (s.id === 'remember') pulse('remember', 'memory', C.pk, 3);
    spark(s.id === 'morning' ? 'feeds' : s.id === 'recall' || s.id === 'remember' ? 'memory' : s.id === 'brief' ? 'brief' : 'universe', 14, C.yl);
    await sleep(clamp(s.ms * 1.5, 620, 1500)); Object.assign(h, { state: s.ok ? 'done' : 'fail', note: s.note, ms: s.ms }); flash(s.id);
    log(h.label, `${esc(s.note)} <span class="d">${s.ms} ms</span>`, s.ok ? 'or' : 'pk'); if (!s.ok) break; }
  pulse('rank', 'ideas', C.gr, Math.max(1, r.ideas.length), 110); await sleep(700); flash('ideas');
  G.playing = false; $('#gState').textContent = liveWord(); $('#gState').className = 'rt'; renderAgents(); rebuild(); security(T.sym, true);
}

// ---------- prices + the idea watcher ----------
async function quotes() {
  const syms = [...new Set([...MARKETS.map(m => m[0]), ...universe(), T.sym, ...ideas().map(i => i.sym), ...T.pos.map(p => p.symbol)])]; let n = 0;
  try {
    for (let i = 0; i < syms.length; i += 20) { const j = await get(`/api/spark?symbols=${syms.slice(i, i + 20).map(encodeURIComponent).join(',')}&range=1d&interval=5m`);
      for (const [k, d] of Object.entries(j || {})) { const cl = (d.close || []).filter(x => x != null); if (cl.length) { T.q[k] = { price: cl.at(-1), prev: d.chartPreviousClose ?? d.previousClose }; n++; } } }
    const h = HUB.prices; h.note = `${n} prices checked at ${ny().hms}`; h.every = 15000; h.next = Date.now() + 15000; flash('prices'); spark('universe', 8, C.cy); $('#mkAge').textContent = ny().hms;
    watchIdeas(); renderBars(); renderIdeas(); renderHead(); renderList();
    for (const s of G.sats) if (s.h.id === 'universe') { const q = T.q[s.sym], ch = q && q.prev ? (q.price - q.prev) / q.prev * 100 : null; s.c = ch == null ? C.mid : ch >= 0 ? C.gr : C.pk; s.tip = `${s.sym}${ch == null ? '' : ' · ' + pct(ch) + ' today'}`; }
  } catch (e) { HUB.prices.note = 'data server not reachable'; $('#mkAge').textContent = 'offline'; }
}
const WATCH = { wait: 'is back under its buy level', go: 'crossed ABOVE its buy level', ran: 'ran past its buy level (too far to chase)', stop: 'fell to its stop', goal: 'reached its goal' };
function watchIdeas() {                                                         // compare every idea with the live price; say so when something changes
  for (const i of ideas()) { const p = T.q[i.sym]?.price; if (!(p > 0)) continue;
    const st = p <= i.stop ? 'stop' : p >= i.target ? 'goal' : p > i.trigger + i.risk * .5 ? 'ran' : p >= i.trigger ? 'go' : 'wait', was = T.watch[i.id]; T.watch[i.id] = st;
    if (was && was !== st) { log('WATCH', `<span class="w">${esc(i.sym)}</span> ${WATCH[st]} · now ${nf(p)}`, st === 'go' || st === 'goal' ? 'gr' : 'yl'); spark('ideas', 3, C.yl); flash('ideas'); } }
  HUB.ideas.note = `${ideas().length} ideas watched against live prices`;
}

// ---------- stock on screen ----------
let chart, series, secSeq = 0;
const sma = (c, n) => c.length < n ? null : c.slice(-n).reduce((a, b) => a + b, 0) / n;
function rsi(c, n = 14) { if (c.length <= n) return null; let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d >= 0 ? g += d : l -= d; } g /= n; l /= n; for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; } return l === 0 ? 100 : 100 - 100 / (1 + g / l); }
async function security(sym, quiet) {
  sym = sym.toUpperCase(); if (!SYMRE.test(sym)) return say('Not a ticker: ' + sym, 'dn');
  const my = ++secSeq; T.sym = sym; LS.set('sym', sym); history.replaceState(null, '', '?sym=' + encodeURIComponent(sym));
  const idea = ideas().find(i => i.sym === sym), plan = '/?sym=' + encodeURIComponent(sym) + (idea ? '&idea=' + encodeURIComponent(idea.id) : '');
  $('#sSym').textContent = sym; $('#bPlan').href = plan; $('#bQ').href = '/quant?sym=' + encodeURIComponent(sym);
  if (!quiet) { $('#sRead').innerHTML = '<span class="d">loading…</span>'; $('#sKv').innerHTML = ''; }
  try {
    const [intra, day] = await Promise.all([get(`/api/chart?symbol=${encodeURIComponent(sym)}&interval=5m&range=1d`), get(`/api/chart?symbol=${encodeURIComponent(sym)}&interval=1d&range=1y`)]); if (my !== secSeq) return;
    const ri = intra.chart?.result?.[0], rd = day.chart?.result?.[0]; if (!ri || !rd) throw new Error('No data for ' + sym);
    const m = ri.meta, off = nyOff((ri.timestamp || []).at(-1) || Date.now() / 1000), qi = ri.indicators.quote[0], pts = (ri.timestamp || []).map((t, i) => ({ time: t + off, value: qi.close[i] })).filter(p => p.value != null);
    const qd = rd.indicators.quote[0], d = (rd.timestamp || []).map((t, i) => ({ h: qd.high[i], l: qd.low[i], c: qd.close[i], v: qd.volume[i] || 0 })).filter(b => b.c != null), c = d.map(b => b.c), L = c.length - 1;
    const price = m.regularMarketPrice ?? c[L], prev = m.chartPreviousClose ?? m.previousClose ?? c[L - 1], chg = (price - prev) / prev * 100; T.q[sym] = { price, prev }; T.name = m.shortName || m.longName || sym;
    $('#sName').textContent = `${T.name} · ${m.exchangeName || ''}`; $('#secAge').textContent = ny().hms; $('#sPx').textContent = nf(price); $('#sPx').className = 'px ' + ud(chg); $('#sChg').innerHTML = `<span class="${ud(chg)}">${price - prev >= 0 ? '+' : ''}${nf(price - prev)} (${pct(chg)})</span>`;
    if (!chart) { chart = LightweightCharts.createChart($('#chart'), { layout: { background: { color: 'transparent' }, textColor: themeTok('ch-text', '#5f6d84'), fontFamily: 'JetBrains Mono, monospace', fontSize: 10 }, grid: { vertLines: { color: themeTok('ch-grid', '#121927') }, horzLines: { color: themeTok('ch-grid', '#121927') } },
      rightPriceScale: { borderColor: themeTok('ch-edge', '#1c2535') }, timeScale: { borderColor: themeTok('ch-edge', '#1c2535'), timeVisible: true, secondsVisible: false }, handleScroll: false, handleScale: false, crosshair: { mode: 0 } });
      new ResizeObserver(() => chart.applyOptions({ width: $('#chart').clientWidth, height: $('#chart').clientHeight })).observe($('#chart')); }
    if (series) chart.removeSeries(series); const col = chg >= 0 ? C.gr : C.pk;
    series = chart.addAreaSeries({ lineColor: col, topColor: col + '44', bottomColor: col + '03', lineWidth: 2, priceLineVisible: false }); series.setData(pts);
    series.createPriceLine({ price: prev, color: '#5f6d84', lineStyle: 2, lineWidth: 1, axisLabelVisible: false, title: 'yesterday' });
    if (idea) { series.createPriceLine({ price: idea.trigger, color: C.yl, lineStyle: 1, lineWidth: 1, axisLabelVisible: true, title: 'buy above' }); } chart.timeScale().fitContent();
    const s20 = sma(c, 20), s50 = sma(c, 50), s200 = sma(c, 200), r = rsi(c), av = d.slice(-21, -1).reduce((a, b) => a + b.v, 0) / 20, hi = Math.max(...d.map(b => b.h)), lo = Math.min(...d.map(b => b.l)), mo = c[L] / c[Math.max(0, L - 20)] - 1;
    const vs = v => v == null ? '—' : `<span class="${price >= v ? 'up' : 'dn'}">${price >= v ? 'above' : 'below'}</span>`, kv = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    $('#sKv').innerHTML = kv('Yesterday', nf(prev)) + kv('Today range', `${nf(m.regularMarketDayLow)}–${nf(m.regularMarketDayHigh)}`) + kv('1-year range', `${nf(lo)}–${nf(hi)}`) + kv('Shares traded', `${big(m.regularMarketVolume)} (${av ? (m.regularMarketVolume / av).toFixed(1) : '—'}×)`) +
      kv('1-month', `<span class="${ud(mo)}">${pct(mo * 100)}</span>`) + kv('Speed 0–100', r == null ? '—' : r.toFixed(0)) + kv('vs 1-mo avg', vs(s20)) + kv('vs 10-mo avg', vs(s200));
    const up = s50 && price > s50 && (s200 == null || s50 > s200), down = s50 && price < s50 && s200 != null && s50 < s200, men = T.agents?.result?.brief?.mentions.find(x => x.sym === sym);
    $('#sRead').innerHTML = `<b>READ</b> The longer chart is <span class="${up ? 'up' : down ? 'dn' : 'y'}">${up ? 'rising' : down ? 'falling' : 'sideways'}</span>${r > 70 ? ' and it ran up fast, so it may pause' : r < 30 ? ' and it dropped fast, so it may bounce' : ''}. Today it is <span class="${ud(chg)}">${chg >= 0 ? 'up' : 'down'} ${Math.abs(chg).toFixed(2)}%</span>, ${price >= hi * .995 ? 'at its 1-year high' : Math.round((hi - price) / hi * 100) + '% below its 1-year high'}.` +
      (men ? `<br><b>NEWS</b> Named in ${men.count} headline${men.count === 1 ? '' : 's'} today: ${esc(men.read)}.` : '') +
      (idea ? `<br><b>IDEA</b> ${esc(idea.setupName)}, score ${idea.score}: buy above <span class="w">${nf(idea.trigger)}</span>, stop <span class="dn">${nf(idea.stop)}</span>, goal <span class="up">${nf(idea.target)}</span>.${idea.memory?.notes?.length ? ` <span class="d">${esc(idea.memory.notes[0])}</span>` : ''}` : '');
    renderBars(); renderNews();
  } catch (e) { if (my === secSeq) $('#sRead').innerHTML = `<span class="dn">${esc(/Failed to fetch/.test(e.message) ? 'The data server is not running. Open the Trader Workstation app.' : e.message)}</span>`; }
}

// ---------- research: ideas, memory, brief ----------
async function agents() {
  try { const A = await get('/api/agents/ideas', true), r = A.result, first = !T.agents; T.agents = A;
    for (const h of HUBS) if (A.nodes?.[h.id]) h.what = A.nodes[h.id];
    HUB.targets.note = `${r?.studied || A.targets.symbols.length} stocks · ${A.targets.setups.length} setups · keep ideas scoring ${A.targets.min_score}+`;
    if (first) { setFromTrace(r); T.lastAt = r?.at || 0; if (r) for (const s of [...r.trace].reverse()) log(HUB[s.id]?.label || s.id, `${esc(s.note)} <span class="d">${s.ms} ms</span>`, s.ok ? 'or' : 'pk', r.at); renderAgents(); rebuild(); }
    else if (r && r.at > T.lastAt && !T.busy && !G.playing) { T.lastAt = r.at; log('RUN', `a research run finished at ${ny(new Date(r.at)).hm} ET on ${esc(r.source || 'this Mac')}`, 'yl'); play(r); }
    else { renderSteps(); renderHead(); }
  } catch (e) { $('#idNote').textContent = 'Research not reachable: ' + e.message; }
}
function renderIdeas() {
  const list = ideas(), r = T.agents?.result, open = T.broker?.clock ? T.broker.clock.is_open : null;
  $('#idAge').textContent = r ? ago(r.at) : '';
  $('#ideas').innerHTML = list.map((i, k) => { const p = T.q[i.sym]?.price, st = T.watch[i.id], gap = p > 0 ? (i.trigger - p) / p * 100 : null;
    const txt = p == null ? '' : st === 'go' ? '<span class="up">ABOVE its buy level now</span>' : st === 'ran' ? '<span class="y">ran past, too far to chase</span>' : st === 'stop' ? '<span class="dn">fell to its stop</span>' : st === 'goal' ? '<span class="up">reached its goal</span>' : `now ${nf(p)}, <span class="w">${gap.toFixed(1)}%</span> under its buy level`;
    return `<div class="idea" data-sym="${esc(i.sym)}" title="${esc([...i.reasons, ...i.cautions.map(c => '! ' + c)].join(' · '))}"><span class="y">${k + 1}</span><b class="${i.sym === T.sym ? 'o' : 'w'}">${esc(i.sym)}</b><span class="sb"><s style="width:${i.score}%;background:${i.score >= 70 ? C.gr : C.yl}"></s></span><span class="w" style="text-align:right">${i.score}</span>
      <span class="l2">${esc(i.setupName)} · buy &gt; <span class="w">${nf(i.trigger)}</span> · stop <span class="dn">${nf(i.stop)}</span> · goal <span class="up">${nf(i.target)}</span>${i.memory?.delta ? ` · memory <span class="${ud(i.memory.delta)}">${i.memory.delta > 0 ? '+' : ''}${i.memory.delta}</span>` : ''}<br>${txt}</span></div>`; }).join('');
  $('#idNote').innerHTML = T.busy ? 'The agents are working…' : !r ? 'No research yet. Press RUN THE AGENTS.' : !list.length ? 'No idea passed your targets this run. That is normal on most days.' : `Click an idea to look at it · type its number to plan the trade${open === false ? ' · market is closed, prices are the last close' : ''}`;
}
function renderMem() {
  const M = T.agents?.result?.memory; $('#memAge').textContent = M ? `${M.replayed} replayed · ${M.liveDone}/${M.live} real` : '';
  if (!M) return $('#mem').innerHTML = '<span class="d">No memory yet. It starts on the next run.</span>';
  const a = M.all, p = a.n ? a.wins / a.n : 0, arc = 2 * Math.PI * 30 * .75, row = g => `<div class="mrow"><span class="${g.n >= 20 ? '' : 'd'}">${esc(g.name)}</span><span class="sb"><s style="width:${g.n ? g.wins / g.n * 100 : 0}%"></s></span><span class="w" style="text-align:right">${g.n ? Math.round(g.wins / g.n * 100) + '%' : '—'}</span><span style="text-align:right">${g.n ? sg(g.avg) : '—'}</span></div>`;
  $('#mem').innerHTML = `<div class="gauge"><svg width="78" height="78" viewBox="0 0 78 78"><circle cx="39" cy="39" r="30" fill="none" stroke="#141b29" stroke-width="6" stroke-dasharray="${arc} 999" transform="rotate(135 39 39)"/><circle cx="39" cy="39" r="30" fill="none" stroke="${C.or}" stroke-width="6" stroke-dasharray="${arc * p} 999" transform="rotate(135 39 39)"/><text x="39" y="43" text-anchor="middle" fill="#fff" font-size="15" font-weight="800" font-family="JetBrains Mono, monospace">${Math.round(p * 100)}%</text></svg>
      <div><div class="n">${a.wins}<span class="d" style="font-size:12px;font-weight:400"> of ${a.n}</span></div><div class="m">past ideas made money when sold the same day</div><div class="d">average result ${sg(a.avg)}× the risk · held 10 days ${sg(a.swing)}</div></div></div>
    <div class="mrow d" style="font-size:9px;letter-spacing:.08em"><span>SETUP</span><span>MADE MONEY</span><span></span><span style="text-align:right">AVG</span></div>${M.setups.map(row).join('')}
    <div class="mrow d" style="font-size:9px;letter-spacing:.08em;margin-top:5px"><span>BY SCORE</span><span></span><span></span><span></span></div>${M.bands.map(row).join('')}
    <div class="d" style="font-size:10px;margin-top:6px;line-height:1.5">Results are multiples of the amount risked. The agents nudge each new idea's score from this record. Replayed results are estimates; the past does not promise the future.</div>`;
  HUB.memory.note = `${M.replayed} replayed + ${M.live} real ideas remembered`;
}
function renderHead() {
  const r = T.agents?.result, M = r?.memory, b = T.broker, n = ny(), wk = !['Sat', 'Sun'].includes(n.wd), open = b?.clock ? b.clock.is_open : wk && n.min >= 570 && n.min < 960, B = r?.brief, au = T.auto?.on, mc = window.MarketClock ? MarketClock.at(n.date, n.min) : null;
  $('#stS').textContent = r?.studied || universe().length || '—'; $('#stH').textContent = (T.live?.stats.headlines || T.news.length || 0).toLocaleString('en-US') || '—'; $('#stI').textContent = r ? ideas().length : '—'; $('#stM').textContent = M ? (M.replayed + M.live).toLocaleString('en-US') : '—';
  $('#status').innerHTML = `MARKET <span class="${open ? 'up' : 'w'}">${open ? 'OPEN' : mc && mc.key === 'pre' ? 'PRE-MARKET · OPENS 09:30 ET' : mc && mc.key !== 'regular' ? mc.label : wk && n.min < 570 ? 'OPENS 09:30 ET' : 'CLOSED'}</span> · NEWS <span class="w">${B ? esc(B.mood.word) : '—'}</span> · AUTOPILOT <span class="${au ? 'up' : 'w'}">${au ? 'ON' : 'off'}</span> · BROKER <span class="w">${b?.connected ? 'Alpaca ' + esc(b.mode) : 'not connected'}</span>`;
  $('#brLine').innerHTML = B ? `<span class="y">MORNING BRIEF</span> ${esc(B.market?.line || '')}${B.topics.length ? ` <span class="d">Talk of the day: ${B.topics.map(([t, c]) => `${esc(t)} ${c}`).join(' · ')}</span>` : ''}` : '';
}
function renderAgents() { renderSteps(); renderList(); renderIdeas(); renderMem(); renderHead(); renderAccount(); }
async function runResearch() {
  if (T.busy || G.playing) return; T.busy = true; log('RUN', 'you started the research agents', 'yl'); for (const id of STEPS) Object.assign(HUB[id], { state: 'idle', note: '', ms: null }); HUB.universe.state = 'work'; $('#gState').textContent = 'agents working'; $('#gState').className = 'rt y'; renderSteps(); renderList(); renderIdeas();
  try { const r = await post('/api/agents/run', { watch: watch() }); T.agents = { ...T.agents, result: r.result }; T.lastAt = r.result.at; T.busy = false; await play(r.result); say(`Done: ${ideas().length} idea${ideas().length === 1 ? '' : 's'}`, 'up'); }
  catch (e) { T.busy = false; setFromTrace(T.agents?.result); renderAgents(); log('RUN', 'failed: ' + esc(e.message), 'pk'); say('Research failed: ' + e.message, 'dn'); }
}
async function morning() {                                                      // once each weekday morning, whichever page is open first
  const mt = hm2min(T.agents?.targets?.morning_time), n = ny(), r = T.agents?.result; if (mt == null || T.busy || G.playing || ['Sat', 'Sun'].includes(n.wd) || n.min < mt || LS.get('brief.day', '') === n.date) return;
  if (r) { const rn = ny(new Date(r.at)); if (rn.date === n.date && rn.min >= mt) return LS.set('brief.day', n.date); }
  LS.set('brief.day', n.date); log('CLOCK', 'morning run is due: starting the agents', 'yl'); await runResearch(); const B = T.agents?.result?.brief;
  if (B) try { new Notification('☀ Morning brief ready', { body: `${B.market?.line || ''} ${ideas().length} ideas.` }); } catch (e) {}
}

// ---------- markets bars, news wire, account ----------
function renderBars() {
  const syms = [...new Set([...MARKETS.map(m => m[0]), ...watch()])].slice(0, 18), ch = s => { const q = T.q[s]; return q && q.prev ? (q.price - q.prev) / q.prev * 100 : null; }, mx = Math.max(1, ...syms.map(s => Math.abs(ch(s) || 0)));
  $('#bars').innerHTML = syms.map(s => { const c = ch(s), h = c == null ? 0 : Math.max(2, Math.abs(c) / mx * 100); return `<div data-sym="${esc(s)}" class="${s === T.sym ? 'sel' : ''}" title="${esc(s)} ${pct(c)}"><span class="t">${c > 0 ? `<s style="height:${h}%"></s>` : ''}</span><span class="bt">${c < 0 ? `<s style="height:${h}%"></s>` : ''}</span><small>${esc(s)}</small><small class="${ud(c)}">${c == null ? '—' : (c >= 0 ? '+' : '') + c.toFixed(1)}</small></div>`; }).join('');
}
function namer(sym, name) { const t = sym.replace(/[^A-Z]/g, ''), res = []; if (t.length >= 3) res.push(new RegExp('(^|[^A-Za-z])' + t + '(?![A-Za-z])')); const w = (name || '').split(/[\s,.]+/)[0] || ''; if (w.length >= 4 && !/^(the|spdr|ishares|invesco|vanguard|advanced|american|general|united|international|first|national|global)$/i.test(w)) res.push(new RegExp('\\b' + w.replace(/[^A-Za-z0-9]/g, '') + '\\b', 'i')); return s => res.some(r => r.test(s)); }
async function news() {
  try { const j = await get('/api/feeds?n=400&lite=1'), items = j.items || []; T.news = items; const h = HUB.feeds, ok = j.sources.filter(s => s.ok).length;
    h.note = `${(T.live?.stats.headlines || items.length).toLocaleString('en-US')} headlines from ${ok} sources`; $('#nwAge').textContent = `${ok} sources · newest ${items[0]?.t ? ago(items[0].t) : '—'}`;
    renderNews(); renderHead(); renderList(); rebuild();
  } catch (e) { HUB.feeds.note = 'news not reachable'; $('#nwAge').textContent = 'offline'; }
}
function renderNews() {
  const hit = namer(T.sym, T.name), list = T.newsMode === 'sym' ? T.news.filter(i => hit(i.title)) : T.news;
  $('#nwT').textContent = T.newsMode === 'sym' ? `NEWS · ${T.sym}` : 'NEWS WIRE';
  $('#news').innerHTML = list.slice(0, 50).map(i => `<tr><td>${i.t ? ny(new Date(i.t)).hm : ''}</td><td><a href="${esc(i.link)}" target="_blank" rel="noopener" class="${hit(i.title) ? 'o' : ''}">${esc(i.title)}</a> <span class="src">${esc(i.srcName || '')}</span></td></tr>`).join('') || `<tr><td class="d">No recent headlines name ${esc(T.sym)}. Type TOP for all news.</td></tr>`;
}
async function broker() {
  try { T.broker = await get('/api/broker/status', true); T.pos = T.broker.connected ? await get('/api/broker/positions', true) : []; } catch (e) { T.broker = { connected: false }; T.pos = []; }
  const was = G.sats.filter(s => s.h.id === 'acct').length; renderAccount(); renderHead(); renderList(); if (was !== T.pos.length) rebuild();
}
function renderAccount() {
  const b = T.broker; let acct, pos;
  if (b?.connected) { const a = b.account, day = a.equity - a.last_equity; $('#stVl').textContent = `ACCOUNT · ${b.mode.toUpperCase()}`; $('#stV').textContent = '$' + nf(a.equity, 0);
    acct = `Alpaca ${esc(b.mode)} · <span class="w">$${nf(a.equity)}</span> · today <span class="${ud(day)}">${day >= 0 ? '+' : '−'}$${nf(Math.abs(day))}</span>`; HUB.acct.note = `$${nf(a.equity)} · ${T.pos.length} open position${T.pos.length === 1 ? '' : 's'}`;
    pos = T.pos.length ? T.pos.map(p => `<span data-sym="${esc(p.symbol)}"><span class="w">${esc(p.symbol)}</span> ×${p.qty} <span class="${ud(p.pl)}">${p.pl >= 0 ? '+' : '−'}$${nf(Math.abs(p.pl))}</span></span>`).join(' · ') : 'none';
  } else { const open = LS.get('trades', []).filter(t => t.status === 'open'), cash = LS.get('cash', LS.get('cfg', {}).budget ?? 5000), mv = open.reduce((s, t) => s + t.qty * (T.q[t.sym]?.price ?? t.entry), 0); $('#stVl').textContent = 'PRACTICE ACCOUNT'; $('#stV').textContent = '$' + nf(cash + mv, 0);
    acct = `practice account · <span class="w">$${nf(cash + mv)}</span>`; HUB.acct.note = `practice account $${nf(cash + mv)}`; pos = open.length ? open.map(t => `<span data-sym="${esc(t.sym)}"><span class="w">${esc(t.sym)}</span> ×${t.qty}</span>`).join(' · ') : 'none'; }
  $('#acct').innerHTML = `<span class="y">ACCOUNT</span> ${acct} · positions: ${pos}`; renderAuto();
}

// ---------- Autopilot (Alpaca paper only; the engine runs in the local server, this page switches it and shows what it does) ----------
const autoBody = () => ({ cfg: LS.get('cfg', {}), minScore: +$('#auMin').value || 70, dismissed: LS.get('ideas.dismissed', []).slice(-150) });
function renderAuto() {
  const a = T.auto, on = !!a?.on, L = a?.limits, used = a?.today || [];
  $('#kAuto').textContent = on ? '● AUTOPILOT: ON' : '○ AUTOPILOT: OFF'; $('#kAuto').classList.toggle('on', on);
  $('#auBox').classList.toggle('on', on); $('#auBtn').textContent = on ? '■ STOP' : 'TURN ON'; $('#auBtn').className = on ? 'k stop' : 'k go';
  $('#auState').innerHTML = on ? `<span class="up">ON</span> · ${esc(a.state || 'starting…')}` : 'off';
  $('#auMsg').innerHTML = (on && L ? `Buying ideas scoring <span class="w">${L.minScore}+</span> on the practice account · up to <span class="w">${L.trades}</span> trades a day · <span class="w">$${nf(L.lossEach, 0)}</span> max loss each · <span class="w">$${nf(L.lossDay, 0)}</span> a day · entries ${esc(L.from)}–${esc(L.to)} ET · all sold by ${esc(L.flat)} ET.`
    : 'When on, it buys ideas on your Alpaca practice account when a price climbs above its buy level, with the stop and goal attached, inside the limits in your Rules. It keeps running while the app is open. It cannot trade real money.')
    + ` Today: ${used.length ? used.map(x => `<span class="w" data-sym="${esc(x.sym)}">${esc(x.sym)}</span> ×${x.qty}`).join(', ') : 'no trades'}.`;
  HUB.auto.note = on ? `ON · ${a.state || 'starting'}` : 'off'; HUB.auto.state = on ? 'work' : 'idle';
}
async function autoPoll() {
  try { T.auto = await get('/api/auto/status', true); } catch (e) { return; }
  const first = T.autoSeen == null, fresh = T.auto.events.filter(e => e.t > (T.autoSeen || 0));
  for (const e of fresh) { log('AUTOPILOT', esc(e.text), e.kind === 'buy' ? 'gr' : e.kind === 'error' ? 'pk' : 'yl', e.t);
    if (!first && e.kind === 'buy') { pulse('ideas', 'auto', C.yl, 3); pulse('auto', 'acct', C.gr, 4, 200); flash('auto'); say(`Autopilot bought ${e.sym} (paper)`, 'up'); }
    if (!first && e.kind === 'flat') pulse('auto', 'acct', C.yl, 2); }
  T.autoSeen = fresh.length ? fresh.at(-1).t : T.autoSeen || 0;
  if (!first && fresh.some(e => e.kind === 'buy' || e.kind === 'flat')) broker();
  renderAuto(); renderHead(); renderList();
}
const ask = (title, html, yes) => new Promise(done => { $('#askT').textContent = title; $('#askText').innerHTML = html; $('#askYes').textContent = yes; $('#ask').classList.add('on');
  const end = v => { $('#ask').classList.remove('on'); $('#askYes').onclick = $('#askNo').onclick = null; done(v); }; $('#askYes').onclick = () => end(true); $('#askNo').onclick = () => end(false); });
async function toggleAuto(want) {
  try {
    const on = !!T.auto?.on; if ((want === 'ON' && on) || (want === 'OFF' && !on)) return say('Autopilot is already ' + (on ? 'on' : 'off'));
    if (on) { await post('/api/auto/stop'); say('Autopilot turned off. Open trades keep their stop and goal at Alpaca.'); return autoPoll(); }
    const body = autoBody(), k = await post('/api/auto/check', body), L = k.limits;
    if (!k.connected) return say('Connect an Alpaca paper account first: PLAN A TRADE, then the Broker box', 'dn');
    if (k.mode !== 'paper') return say('Autopilot is for the practice account only. Connect your Alpaca Paper keys.', 'dn');
    const ok = await ask('TURN ON AUTOPILOT · ALPACA PAPER ACCOUNT', `It will buy ideas scoring <b>${L.minScore}+</b> when they trade above their buy level, with a stop and a goal attached.<br><br>
      Limits from your Rules: <b>${L.trades}</b> trades a day · <b>$${nf(L.lossEach, 0)}</b> max loss each · <b>$${nf(L.lossDay, 0)}</b> a day · entries ${esc(L.from)}–${esc(L.to)} ET · everything sold by <b>${esc(L.flat)} ET</b>.<br><br>
      <span class="y">Practice money only.</span> It keeps running on every page until you turn it off or quit the app. Prices can be delayed, so entries can be late.`, 'YES, TURN IT ON');
    if (!ok) return;
    await post('/api/auto/start', body); say('Autopilot is on (practice account)', 'up'); autoPoll();
  } catch (e) { say('Autopilot: ' + e.message, 'dn'); log('AUTOPILOT', esc(e.message), 'pk'); }
}

// ---------- command line ----------
function run(text) {
  const parts = text.trim().toUpperCase().split(/\s+/).filter(Boolean); if (!parts.length) return;
  const VERB = { T: 'TRADE', TRADE: 'TRADE', WS: 'TRADE', Q: 'QUANT', QUANT: 'QUANT', N: 'NEWS', NEWS: 'NEWS', TOP: 'TOP', RUN: 'RUN', HELP: 'HELP', '?': 'HELP', HOME: 'HOME', ADD: 'ADD', DEL: 'DEL', BOOK: 'BOOK', TRADES: 'BOOK', LIVE: 'LIVE', TRADING: 'LIVE', FLOOR: 'LIVE', MENU: 'MENU', GO: 'MENU', PAGES: 'MENU' };
  let sym = null, verb = null;
  if (parts[0] === 'AUTO' || parts[0] === 'AUTOPILOT') return toggleAuto(parts[1]);
  if (/^[1-9]$/.test(parts[0])) { const i = ideas()[+parts[0] - 1]; if (!i) return say('No idea number ' + parts[0], 'dn'); return location.href = `/?sym=${encodeURIComponent(i.sym)}&idea=${encodeURIComponent(i.id)}`; }
  if (VERB[parts[0]] && parts.length === 1) verb = VERB[parts[0]]; else { sym = parts[0]; verb = VERB[parts[1]] || null; if (parts[1] && !verb) return say('Unknown command: ' + parts[1] + ' · type HELP', 'dn'); }
  if (sym && !SYMRE.test(sym)) return say('Not a ticker: ' + sym, 'dn');
  const s = sym || T.sym;
  switch (verb) {
    case 'TRADE': return location.href = '/?sym=' + encodeURIComponent(s);
    case 'QUANT': return location.href = '/quant?sym=' + encodeURIComponent(s);
    case 'NEWS': T.newsMode = 'sym'; if (sym) security(sym); else renderNews(); return;
    case 'TOP': T.newsMode = 'top'; return renderNews();
    case 'BOOK': return location.href = '/book';
    case 'LIVE': return location.href = '/trading';
    case 'MENU': return window.NAV && setTimeout(window.NAV.open, 0);
    case 'RUN': return runResearch();
    case 'HELP': return $('#help').classList.toggle('on');
    case 'HOME': T.newsMode = 'top'; return security('SPY');
    case 'ADD': { const w = watch(); if (!w.includes(s)) { LS.set('watch', [...w, s]); say(s + ' added to My Stocks', 'up'); quotes().then(rebuild); } else say(s + ' is already in My Stocks'); return; }
    case 'DEL': LS.set('watch', watch().filter(x => x !== s)); say(s + ' removed from My Stocks'); renderBars(); return rebuild();
    default: security(sym);
  }
}
$('#cmd').addEventListener('keydown', e => { if (e.key === 'Enter') { run($('#cmd').value); $('#cmd').value = ''; } if (e.key === 'Escape') { $('#cmd').value = ''; $('#help').classList.remove('on'); } });
$('#auMin').value = LS.get('auto.min', 70);
$('#auMin').onchange = () => { LS.set('auto.min', clamp(+$('#auMin').value || 70, 50, 100)); $('#auMin').value = LS.get('auto.min', 70); if (T.auto?.on) post('/api/auto/start', autoBody()).then(autoPoll).catch(() => {}); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('#help').classList.remove('on'); if ($('#ask').classList.contains('on')) $('#askNo').click(); } if (e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key.length === 1) $('#cmd').focus(); });
document.addEventListener('click', e => {
  const k = e.target.closest('[data-cmd]'); if (k) return run(k.dataset.cmd);
  const h = e.target.closest('[data-hub]'); if (h) return select(HUB[h.dataset.hub]);
  if (e.target.closest('a') || e.target === cv) return; if (!e.target.closest('#help')) $('#help').classList.remove('on');
  const r = e.target.closest('[data-sym]'); if (r) security(r.dataset.sym);
});
window.addEventListener('storage', () => { renderAccount(); renderIdeas(); renderList(); });

// ---------- the live room: market desks and the newsroom (live.js on the server) ----------
const mpx = r => r.unit === 'pt' ? r.px.toFixed(2) + '%' : nf(r.px, r.px < 2 ? 4 : 2), mchg = r => r.unit === 'pt' ? `${r.chg >= 0 ? '+' : '−'}${Math.abs(r.chg).toFixed(2)} pt` : pct(r.chg).replace('-', '−');
const mtip = r => `${r.label}: ${mpx(r)}, ${r.chg >= 0 ? 'up' : 'down'} ${r.unit === 'pt' ? Math.abs(r.chg).toFixed(2) + ' of a point' : Math.abs(r.chg).toFixed(2) + '%'} since the last close. ${r.live ? 'Trading now' : 'Closed'}, last price ${ny(new Date(r.t)).hm} ET.`;
const mktDot = r => ({ c: Math.abs(r.chg) < .004 ? C.mid : r.chg > 0 ? C.gr : C.pk, s: 2.3, tip: mtip(r) });
const liveWord = () => { const st = T.live?.stats; return st ? `live · ${st.desks} desks · ${st.prices} prices · ${st.ok}/${st.sources} news sources` : 'starting the desks…'; };
function renderDesks() {
  const L = T.live; if (!L) return; const now = Date.now();
  $('#desks').innerHTML = L.desks.map(dk => { const h = HUB[dk.id], work = h?.state === 'work', age = dk.at ? Math.max(0, Math.round((now - dk.at) / 1000)) : null;
    return `<div class="dk ${work ? 'work' : ''} ${dk.live ? 'live' : ''}" data-desk="${dk.id}" data-tip="${esc(`${dk.name} desk. ${dk.what}. ${dk.line || 'First look coming up.'}`)}"><h4><u></u>${esc(dk.name)}<em>${work ? 'checking…' : dk.error ? 'no answer' : age == null ? 'waiting' : dk.live ? `live · ${age}s` : `closed · ${age}s`}</em></h4>` +
      dk.rows.map(r => `<div class="r" data-sym="${esc(r.sym)}" title="${esc(mtip(r))}" data-tip="${esc(mtip(r))}"><span>${esc(r.label)}</span><b class="${Math.abs(r.chg) < .004 ? 'd' : ud(r.chg)}">${mchg(r)}</b></div>`).join('') +
      `<div class="ln">${dk.error ? `<span class="dn">${esc(dk.error)}</span>` : esc(dk.line)}</div>` +
      (dk.heads[0] ? `<a class="hd" href="${esc(dk.heads[0].link)}" target="_blank" rel="noopener" title="${esc(dk.heads[0].title)}" data-tip="${esc(`The newest of ${dk.n} headlines about this market in the last 12 hours: ${dk.heads[0].title} (${dk.heads[0].srcName}).`)}">${dk.n} headlines · ${esc(dk.heads[0].title)}</a>` : '') + '</div>'; }).join('');
  const st = L.stats, last = [...L.sources].sort((a, b) => b.at - a.at)[0];
  $('#dkAge').textContent = `${st.prices} prices · each desk again every ${Math.round(st.cycle / 1000)} s`;
  $('#dkNews').innerHTML = `<span class="tg">NEWSROOM</span> ${last?.at ? `just read <span class="w">${esc(last.name)}</span> (${last.count} headlines${last.fresh ? `, <span class="up">${last.fresh} new</span>` : ''}) · ` : ''}${st.ok}/${st.sources} sources answering · ${st.headlines.toLocaleString('en-US')} headlines on file · newest ${st.newest ? ago(st.newest) : '—'} <span class="d">· free prices: crypto and currencies are live, futures and overseas indexes run 10 to 20 minutes late, US stocks update during market hours</span>`;
  $('#stA').textContent = STEPS.length + L.desks.length; $('#stSrc').textContent = `${st.ok}/${st.sources}`; $('#stMk').textContent = st.prices || '—';
}
async function live() {
  try {
    const first = T.liveSeq == null, j = await get('/api/live?since=' + (T.liveSeq || 0)); T.liveSeq = j.seq; T.live = j; const fresh = []; let reads = 0;
    for (const dk of j.desks) { const h = HUB[dk.id]; if (!h || !dk.at) continue; const top = [...dk.rows].sort((a, b) => (b.unit === 'pt' ? Math.abs(b.chg) * 20 : Math.abs(b.chg)) - (a.unit === 'pt' ? Math.abs(a.chg) * 20 : Math.abs(a.chg)))[0];
      h.note = dk.error || dk.line; h.em = dk.error ? '✗' : top ? mchg(top) : null; h.every = j.stats.cycle; h.next = dk.at + j.stats.cycle; if (h.state === 'idle') h.state = dk.error ? 'fail' : 'done'; }
    if (first) log('LIVE ROOM', `${j.stats.desks} market desks and a newsroom reading <span class="w">${j.stats.sources} sources</span> are on. Each line below is something that just happened.`, 'cy');
    else for (const e of j.events) {
      if (e.kind === 'desk') { const h = HUB[e.id]; if (!h) continue; h.state = 'work'; pulse('prices', e.id, C.cy, 2); spark(e.id, 5, '#fff');
        setTimeout(() => { h.state = e.error ? 'fail' : 'done'; flash(e.id); renderList(); renderDesks(); }, 1000);
        log(e.name + ' DESK', e.error ? `<span class="dn">${esc(e.error)}</span>` : `${esc(e.line)}${e.hot?.length ? ` <span class="y">Big move: ${esc(e.hot.slice(0, 3).join(', '))}.</span>` : ''} <span class="d">${e.n} prices · ${e.heads} headlines · ${e.ms} ms</span>`, e.error ? 'pk' : 'cy', e.t); }
      else if (e.kind === 'news') fresh.push(e);
      else if (e.kind === 'read') { reads++; if (e.ok) spark('feeds', e.fresh ? 6 : 2, e.fresh ? '#fff' : C.bl); }
      else if (e.kind === 'lap') log('NEWSROOM', `first pass done: ${e.ok} of ${e.total} sources answered, <span class="w">${e.headlines.toLocaleString('en-US')} headlines</span> on file`, 'vi', e.t);
    }
    if (reads) flash('feeds');
    for (const e of fresh.slice(0, 4)) { log(e.srcName.toUpperCase(), `<a href="${esc(e.link)}" target="_blank" rel="noopener" class="w">${esc(e.title.slice(0, 130))}</a>${e.desks.length ? ` <span class="d">→ ${e.desks.map(id => HUB[id]?.label.toLowerCase()).join(', ')}</span>` : ''}`, 'vi', e.t); for (const id of e.desks.slice(0, 2)) beam('feeds', id, '#a9d1ff'); }
    if (fresh.length > 4) log('NEWSROOM', `and ${fresh.length - 4} more new headlines`, 'vi');
    if (fresh.length) news();
    const rows = j.desks.reduce((a, dk) => a + dk.rows.length, 0);
    if (rows !== T.deskRows) { T.deskRows = rows; rebuild(); } else { const by = {}; for (const dk of j.desks) for (const r of dk.rows) by[r.sym] = r; for (const s of G.sats) if (s.kind === 'mkt' && by[s.sym]) Object.assign(s, mktDot(by[s.sym])); }
    if (!G.playing) { $('#gState').textContent = liveWord(); $('#gState').className = 'rt'; }
    renderDesks(); renderHead(); renderList();
  } catch (e) { $('#dkAge').textContent = 'live room not reachable'; }
}

// ---------- go ----------
setInterval(() => { $('#clock').textContent = ny().hms + ' ET'; }, 1000);
log('START', 'home screen opened', 'cy');
$('#gState').textContent = liveWord(); renderList(); renderSteps(); security(T.sym);
agents().then(() => { quotes(); morning(); }); live().then(news); setInterval(live, 2500); broker(); autoPoll(); setInterval(autoPoll, 10000);
setInterval(quotes, 15000); setInterval(() => security(T.sym, true), 60000); setInterval(news, 30000); setInterval(broker, 20000);
setInterval(async () => { await agents(); await morning(); const m = T.agents?.targets?.auto_minutes, r = T.agents?.result; if (m > 0 && !T.busy && !G.playing && (!r || Date.now() - r.at > m * 60000)) runResearch(); }, 60000);
