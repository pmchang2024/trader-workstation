'use strict';
/* Trader Workstation — paper trading only. Methods adapted from the MIT-licensed day-trader-skill
   (scanner, entry timer, exit planner, Time Machine, budget, risk check, alerts, news). */

// ======================= utils =======================
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const LS = {
  get(k, d) { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tws.' + k, JSON.stringify(v)); } catch (e) {} },
};
const TZ = 'America/New_York';
const nf = (n, d = 2) => n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const px = n => n == null || !isFinite(n) ? '—' : nf(n, Math.abs(n) < 1 ? 4 : 2);
const money = n => n == null || !isFinite(n) ? '—' : (n < 0 ? '−$' : '$') + nf(Math.abs(n));
const sMoney = n => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+$' : '−$') + nf(Math.abs(n));
const pct = n => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2) + '%';
const vol = n => !n ? '—' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n));
const ud = n => n >= 0 ? 'up' : 'dn';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const floorC = x => Math.floor(x * 100 + 1e-7) / 100;          // round down to the cent (stop, long)
const roundC = x => Math.round((x + 1e-9) * 100) / 100;         // half up to the cent (target)
const SYMRE = /^[A-Z0-9.^=-]{1,15}$/;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ======================= NYSE clock (2026–2027 calendar from day-trader-skill) =======================
const HOL = new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']);
const EARLY = new Set(['2026-11-27','2026-12-24','2027-11-26']);
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hour12: false });
function ny(d = new Date()) {
  const p = {}; for (const x of nyFmt.formatToParts(d)) p[x.type] = x.value;
  const h = +p.hour % 24;
  return { date: `${p.year}-${p.month}-${p.day}`, min: h * 60 + +p.minute, sec: +p.second, wd: p.weekday, hm: `${String(h).padStart(2, '0')}:${p.minute}` };
}
const nyS = t => ny(new Date(t * 1000));               // unix seconds -> NY parts
const hm2min = s => { if (!s) return null; const [h, m] = String(s).split(':').map(Number); return isFinite(h) && isFinite(m) ? h * 60 + m : null; };
const min2hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
function session(date, wd) {
  if (wd === 'Sat' || wd === 'Sun' || HOL.has(date)) return null;
  return { open: 570, close: EARLY.has(date) ? 780 : 960, early: EARLY.has(date) };
}
function market() {
  const n = ny(), s = session(n.date, n.wd), mc = window.MarketClock ? MarketClock.at(n.date, n.min) : null;
  // which part of the day it is, in words (session.js). "open" below still means the regular session only.
  const off = old => (mc && mc.key !== 'regular' ? mc.label + (mc.why ? ' · ' + mc.why : '') : old), tip = mc ? mc.tip : '';
  if (!s) return { open: false, n, s, tip, label: off(HOL.has(n.date) ? 'CLOSED · holiday' : 'CLOSED · weekend') };
  if (n.min < s.open) return { open: false, n, s, tip, label: off('PRE-MARKET') };
  if (n.min >= s.close) return { open: false, n, s, tip, label: off('CLOSED · after hours') };
  return { open: true, n, s, tip, label: s.early ? 'OPEN · closes 1:00' : 'MARKET OPEN' };
}
// rule times move 3h earlier on a 1:00 p.m. early close (as in the skill)
const ruleMin = (key, date) => { const m = hm2min(S.cfg[key]); return m == null ? null : m - (EARLY.has(date) ? 180 : 0); };

// ======================= API =======================
function serverDown(on) {
  let b = document.getElementById('banner');
  if (!b) { b = document.createElement('div'); b.id = 'banner'; b.className = 'card dn'; b.style.cssText = 'margin-bottom:8px;border-color:var(--red);background:#1a0b0e;display:none'; document.querySelector('.strip').before(b); }
  b.style.display = on ? 'block' : 'none';
  if (on) b.innerHTML = `<b>The data server isn't answering, so no prices can load.</b> Start it by double-clicking <b>Start Trader Workstation.command</b> in the trader-workstation folder (or run <code>node serve.js</code> there), then reload this page.`;
}
async function getJSON(url) {
  let r; try { r = await fetch(url); } catch (e) { serverDown(true); throw new Error('data server not running'); }
  serverDown(false); if (!r.ok && r.status !== 404) throw new Error('HTTP ' + r.status); return r.json();
}
const api = {
  async chart(sym, interval, range) {
    const j = await getJSON(`/api/chart?symbol=${encodeURIComponent(sym)}&interval=${interval}&range=${range}`);
    const res = j?.chart?.result?.[0]; if (!res) throw new Error(j?.chart?.error?.description || 'No data for ' + sym);
    const q = res.indicators?.quote?.[0] || {};
    const bars = (res.timestamp || []).map((t, i) => ({ t, o: q.open?.[i], h: q.high?.[i], l: q.low?.[i], c: q.close?.[i], v: q.volume?.[i] || 0 }))
      .filter(b => b.o != null && b.c != null && b.h != null && b.l != null);
    return { meta: res.meta, bars };
  },
  spark: (syms, range = '1d', interval = '5m') => getJSON(`/api/spark?symbols=${syms.map(encodeURIComponent).join(',')}&range=${range}&interval=${interval}`),
  search: q => getJSON(`/api/search?q=${encodeURIComponent(q)}`),
  movers: id => getJSON(`/api/movers?id=${id}`),
};

// ======================= state =======================
const CFG_DEFAULT = { budget: 5000, cash_buffer_pct: 10, max_position_pct: 75, max_order_usd: 4000, min_order_usd: 5, max_loss_per_trade_usd: 50,
  max_daily_loss_usd: 150, max_trades_per_day: 3, min_reward_risk: 1.0, require_stop: true, no_entries_before: '09:45', no_entries_after: '15:30',
  flat_by: '15:55', auto_flatten: false, blocked: '' };
const CFG_FIELDS = [
  ['budget', 'Account size ($)', 'number'], ['cash_buffer_pct', 'Cash buffer %', 'number'], ['max_position_pct', 'Max position %', 'number'],
  ['max_loss_per_trade_usd', 'Max loss / trade ($)', 'number'], ['max_daily_loss_usd', 'Max daily loss ($)', 'number'], ['max_trades_per_day', 'Max trades / day', 'number'],
  ['max_order_usd', 'Max order ($)', 'number'], ['min_order_usd', 'Min order ($)', 'number'], ['min_reward_risk', 'Min reward:risk', 'number'],
  ['no_entries_before', 'No entries before', 'text'], ['no_entries_after', 'No entries after', 'text'], ['flat_by', 'Flat by', 'text'],
  ['blocked', 'Blocked tickers', 'text'], ['require_stop', 'Require a stop', 'checkbox'], ['auto_flatten', 'Auto-flatten at flat-by', 'checkbox'],
];
const S = {
  cfg: { ...CFG_DEFAULT, ...LS.get('cfg', {}) },
  cash: LS.get('cash', null),
  trades: LS.get('trades', []),
  alerts: LS.get('alerts', null),
  watch: LS.get('watch', ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AMD', 'GOOGL']),
  sym: (new URLSearchParams(location.search).get('sym') || LS.get('sym', 'SPY')).toUpperCase(),
  tf: LS.get('tf', '1D'),
  ind: LS.get('ind', { ema9: true, sma20: false, sma50: true, sma200: false, vwap: true, bb: false }),
  q: {},            // sym -> {price, prev, spark}
  meta: null, bars5: [], daily: [], tfBars: [], orb: null, plan: null, size: null, risk: null, tm: null, news: [],
};
if (S.cash == null) S.cash = S.cfg.budget;
if (S.alerts == null) S.alerts = [{ id: uid(), type: 'time', sym: '', val: S.cfg.flat_by, label: 'Flat by close', hitDay: null },
                                  { id: uid(), type: 'bell', sym: '', val: '', label: 'Opening bell', hitDay: null }];
const save = { trades: () => LS.set('trades', S.trades), cash: () => LS.set('cash', S.cash), alerts: () => LS.set('alerts', S.alerts),
  watch: () => LS.set('watch', S.watch), cfg: () => LS.set('cfg', S.cfg) };
const Q = sym => (S.q[sym] ||= {});

// ======================= log, toasts, sound =======================
function log(html) {
  const el = $('#log'); el.insertAdjacentHTML('beforeend', `<div><span class="t">${ny().hm}:${String(ny().sec).padStart(2, '0')}</span>  ${html}</div>`);
  if (el.children.length > 500) el.firstChild.remove(); el.scrollTop = el.scrollHeight;
}
function toast(html, kind = '') {
  const d = document.createElement('div'); d.className = 'toast ' + kind; d.innerHTML = html; $('#toasts').appendChild(d);
  setTimeout(() => d.remove(), 7000);
}
let actx = null;
addEventListener('pointerdown', () => { if (!actx) try { actx = new AudioContext(); } catch (e) {} }, { once: true });
function beep(f = 880) {
  if (!actx) return; const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.connect(g); g.connect(actx.destination);
  g.gain.setValueAtTime(.12, actx.currentTime); g.gain.exponentialRampToValueAtTime(.001, actx.currentTime + .35); o.start(); o.stop(actx.currentTime + .36);
}
function ring(title, body, kind = 'a') {
  toast(`<b>${esc(title)}</b><br>${esc(body)}`, kind); beep(kind === 'r' ? 440 : 880); log(`<span class="am">ALERT</span> ${esc(title)}: ${esc(body)}`);
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body }); } catch (e) {}
}

// ======================= indicators =======================
function sma(a, n) { const out = Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) out[i] = s / n; } return out; }
function ema(a, n) { const out = Array(a.length).fill(null), k = 2 / (n + 1); let e = null, s = 0, c = 0;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; if (e == null) { s += v; c++; if (c === n) { e = s / n; out[i] = e; } } else { e = v * k + e * (1 - k); out[i] = e; } } return out; }
function rsi(a, n = 14) { const out = Array(a.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < a.length; i++) { const d = a[i] - a[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } } return out; }
function macd(a) { const e12 = ema(a, 12), e26 = ema(a, 26), m = a.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const sig = ema(m, 9); return { m, sig, h: m.map((v, i) => v != null && sig[i] != null ? v - sig[i] : null) }; }
function boll(a, n = 20, k = 2) { const mid = sma(a, n); const up = [], lo = [];
  for (let i = 0; i < a.length; i++) { if (mid[i] == null) { up.push(null); lo.push(null); continue; } let s = 0; for (let j = i - n + 1; j <= i; j++) s += (a[j] - mid[i]) ** 2; const sd = Math.sqrt(s / n); up.push(mid[i] + k * sd); lo.push(mid[i] - k * sd); } return { mid, up, lo }; }
function atr(bars, n = 14) { if (bars.length < 2) return null; const tr = bars.slice(1).map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - bars[i].c), Math.abs(b.l - bars[i].c)));
  if (tr.length < n) return tr.reduce((a, b) => a + b, 0) / tr.length; let v = tr.slice(0, n).reduce((a, b) => a + b, 0) / n; for (let i = n; i < tr.length; i++) v = (v * (n - 1) + tr[i]) / n; return v; }
function vwap(bars) { const out = []; let day = null, pv = 0, vv = 0;
  for (const b of bars) { const d = nyS(b.t).date; if (d !== day) { day = d; pv = 0; vv = 0; } const tp = (b.h + b.l + b.c) / 3; pv += tp * (b.v || 0); vv += b.v || 0; out.push(vv ? pv / vv : null); } return out; }
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ======================= charts =======================
const TFS = { '1D': ['1m', '1d'], '5D': ['5m', '5d'], '1M': ['30m', '1mo'], '3M': ['60m', '3mo'], '1Y': ['1d', '1y'], '5Y': ['1wk', '5y'] };
const IND = { ema9: ['EMA 9', '#5aa7ff'], sma20: ['SMA 20', '#b08cff'], sma50: ['SMA 50', '#ffd23f'], sma200: ['SMA 200', '#ff7ab6'], vwap: ['VWAP', '#ff7a3d'], bb: ['BB 20', '#6c7a8c'] };
const themeTok = (name, fallback) => (window.NAV && NAV.tok ? NAV.tok(name, fallback) : fallback);   // theme colours (tron.css tokens), else this page's own
const THEME_UP = themeTok('gain', '#4be3a0'), THEME_DN = themeTok('loss', '#ff5c8a');
let chart, cs, vs, rsiC, rsiS, macdC, mLine, mSig, mHist, ovs = {}, plines = [], gmtoff = 0, candleTimes = [];
function initCharts() {
  const LC = LightweightCharts;
  const base = { autoSize: true, layout: { background: { type: 'solid', color: 'transparent' }, textColor: themeTok('ch-text', '#a3b0c2'), fontFamily: 'JetBrains Mono', fontSize: 10 },
    grid: { vertLines: { color: themeTok('ch-grid', 'rgba(255,255,255,.035)') }, horzLines: { color: themeTok('ch-grid', 'rgba(255,255,255,.035)') } }, crosshair: { mode: LC.CrosshairMode.Normal },
    rightPriceScale: { borderColor: themeTok('ch-edge', 'rgba(255,255,255,.08)'), minimumWidth: 76 }, timeScale: { borderColor: themeTok('ch-edge', 'rgba(255,255,255,.08)'), timeVisible: true, secondsVisible: false, rightOffset: 4 } };
  chart = LC.createChart($('#chart'), base);
  cs = chart.addCandlestickSeries({ upColor: THEME_UP, downColor: THEME_DN, borderVisible: false, wickUpColor: THEME_UP, wickDownColor: THEME_DN });
  vs = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: .82, bottom: 0 } });
  for (const [k, [, col]] of Object.entries(IND)) {
    if (k === 'bb') { ovs.bbU = chart.addLineSeries({ color: col, lineWidth: 1, lineStyle: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      ovs.bbL = chart.addLineSeries({ color: col, lineWidth: 1, lineStyle: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false }); }
    else ovs[k] = chart.addLineSeries({ color: col, lineWidth: 1.5, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
  }
  const sub = { ...base, timeScale: { ...base.timeScale, visible: false }, handleScroll: false, handleScale: false };
  rsiC = LC.createChart($('#rsi'), sub); rsiS = rsiC.addLineSeries({ color: '#b08cff', lineWidth: 1.5, priceLineVisible: false });
  [70, 30].forEach(p => rsiS.createPriceLine({ price: p, color: 'rgba(255,255,255,.18)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false }));
  macdC = LC.createChart($('#macd'), sub);
  mHist = macdC.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
  mLine = macdC.addLineSeries({ color: themeTok('ch-line', '#5aa7ff'), lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
  mSig = macdC.addLineSeries({ color: '#ffd23f', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
  chart.timeScale().subscribeVisibleLogicalRangeChange(r => { if (r) { rsiC.timeScale().setVisibleLogicalRange(r); macdC.timeScale().setVisibleLogicalRange(r); } });
  chart.subscribeCrosshairMove(p => showOHLC(p?.seriesData?.get(cs)));
  chart.subscribeClick(p => {
    const m = $('#clickMenu'); if (!p.point) { m.style.display = 'none'; return; }
    const price = cs.coordinateToPrice(p.point.y); if (price == null) return;
    const v = roundC(price), last = Q(S.sym).price ?? v;
    m.innerHTML = `<div class="dim" style="padding:0 4px 4px">${S.sym} @ $${px(v)}</div>
      <button data-a="alert">🔔 Alert when price goes ${v >= last ? 'above' : 'below'} $${px(v)}</button>
      <button data-a="stop">⛔ Use as my stop</button><button data-a="level">↗ Entry: close above $${px(v)}</button><button data-a="x">Cancel</button>`;
    m.style.left = Math.min(p.point.x + 8, $('#chart').clientWidth - 260) + 'px'; m.style.top = (p.point.y + 8) + 'px'; m.style.display = 'flex';
    m.onclick = e => { const a = e.target.dataset.a; if (!a) return; m.style.display = 'none';
      if (a === 'alert') addAlert({ type: v >= last ? 'above' : 'below', sym: S.sym, val: v });
      if (a === 'stop') { $('#xStop').value = 'price'; $('#xStopV').value = v; runPipeline(); }
      if (a === 'level') { $('#eSetup').value = 'level'; $('#eLevel').value = v; runPipeline(); } };
  });
}
function showOHLC(d) {
  if (!d) { const b = S.tfBars.at(-1); if (!b) { $('#ohlc').innerHTML = ''; return; } d = { open: b.o, high: b.h, low: b.l, close: b.c }; }
  const c = d.close >= d.open ? 'up' : 'dn';
  $('#ohlc').innerHTML = `<span class="dim">O</span> <span class="${c}">${px(d.open)}</span> <span class="dim">H</span> <span class="${c}">${px(d.high)}</span> <span class="dim">L</span> <span class="${c}">${px(d.low)}</span> <span class="dim">C</span> <span class="${c}">${px(d.close)}</span>`;
}
const wsp = (t, v) => v == null || !isFinite(v) ? { time: t } : { time: t, value: v };
function setChart(bars, fit) {
  S.tfBars = bars; const intraday = !['1Y', '5Y'].includes(S.tf);
  chart.applyOptions({ timeScale: { timeVisible: intraday } });
  const T = bars.map(b => b.t + gmtoff); candleTimes = T;
  cs.setData(bars.map((b, i) => ({ time: T[i], open: b.o, high: b.h, low: b.l, close: b.c })));
  vs.setData(bars.map((b, i) => ({ time: T[i], value: b.v, color: b.c >= b.o ? 'rgba(61,220,132,.35)' : 'rgba(255,77,94,.35)' })));
  const c = bars.map(b => b.c);
  const data = { ema9: ema(c, 9), sma20: sma(c, 20), sma50: sma(c, 50), sma200: sma(c, 200), vwap: intraday ? vwap(bars) : c.map(() => null) };
  for (const k of ['ema9', 'sma20', 'sma50', 'sma200', 'vwap']) ovs[k].setData(S.ind[k] ? data[k].map((v, i) => wsp(T[i], v)) : []);
  const bb = boll(c); ovs.bbU.setData(S.ind.bb ? bb.up.map((v, i) => wsp(T[i], v)) : []); ovs.bbL.setData(S.ind.bb ? bb.lo.map((v, i) => wsp(T[i], v)) : []);
  rsiS.setData(rsi(c).map((v, i) => wsp(T[i], v)));
  const M = macd(c); mLine.setData(M.m.map((v, i) => wsp(T[i], v))); mSig.setData(M.sig.map((v, i) => wsp(T[i], v)));
  mHist.setData(M.h.map((v, i) => v == null ? { time: T[i] } : { time: T[i], value: v, color: v >= 0 ? 'rgba(61,220,132,.6)' : 'rgba(255,77,94,.6)' }));
  if (fit) chart.timeScale().fitContent();
  showOHLC(); drawLines(); drawMarkers(); renderLean();
}
function drawLines() {
  if (!cs) return; plines.forEach(l => cs.removePriceLine(l)); plines = [];
  const add = (price, color, title, style = 2) => plines.push(cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
  if (S.orb?.hi && ['1D', '5D'].includes(S.tf)) { add(S.orb.hi, '#ffd23f', 'OR high'); add(S.orb.lo, '#a77414', 'OR low'); }
  for (const t of S.trades.filter(t => t.status === 'open' && t.sym === S.sym)) { add(t.entry, '#5aa7ff', `IN ${t.qty}`, 0); add(t.stop, THEME_DN, 'STOP'); add(t.target, THEME_UP, 'TARGET'); }
  if (!S.trades.some(t => t.status === 'open' && t.sym === S.sym) && S.plan && !S.plan.error) { add(S.plan.stop, 'rgba(255,77,94,.5)', 'plan stop', 3); add(S.plan.target, 'rgba(61,220,132,.5)', 'plan target', 3); }
  for (const a of S.alerts.filter(a => a.sym === S.sym && !a.hit && (a.type === 'above' || a.type === 'below'))) add(+a.val, '#b08cff', `alert ${a.type}`);
}
function nearestBar(sec) { const x = sec + gmtoff; let lo = 0, hi = candleTimes.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (candleTimes[m] <= x) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? null : candleTimes[r]; }
function drawMarkers() {
  if (!cs || !candleTimes.length) return; const mk = [];
  for (const t of S.trades.filter(t => t.sym === S.sym)) {
    const a = nearestBar(t.entryT / 1000); if (a != null) mk.push({ time: a, position: 'belowBar', color: '#5aa7ff', shape: 'arrowUp', text: `IN ${t.qty}@${px(t.entry)}` });
    if (t.exitT) { const b = nearestBar(t.exitT / 1000); if (b != null) mk.push({ time: b, position: 'aboveBar', color: t.pnl >= 0 ? THEME_UP : THEME_DN, shape: 'arrowDown', text: `OUT ${sMoney(t.pnl)}` }); }
  }
  mk.sort((a, b) => a.time - b.time); cs.setMarkers(mk);
}
function liveCandle(price) {
  const b = S.tfBars.at(-1); if (!b || price == null || !market().open) return;
  b.c = price; b.h = Math.max(b.h, price); b.l = Math.min(b.l, price);
  cs.update({ time: b.t + gmtoff, open: b.o, high: b.h, low: b.l, close: b.c });
}


// ======================= chart lean: what the indicators add up to =======================
function leanOf(bars, intraday) {
  if (!bars || bars.length < 30) return null;
  const c = bars.map(b => b.c), L = c.length - 1, px0 = c[L], sig = [];
  const add = (name, w, v, text) => { if (v == null || !isFinite(v)) return; sig.push({ name, w, v: Math.max(-1, Math.min(1, v)), text }); };
  const e9 = ema(c, 9), s20 = sma(c, 20), s50 = sma(c, 50), s200 = sma(c, 200), r = rsi(c), M = macd(c), bb = boll(c);
  add('Price vs EMA 9', 1, Math.sign(px0 - e9[L]), `price ${px0 >= e9[L] ? 'above' : 'below'} the 9 EMA`);
  if (s20[L] != null) add('EMA 9 vs SMA 20', 1, Math.sign(e9[L] - s20[L]), `short average ${e9[L] >= s20[L] ? 'above' : 'below'} the 20`);
  if (s20[L - 5] != null) { const sl = (s20[L] - s20[L - 5]) / s20[L - 5] * 100; add('SMA 20 slope', 1, sl * (intraday ? 20 : 4), `20 average ${sl >= 0 ? 'rising' : 'falling'} (${sl >= 0 ? '+' : ''}${sl.toFixed(2)}% over 5 bars)`); }
  if (s50[L] != null) add('Price vs SMA 50', 1.5, Math.sign(px0 - s50[L]), `price ${px0 >= s50[L] ? 'above' : 'below'} the 50`);
  if (s200[L] != null && s50[L] != null) add('SMA 50 vs 200', 1.5, Math.sign(s50[L] - s200[L]), intraday ? `50 ${s50[L] >= s200[L] ? 'above' : 'below'} the 200 on this chart` : (s50[L] >= s200[L] ? '50 above the 200 (long-term uptrend)' : '50 below the 200 (long-term downtrend)'));
  if (r[L] != null) add('RSI 14', 1, (r[L] - 50) / 15, `RSI ${r[L].toFixed(0)}${r[L] > 70 ? ', overbought' : r[L] < 30 ? ', oversold' : r[L] > 55 ? ', firm' : r[L] < 45 ? ', weak' : ', neutral'}`);
  if (M.m[L] != null && M.sig[L] != null) add('MACD', 1, Math.sign(M.m[L] - M.sig[L]), `MACD ${M.m[L] >= M.sig[L] ? 'above' : 'below'} its signal line`);
  if (M.h[L] != null && M.h[L - 3] != null) add('MACD momentum', .5, Math.sign(M.h[L] - M.h[L - 3]), `momentum ${M.h[L] >= M.h[L - 3] ? 'building' : 'fading'}`);
  if (intraday) { const vw = vwap(bars), v = vw[L]; if (v) add('VWAP', 1.5, Math.sign(px0 - v), `price ${px0 >= v ? 'above' : 'below'} VWAP ${px(v)}`); }
  const w = bars.slice(-20), a = w.slice(0, 10), b = w.slice(10);
  const hh = Math.max(...b.map(x => x.h)) > Math.max(...a.map(x => x.h)), hl = Math.min(...b.map(x => x.l)) > Math.min(...a.map(x => x.l));
  add('Highs & lows', 1, hh && hl ? 1 : !hh && !hl ? -1 : 0, hh && hl ? 'higher highs and higher lows' : !hh && !hl ? 'lower highs and lower lows' : 'choppy: mixed highs and lows');
  let uv = 0, dv = 0; for (const x of w) (x.c >= x.o ? uv += x.v : dv += x.v);
  if (uv + dv > 0) add('Volume', .75, (uv - dv) / (uv + dv) * 2, `${Math.round(uv / (uv + dv) * 100)}% of recent volume on up bars`);
  if (bb.up[L] != null) { const pb = (px0 - bb.lo[L]) / (bb.up[L] - bb.lo[L]); add('Bollinger', .5, (pb - .5) * 2, `at ${Math.round(pb * 100)}% of the Bollinger band`); }
  const tw = sig.reduce((t, x) => t + x.w, 0), score = Math.round(sig.reduce((t, x) => t + x.w * x.v, 0) / tw * 100);
  const agree = sig.filter(x => Math.sign(x.v) === Math.sign(score) && x.v !== 0).length;
  const lo20 = Math.min(...w.map(x => x.l)), hi20 = Math.max(...w.map(x => x.h));
  const warn = r[L] > 70 ? 'RSI is overbought: moves this stretched often pause or pull back.' : r[L] < 30 ? 'RSI is oversold: moves this stretched often bounce or stall.' : null;
  return { score, sig, agree, n: sig.length, rsi: r[L], levels: { hi20, lo20, s50: s50[L], s200: s200[L], vwap: intraday ? vwap(bars)[L] : null, e9: e9[L] }, warn, price: px0 };
}
const leanWord = s => s >= 40 ? 'Leaning bullish · strong' : s >= 15 ? 'Leaning bullish' : s > -15 ? 'Mixed · no clear lean' : s > -40 ? 'Leaning bearish' : 'Leaning bearish · strong';
const leanCls = s => s >= 15 ? 'up' : s <= -15 ? 'dn' : 'am';
let lastLean = { sym: null, word: null };
function renderLean() {
  if (!$('#leanCard')) return;
  const intra = !['1Y', '5Y'].includes(S.tf), L = leanOf(S.tfBars, intra);
  $('#leanSym').textContent = `${S.sym} · ${S.tf} chart`;
  if (!L) { $('#leanLabel').textContent = 'Not enough bars yet'; $('#leanLabel').className = 'lean-label dim'; $('#leanWhy').innerHTML = ''; $('#leanLevels').innerHTML = ''; $('#leanTfs').innerHTML = ''; return; }
  const word = leanWord(L.score);
  $('#leanLabel').textContent = word; $('#leanLabel').className = 'lean-label ' + leanCls(L.score);
  $('#leanSub').innerHTML = `score <b class="${leanCls(L.score)}">${L.score > 0 ? '+' : ''}${L.score}</b> of ±100 · ${L.agree} of ${L.n} signals agree · ${L.agree / L.n >= .7 ? 'clear picture' : L.agree / L.n >= .5 ? 'some disagreement' : 'signals split'}`;
  $('#leanMark').style.left = (50 + L.score / 2) + '%';
  const tf = [[`${S.tf} chart`, L], ['Today · 5m', leanOf(S.bars5, true)], ['Daily · 1y', leanOf(S.daily, false)]];
  $('#leanTfs').innerHTML = tf.map(([n, x]) => `<div><span>${n}</span><b class="${x ? leanCls(x.score) : 'dim'}">${x ? (x.score >= 15 ? '▲ ' : x.score <= -15 ? '▼ ' : '• ') + (x.score > 0 ? '+' : '') + x.score : '—'}</b></div>`).join('');
  $('#leanWhy').innerHTML = [...L.sig].sort((a, b) => Math.abs(b.v * b.w) - Math.abs(a.v * a.w)).map(x => `<div><i class="${x.v > .15 ? 'up' : x.v < -.15 ? 'dn' : 'dim'}">${x.v > .15 ? '▲' : x.v < -.15 ? '▼' : '•'}</i><span>${esc(x.text)}</span><em>${x.name}</em></div>`).join('');
  const lv = L.levels, p = L.price, rows = [['Recent high (20 bars)', lv.hi20], ['VWAP', lv.vwap], ['9 EMA', lv.e9], ['50 average', lv.s50], ['200 average', lv.s200], ['Recent low (20 bars)', lv.lo20]]
    .filter(r => r[1] != null && isFinite(r[1])).sort((a, b) => b[1] - a[1]);
  $('#leanLevels').innerHTML = rows.map(([n, v]) => `<div><i class="${v >= p ? 'dn' : 'up'}">${v >= p ? '↑' : '↓'}</i><span>${n}</span><em>${px(v)} · ${pct((v - p) / p * 100)}</em></div>`).join('');
  $('#leanWarn').innerHTML = L.warn ? `<span class="tag a" style="white-space:normal">${esc(L.warn)}</span>` : '';
  $('#leanUpd').textContent = `updated ${ny().hm} ET · refreshes with prices`;
  if (lastLean.sym === S.sym + S.tf && lastLean.word && lastLean.word !== word) { toast(`<b>${S.sym} ${S.tf} chart lean changed</b><br>${esc(lastLean.word)} → <span class="${leanCls(L.score)}">${esc(word)}</span>`, L.score >= 15 ? 'g' : L.score <= -15 ? 'r' : 'a'); log(`chart lean ${S.sym} ${S.tf}: ${esc(lastLean.word)} → ${esc(word)}`); }
  lastLean = { sym: S.sym + S.tf, word };
}

// ======================= symbol loading =======================
let loadSeq = 0;
async function loadSymbol(sym, opts = {}) {
  sym = sym.toUpperCase(); if (!SYMRE.test(sym)) return;
  const seq = ++loadSeq; S.sym = sym; LS.set('sym', sym);
  S.plan = S.size = S.risk = S.tm = S.orb = null; S.bars5 = []; S.daily = [];
  $('#planSym').textContent = sym; $('#newsSym').textContent = sym; $('#alSym').value = sym; $('#xEntry').value = ''; $('#tmMsg').innerHTML = '';
  $('#tmDetail').innerHTML = 'Run the Time Machine from the plan panel to see the full result here.'; clearCanvas($('#tmFan'));
  renderWatch(); renderStar();
  try {
    const [tfR, d5, day] = await Promise.all([api.chart(sym, ...TFS[S.tf]), api.chart(sym, '5m', '1d'), api.chart(sym, '1d', '1y')]);
    if (seq !== loadSeq) return;
    S.meta = d5.meta; gmtoff = d5.meta.gmtoffset || 0; S.bars5 = d5.bars; S.daily = day.bars;
    const q = Q(sym); q.price = d5.meta.regularMarketPrice; q.prev = d5.meta.chartPreviousClose ?? d5.meta.previousClose;
    setChart(tfR.bars, true); renderHeader(); runPipeline();
    log(`loaded <span class="bl">${sym}</span> · ${esc(d5.meta.longName || d5.meta.shortName || '')}`);
  } catch (e) { toast(`Couldn't load ${esc(sym)}: ${esc(e.message)}`, 'r'); log(`<span class="dn">load error</span> ${esc(sym)} ${esc(e.message)}`); }
  loadNews(sym); recLoad(sym);
}
async function reloadTF(fit) {
  try { const r = await api.chart(S.sym, ...TFS[S.tf]); setChart(r.bars, fit); } catch (e) { log(`<span class="dn">chart error</span> ${esc(e.message)}`); }
}
async function refreshActive() {
  const sym = S.sym;
  try {
    const d5 = await api.chart(sym, '5m', '1d'); if (sym !== S.sym) return;
    S.meta = d5.meta; S.bars5 = d5.bars; const q = Q(sym); q.price = d5.meta.regularMarketPrice; q.prev = d5.meta.chartPreviousClose ?? q.prev;
    liveCandle(q.price); renderHeader(); runPipeline(); onPrice(sym, q.price); renderLean();
  } catch (e) {}
}
function renderHeader() {
  const m = S.meta, q = Q(S.sym); if (!m) return;
  $('#sName').textContent = S.sym; $('#sSub').textContent = `${m.longName || m.shortName || ''} · ${m.fullExchangeName || ''} · ${m.currency || ''}`;
  $('#sPx').textContent = '$' + px(q.price);
  const ch = q.price - q.prev; $('#sChg').innerHTML = `<span class="${ud(ch)}">${sMoney(ch)} (${pct(ch / q.prev * 100)})</span>`;
  $('#sTime').textContent = m.regularMarketTime ? 'as of ' + ny(new Date(m.regularMarketTime * 1000)).hm + ' ET · delayed' : '';
  const d = S.daily, c = d.map(b => b.c), last = c.length - 1;
  const s20 = sma(c, 20)[last], s50 = sma(c, 50)[last], s200 = sma(c, 200)[last], r14 = rsi(c)[last], a14 = atr(d.slice(-60));
  const av20 = d.length > 20 ? d.slice(-21, -1).reduce((a, b) => a + b.v, 0) / 20 : null;
  const hi52 = d.length ? Math.max(...d.map(b => b.h)) : m.fiftyTwoWeekHigh, lo52 = d.length ? Math.min(...d.map(b => b.l)) : m.fiftyTwoWeekLow;
  const vsMA = (v, n) => v == null ? '—' : `<span class="${ud(q.price - v)}">${q.price >= v ? 'above' : 'below'}</span> <span class="dim">${px(v)}</span>`;
  const open = S.bars5[0]?.o;
  const kv = [
    ['Prev close', px(q.prev)], ['Open', open ? `${px(open)} <span class="${ud(open - q.prev)}">${pct((open - q.prev) / q.prev * 100)} gap</span>` : '—'],
    ['Day range', `${px(m.regularMarketDayLow)} – ${px(m.regularMarketDayHigh)}`], ['52w range', `${px(lo52)} – ${px(hi52)}`],
    ['Volume', `${vol(m.regularMarketVolume)}${av20 ? ` <span class="dim">${(m.regularMarketVolume / av20).toFixed(2)}× avg</span>` : ''}`],
    ['ATR 14 (daily)', a14 ? `${px(a14)} <span class="dim">${(a14 / q.price * 100).toFixed(2)}%</span>` : '—'],
    ['RSI 14 (daily)', r14 == null ? '—' : `<span class="${r14 > 70 ? 'dn' : r14 < 30 ? 'up' : ''}">${r14.toFixed(1)}</span> <span class="dim">${r14 > 70 ? 'overbought' : r14 < 30 ? 'oversold' : 'neutral'}</span>`],
    ['vs SMA 20', vsMA(s20)], ['vs SMA 50', vsMA(s50)], ['vs SMA 200', vsMA(s200)],
    ['From 52w high', hi52 ? pct((q.price - hi52) / hi52 * 100) : '—'], ['Opening range', S.orb?.hi ? `${px(S.orb.lo)} – ${px(S.orb.hi)}` : '—'],
  ];
  $('#kv').innerHTML = kv.map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
}

// ======================= quotes engine =======================
const STRIP = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq 100'], ['DIA', 'Dow'], ['IWM', 'Russell 2000'], ['^VIX', 'VIX'], ['^TNX', '10Y yield'], ['GC=F', 'Gold'], ['CL=F', 'Crude oil'], ['BTC-USD', 'Bitcoin']];
function tracked() {
  return [...new Set([...STRIP.map(s => s[0]), ...S.watch, ...S.trades.filter(t => t.status === 'open').map(t => t.sym),
    ...S.alerts.filter(a => a.sym && !a.hit).map(a => a.sym)])];
}
async function pollQuotes() {
  const syms = tracked();
  for (let i = 0; i < syms.length; i += 20) {
    try {
      const j = await api.spark(syms.slice(i, i + 20));
      for (const [k, d] of Object.entries(j || {})) {
        const cl = (d.close || []).filter(x => x != null); if (!cl.length) continue;
        const q = Q(k); if (k !== S.sym || q.price == null) q.price = cl.at(-1);
        q.prev = d.chartPreviousClose ?? d.previousClose ?? q.prev; q.spark = cl;
        onPrice(k, q.price);
      }
    } catch (e) {}
  }
  renderStrip(); renderWatch(); renderBoard(); renderAccount();
}
function onPrice(sym, price) {
  if (price == null) return;
  // bracket orders at the paper "broker": stop first, then target
  for (const t of S.trades.filter(t => t.status === 'open' && t.sym === sym)) {
    if (price <= t.stop) closeTrade(t, price, 'stop', 'Stop hit');
    else if (price >= t.target) closeTrade(t, t.target, 'target', 'Target hit');
  }
  checkPriceAlerts(sym, price);
}
function spark(cv, data, color) {
  const r = devicePixelRatio || 1, w = 56, h = 18; cv.width = w * r; cv.height = h * r; const x = cv.getContext('2d'); x.scale(r, r);
  if (!data || data.length < 2) return; const lo = Math.min(...data), hi = Math.max(...data);
  x.beginPath(); data.forEach((v, i) => { const X = i / (data.length - 1) * w, Y = h - 1 - (v - lo) / (hi - lo || 1) * (h - 2); i ? x.lineTo(X, Y) : x.moveTo(X, Y); });
  x.strokeStyle = color; x.lineWidth = 1.2; x.stroke();
}
function renderStrip() {
  $('#strip').innerHTML = STRIP.map(([s, n]) => { const q = S.q[s] || {}, ch = q.price != null && q.prev ? (q.price - q.prev) / q.prev * 100 : null;
    return `<div class="card" data-s="${esc(s)}"><span class="lbl">${n}</span><b>${s === '^TNX' ? nf(q.price, 3) + '%' : px(q.price)}</b><span class="${ch == null ? 'dim' : ud(ch)}">${pct(ch)}</span></div>`; }).join('');
}
function renderWatch() {
  $('#wl').innerHTML = S.watch.map(s => { const q = S.q[s] || {}, ch = q.price != null && q.prev ? (q.price - q.prev) / q.prev * 100 : null;
    return `<tr class="click ${s === S.sym ? 'sel' : ''}" data-s="${esc(s)}"><td><b>${esc(s)}</b></td><td><canvas data-sp="${esc(s)}"></canvas></td><td>${px(q.price)}</td><td class="${ch == null ? 'dim' : ud(ch)}">${pct(ch)}</td><td><span class="x" data-rm="${esc(s)}">✕</span></td></tr>`; }).join('');
  $$('#wl canvas').forEach(c => { const q = S.q[c.dataset.sp] || {}; spark(c, q.spark, q.price >= q.prev ? THEME_UP : THEME_DN); });
}
function renderStar() { $('#btnStar').textContent = S.watch.includes(S.sym) ? '★ Watching' : '☆ Watch'; }

// ======================= 1 · entry timer =======================
function orbEval(bars, setup, level) {
  const n = ny(), now = Date.now() / 1000;
  if (!bars.length) return { status: 'nodata', msg: 'No 5-minute bars yet for this session.' };
  const day = nyS(bars[0].t).date, today = day === n.date, sess = session(day, nyS(bars[0].t).wd) || { close: 960 };
  if (today && n.min < 570) return { status: 'notopen', msg: 'Not open yet. The opening range forms 9:30–9:45 ET.' };
  const done = b => !today || (b.t + 300) <= now;
  const rb = bars.filter(b => { const m = nyS(b.t).min; return m >= 570 && m < 585; });
  const last = [...bars].reverse().find(done);
  if (rb.length < 3 || !rb.every(done)) return { status: 'forming', day, today, msg: `Opening range still forming (${rb.filter(done).length} of 3 bars closed).` };
  const hi = Math.max(...rb.map(b => b.h)), lo = Math.min(...rb.map(b => b.l));
  const lvl = setup === 'level' ? level : hi;
  const cutoff = (hm2min(S.cfg.no_entries_after) ?? (sess.close - 30)) - (sess.close === 780 ? 180 : 0);
  const out = { day, today, hi, lo, level: lvl, last };
  if (setup === 'level' && !(lvl > 0)) return { ...out, status: 'nolevel', msg: 'Give a level to watch (or click the chart).' };
  for (const b of bars) {
    const m = nyS(b.t).min; if (m < 585 || !done(b)) continue;
    if (m + 5 > cutoff) break;
    if (b.c > lvl) return { ...out, status: 'triggered', trig: { t: b.t + 300, price: b.c, bar: b, barIdx: (m - 570) / 5 } };
  }
  const lastEnd = last ? nyS(last.t).min + 5 : 0;
  if (!today || lastEnd >= cutoff || n.min >= cutoff) return { ...out, status: 'expired' };
  return { ...out, status: 'waiting' };
}
function entryText(o) {
  const tag = o.today === false ? ' (last session)' : '';
  switch (o.status) {
    case 'triggered': return `<span class="up"><b>TRIGGERED</b></span>${tag} ${min2hm(nyS(o.trig.t).min)} ET at <b>$${px(o.trig.price)}</b>: the ${min2hm(nyS(o.trig.bar.t).min)} bar closed above $${px(o.level)} (${pct((o.trig.price - o.level) / o.level * 100)}).\nRange ${px(o.lo)} – ${px(o.hi)}. This is a signal, not an order. Nothing was placed.`;
    case 'waiting': return `<span class="am"><b>WAITING</b></span> last close $${px(o.last?.c)} is ${sMoney(o.last?.c - o.level)} from $${px(o.level)} (${pct((o.last?.c - o.level) / o.level * 100)}).\nOnly a CLOSED 5-minute bar above it counts. Range ${px(o.lo)} – ${px(o.hi)}.`;
    case 'expired': return `<span class="dim"><b>EXPIRED</b></span>${tag} no 5-minute close above $${px(o.level)} before ${S.cfg.no_entries_after} ET. Range ${px(o.lo)} – ${px(o.hi)}.`;
    default: return o.msg || '—';
  }
}

// ======================= pipeline: entry → exit → size → risk → ticket =======================
function runPipeline() {
  const setup = $('#eSetup').value, level = +$('#eLevel').value;
  S.orb = setup === 'now' ? orbEval(S.bars5, 'orb') : orbEval(S.bars5, setup, level);
  $('#e1s').textContent = setup === 'orb' ? 'opening-range breakout' : setup === 'level' ? 'close above a level' : 'at current price';
  $('#entryMsg').innerHTML = setup === 'now' ? `Entry at the current delayed price, $${px(Q(S.sym).price)}. No setup check: you decide.` : entryText(S.orb);
  S.plan = makePlan(setup); S.size = S.plan.error ? null : sizeIt(S.plan); S.risk = S.size && !S.size.refuse ? riskCheck(S.plan, S.size) : null;
  renderPlan(); drawLines(); renderHeader();
}
function makePlan(setup) {
  const live = Q(S.sym).price, o = S.orb || {};
  let entry = +$('#xEntry').value || (setup !== 'now' && o.status === 'triggered' ? o.trig.price : null) || (setup === 'now' ? live : null);
  const R = +$('#xR').value, rule = $('#xStop').value, rv = +$('#xStopV').value;
  if (!entry) return { error: setup === 'level' ? 'Waiting for a close above your level. Type an entry price to plan ahead.' : 'No entry yet. Wait for the trigger, or type an entry price to plan ahead.' };
  let stop, how;
  if (rule === 'or-mid' || rule === 'or-low') {
    if (!o.hi) return { error: 'No opening range yet for this stop rule. Pick ATR, percent or your price.' };
    stop = floorC(rule === 'or-mid' ? (o.hi + o.lo) / 2 : o.lo); how = rule === 'or-mid' ? `opening-range midpoint (${px(o.hi)} + ${px(o.lo)}) / 2` : 'opening-range low';
  } else if (rule === 'atr') {
    const k = rv || 1.5, upto = o.trig ? S.bars5.filter(b => b.t <= o.trig.bar.t) : S.bars5, a = atr(upto.slice(-15));
    if (!a) return { error: 'Not enough bars for an ATR stop yet.' };
    stop = floorC(entry - k * a); how = `${k} × 5-min ATR (${px(a)})`;
  } else if (rule === 'pct') { const p = rv || 1; stop = floorC(entry * (1 - p / 100)); how = `${p}% under the entry`; }
  else { if (!(rv > 0)) return { error: 'Type your stop price in "Stop value" (or click the chart).' }; stop = floorC(rv); how = 'your price'; }
  const risk = roundC(entry - stop);
  if (stop >= entry) return { error: `Stop $${px(stop)} is at or above the entry $${px(entry)}. A long's stop goes below the entry.` };
  if (risk < entry * .0005) return { error: `Risk $${px(risk)} is under 0.05% of the price: too tight to survive the spread.` };
  const target = roundC(entry + R * risk), n = ny(), flat = ruleMin('flat_by', n.date);
  if (o.today && o.trig && flat != null && nyS(o.trig.t).min >= flat && !+$('#xEntry').value) return { error: `The entry is at or after your flat-by time (${S.cfg.flat_by}).` };
  return { sym: S.sym, setup, entry, entryT: setup !== 'now' && o.trig && !+$('#xEntry').value ? o.trig.t : null, stop, how, target, R, risk, or: o.hi ? { hi: o.hi, lo: o.lo } : null, date: o.day || n.date };
}
function sizeIt(p) {
  const c = S.cfg, q = Q(p.sym), live = q.price;
  const entry = Math.max(p.entry, live || 0);                 // a run-up since the plan means more risk, never less
  const rps = roundC(entry - p.stop);
  if (rps <= 0) return { refuse: `The price ($${px(live)}) is already at or below the stop.` };
  const lim = [['max loss', Math.floor(c.max_loss_per_trade_usd / rps), `$${nf(c.max_loss_per_trade_usd, 0)} / ${px(rps)}`],
    ['position cap', Math.floor(c.budget * c.max_position_pct / 100 / entry), `${c.max_position_pct}% of $${nf(c.budget, 0)}`],
    ['max order', Math.floor(c.max_order_usd / entry), `$${nf(c.max_order_usd, 0)}`],
    ['cash', Math.floor(Math.min(c.budget * (1 - c.cash_buffer_pct / 100), S.cash) / entry), `cash after ${c.cash_buffer_pct}% buffer`]];
  const qty = Math.max(0, Math.min(...lim.map(l => l[1]))), dec = lim.find(l => l[1] === qty)[0];
  const rr = (p.target - entry) / rps, cost = qty * entry, maxLoss = qty * rps;
  const blocked = c.blocked.split(/[\s,]+/).filter(Boolean).map(s => s.toUpperCase());
  let refuse = null;
  if (blocked.includes(p.sym)) refuse = `${p.sym} is on your blocked list.`;
  else if (qty < 1) refuse = `Zero shares fit. One share risks $${px(rps)}, over a limit (${dec}).`;
  else if (cost < c.min_order_usd) refuse = `$${nf(cost)} is under your $${c.min_order_usd} minimum order.`;
  else if (p.target <= entry) refuse = 'The price is already at or past the target: the move already happened.';
  else if (rr < c.min_reward_risk) refuse = `Reward:risk is ${rr.toFixed(2)} at today's price, under your ${c.min_reward_risk} minimum.`;
  return { entry, rps, lim, qty, dec, rr, cost, maxLoss, refuse };
}
function todays() { const d = ny().date; return S.trades.filter(t => t.date === d); }
function riskCheck(p, z) {
  const c = S.cfg, mk = market(), n = mk.n, ch = [], T = todays();
  const add = (name, ok, text) => ch.push({ name, ok, text });
  const openVal = S.trades.filter(t => t.status === 'open' && t.sym === p.sym).reduce((a, t) => a + t.qty * (Q(t.sym).price ?? t.entry), 0);
  add('format', Number.isInteger(z.qty) && z.qty >= 1, `${z.qty} whole shares, bracket: stop ${px(p.stop)}, target ${px(p.target)}`);
  add('size', z.cost >= c.min_order_usd && z.cost <= c.max_order_usd, `order $${nf(z.cost)} (min $${c.min_order_usd}, max $${nf(c.max_order_usd, 0)})`);
  const posPct = (openVal + z.cost) / c.budget * 100; add('position', posPct <= c.max_position_pct, `${posPct.toFixed(1)}% of the account (max ${c.max_position_pct}%)`);
  const after = S.cash - z.cost, buf = c.budget * c.cash_buffer_pct / 100; add('cash', after >= buf, `cash after $${nf(after)} (keep $${nf(buf)})`);
  add('stop', !c.require_stop || (p.stop > 0 && p.stop < z.entry), `stop $${px(p.stop)} below entry $${px(z.entry)}`);
  add('loss', z.maxLoss <= c.max_loss_per_trade_usd + 1e-9, `max loss $${nf(z.maxLoss)} at the stop (limit $${c.max_loss_per_trade_usd})`);
  add('reward:risk', z.rr >= c.min_reward_risk - 1e-9, `${z.rr.toFixed(2)} (min ${c.min_reward_risk})`);
  const used = T.reduce((a, t) => a + t.maxLoss, 0); add('daily loss', used + z.maxLoss <= c.max_daily_loss_usd + 1e-9, `$${nf(used)} used + $${nf(z.maxLoss)} of $${c.max_daily_loss_usd} today`);
  add('trades', T.length < c.max_trades_per_day, `${T.length} of ${c.max_trades_per_day} trades today`);
  const b = ruleMin('no_entries_before', n.date), a = ruleMin('no_entries_after', n.date);
  if (b == null && a == null) add('window', true, 'entry window switched off in Rules');
  else add('window', mk.open && (b == null || n.min >= b) && (a == null || n.min <= a), mk.open ? `${n.hm} ET (window ${S.cfg.no_entries_before}–${S.cfg.no_entries_after})` : `market is closed (${mk.label.toLowerCase()})`);
  add('duplicate', !S.trades.some(t => t.status === 'open' && t.sym === p.sym) && !T.some(t => t.sym === p.sym), T.some(t => t.sym === p.sym) ? `${p.sym} already traded today` : 'no other ' + p.sym + ' trade today');
  return { pass: ch.every(x => x.ok), ch };
}
function renderPlan() {
  const p = S.plan, z = S.size, r = S.risk;
  if (p?.error) { $('#exitMsg').innerHTML = `<span class="am">${esc(p.error)}</span>`; }
  else { $('#exitMsg').innerHTML = `Entry   <b>$${px(p.entry)}</b>${p.entryT ? ' at ' + min2hm(nyS(p.entryT).min) + ' ET' : ''}\nStop    <b class="dn">$${px(p.stop)}</b>  ${esc(p.how)}\nTarget  <b class="up">$${px(p.target)}</b>  ${p.R}R\nRisk    $${px(p.risk)} a share (${(p.risk / p.entry * 100).toFixed(2)}%)\nFlat by ${S.cfg.flat_by} ET, win or lose. A stop is a plan, not a guarantee.`; }
  if (!z) $('#sizeMsg').innerHTML = '—';
  else if (z.refuse && !z.lim) $('#sizeMsg').innerHTML = `<span class="dn">${esc(z.refuse)}</span>`;
  else $('#sizeMsg').innerHTML = z.lim.map(l => `${l[0] === z.dec ? '<b class="am">' : '<span class="dim">'}${l[0].padEnd(13)} ${String(l[1]).padStart(5)} sh  ${esc(l[2])}${l[0] === z.dec ? ' ← decides it</b>' : '</span>'}`).join('\n') +
    `\n\n<b>${z.qty} shares</b> at ~$${px(z.entry)} = $${nf(z.cost)} · max loss <b>$${nf(z.maxLoss)}</b> at the stop · reward:risk ${z.rr.toFixed(2)}` + (z.refuse ? `\n<span class="dn">Refused: ${esc(z.refuse)}</span>` : '');
  if (!r) { $('#riskOut').innerHTML = '—'; $('#riskVerdict').innerHTML = ''; }
  else { $('#riskVerdict').innerHTML = r.pass ? '<span class="up">PASS</span>' : '<span class="dn">BLOCK</span>';
    $('#riskOut').innerHTML = r.ch.map(x => `<div class="chk"><b class="${x.ok ? 'up' : 'dn'}">${x.ok ? 'ok' : 'BLOCK'}</b><span><span class="mid">${x.name}</span> · ${esc(x.text)}</span></div>`).join(''); }
  const ok = p && !p.error && z && !z.refuse && r?.pass;
  $('#ticket').textContent = ok ? ticketText(p, z) : !p || p.error ? 'No ticket yet: finish the plan first.' : z?.refuse ? 'No ticket: sizing refused it.' : 'No ticket: the risk check blocked it. Fix the reason above (fewer shares, a closer stop, wait for the window, or skip the trade).';
  $('#btnPlace').disabled = !ok;
  window.onPlanRendered?.(ok);
}
function ticketText(p, z) {
  return `PAPER ORDER · this page only
  BUY ${z.qty} ${p.sym}, market, good for today
  stop-loss   ${px(p.stop)}
  take-profit ${px(p.target)}
  max loss about $${nf(z.maxLoss)} if the stop fills at ${px(p.stop)}
  (it can fill worse in a fast market)
  why: ${p.setup === 'orb' ? 'opening-range breakout' : p.setup === 'level' ? 'close above ' + px(p.entry) : 'manual entry'} on ${p.sym}, ${z.qty} shares, bound by ${z.dec}
  risk check: PASS`;
}
function placePaper() {
  const p = S.plan, z = S.size; if (!p || !z || !S.risk?.pass) return;
  const fill = Q(p.sym).price; if (!fill) return toast('No price to fill at.', 'r');
  if (fill <= p.stop) return toast('The price is already at the stop. Not placed.', 'r');
  const rps = fill - p.stop;
  const t = { id: uid(), date: ny().date, sym: p.sym, qty: z.qty, entry: fill, entryT: Date.now(), planEntry: p.entry, stop: p.stop, target: p.target, R: p.R,
    rps, maxLoss: z.qty * rps, setup: p.setup, how: p.how, status: 'open' };
  S.trades.push(t); S.cash -= t.qty * fill; save.trades(); save.cash();
  toast(`<b>Filled (paper)</b> BUY ${t.qty} ${t.sym} @ $${px(fill)}<br>stop ${px(t.stop)} · target ${px(t.target)}`, 'g'); beep(660);
  log(`<span class="up">IN</span> BUY ${t.qty} ${t.sym} @ $${px(fill)} · stop ${px(t.stop)} · target ${px(t.target)} · max loss $${nf(t.maxLoss)}`);
  runPipeline(); renderBoard(); renderJournal(); renderAccount(); drawMarkers();
}
function closeTrade(t, price, reason, why) {
  if (t.status !== 'open') return;
  t.status = 'closed'; t.exit = price; t.exitT = Date.now(); t.reason = reason; t.pnl = (price - t.entry) * t.qty; t.r = (price - t.entry) / t.rps;
  S.cash += t.qty * price; save.trades(); save.cash();
  ring(`${why || 'Closed'}: ${t.sym}`, `SELL ${t.qty} @ $${px(price)} · ${sMoney(t.pnl)} (${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R)`, t.pnl >= 0 ? 'g' : 'r');
  log(`<span class="dn">OUT</span> SELL ${t.qty} ${t.sym} @ $${px(price)} · ${reason} · <span class="${ud(t.pnl)}">${sMoney(t.pnl)}</span>`);
  renderBoard(); renderJournal(); renderAccount(); if (t.sym === S.sym) runPipeline(); drawMarkers();
}

// ======================= 3 · Time Machine =======================
async function runTM() {
  const p = S.plan; if (!p || p.error) return toast('Make a plan first (steps 1 and 2).', 'a');
  $('#btnTM').disabled = true; $('#tmMsg').innerHTML = '<span class="dim">Fetching 60 days of 5-minute bars…</span>';
  try {
    const { bars } = await api.chart(p.sym, '5m', '60d');
    const byDay = new Map();
    for (const b of bars) { const z = nyS(b.t); if (z.min < 570 || z.min >= 960 || (z.min - 570) % 5) continue; (byDay.get(z.date) || byDay.set(z.date, []).get(z.date)).push(b); }
    const sessions = [...byDay.entries()].filter(([d, bs]) => d < p.date && bs.length === 78).map(([d, bs]) => ({ d, bs: bs.sort((a, b) => a.t - b.t) }));
    if (sessions.length < 20) throw new Error(`Only ${sessions.length} full sessions in the data; it needs 20.`);
    const n = ny(), flat = (hm2min(S.cfg.flat_by) ?? 960);
    const endIdx = Math.min(78, Math.floor((flat - 570) / 5));        // bars that close by flat-by
    let startIdx;
    if (p.entryT) startIdx = (nyS(p.entryT - 300).min - 570) / 5 + 1;
    else startIdx = p.date === n.date && n.min >= 570 ? Math.floor((n.min - 570) / 5) + 1 : 3;
    if (startIdx >= endIdx) throw new Error('No bars left in the session after the entry.');
    const pool = sessions.map(s => s.bs.map((b, i) => i ? { h: b.h / s.bs[i - 1].c, l: b.l / s.bs[i - 1].c, c: b.c / s.bs[i - 1].c } : null));
    const rnd = mulberry32(19), N = 10000, steps = endIdx - startIdx, paths = Array.from({ length: steps + 1 }, () => new Float64Array(N));
    let tgt = 0, stp = 0, nei = 0, green = 0, rSum = 0; const samples = [];
    for (let k = 0; k < N; k++) {
      let pr = p.entry, out = null; paths[0][k] = pr; const keep = k < 60 ? [pr] : null;
      for (let s = 0; s < steps; s++) {
        const i = startIdx + s, j = Math.max(1, Math.min(77, i + Math.floor(rnd() * 5) - 2)), r = pool[Math.floor(rnd() * pool.length)][j];
        const h = pr * r.h, l = pr * r.l; pr = pr * r.c;
        if (!out) { if (l <= p.stop) out = 'stop'; else if (h >= p.target) out = 'target'; }
        paths[s + 1][k] = pr; keep?.push(pr);
      }
      if (out === 'target') { tgt++; green++; rSum += p.R; } else if (out === 'stop') { stp++; rSum -= 1; }
      else { nei++; const R = (pr - p.entry) / p.risk; rSum += R; if (pr > p.entry) green++; }
      if (keep) samples.push(keep);
    }
    const pctl = (arr, q) => { const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; };
    const bands = paths.map(a => [.05, .25, .5, .75, .95].map(q => pctl(a, q)));
    const fin = bands.at(-1);
    // history: the same rule on each past session
    let fired = 0, hT = 0, hS = 0, hN = 0, hR = 0;
    const hist = p.setup === 'orb' && ['or-mid', 'or-low', 'atr', 'pct', 'price'].includes($('#xStop').value);
    if (hist) for (const s of sessions) {
      const bs = s.bs, hi = Math.max(bs[0].h, bs[1].h, bs[2].h), lo = Math.min(bs[0].l, bs[1].l, bs[2].l), cut = (hm2min(S.cfg.no_entries_after) ?? 930);
      let ti = -1; for (let i = 3; i < 78; i++) { if (570 + i * 5 + 5 > cut) break; if (bs[i].c > hi) { ti = i; break; } }
      if (ti < 0 || ti + 1 >= endIdx) continue; fired++;
      const e = bs[ti].c, rule = $('#xStop').value, rv = +$('#xStopV').value;
      const st = rule === 'or-mid' ? floorC((hi + lo) / 2) : rule === 'or-low' ? floorC(lo) : rule === 'atr' ? floorC(e - (rv || 1.5) * atr(bs.slice(Math.max(0, ti - 14), ti + 1))) : rule === 'pct' ? floorC(e * (1 - (rv || 1) / 100)) : floorC(e * (1 - p.risk / p.entry));
      const rk = e - st; if (rk <= 0) { fired--; continue; } const tg = roundC(e + p.R * rk); let res = null;
      for (let i = ti + 1; i < endIdx; i++) { if (bs[i].l <= st) { res = 'stop'; break; } if (bs[i].h >= tg) { res = 'target'; break; } }
      if (res === 'target') { hT++; hR += p.R; } else if (res === 'stop') { hS++; hR -= 1; } else { hN++; hR += (bs[endIdx - 1].c - e) / rk; }
    }
    const hits = tgt + stp, be = 1 / (1 + p.R), share = hits ? tgt / hits : 0, diff = (share - be) * 100;
    let verdict = !hits ? 'No replay reached the stop or the target.' : Math.abs(diff) < 5 ? (p.R === 1 ? 'Close to a coin flip' : 'Close to break-even') :
      `${Math.abs(diff) < 15 ? 'Leans' : 'Strongly'} toward the ${diff > 0 ? 'target' : 'stop'}`;
    verdict += hits ? `: target first ${(tgt / N * 100).toFixed(1)}% vs stop first ${(stp / N * 100).toFixed(1)}% (it needs ${(be * 100).toFixed(0)}% of the replays that hit a side, and got ${(share * 100).toFixed(0)}%).` : '';
    const lines = [];
    if (nei / N > .4) lines.push(`${(nei / N * 100).toFixed(1)}% of the replays hit neither by ${S.cfg.flat_by}; the price then decides those.`);
    const avgR = rSum / N; if (hits && Math.sign(avgR) !== Math.sign(diff) && Math.abs(diff) >= 5) lines.push(`Average R is ${avgR >= 0 ? '+' : ''}${avgR.toFixed(3)}, against the lean.`);
    S.tm = { p, tgt, stp, nei, green, N, avgR, fin, bands, samples, startIdx, endIdx, sessions: sessions.length, hist, fired, hT, hS, hN, hR, verdict, lines };
    $('#tmMsg').innerHTML = `<div class="bar"><i style="width:${tgt / N * 100}%;background:var(--green)"></i><i style="width:${nei / N * 100}%;background:#3a4656"></i><i style="width:${stp / N * 100}%;background:var(--red)"></i></div>` +
      `<span class="up">target first ${(tgt / N * 100).toFixed(1)}%</span> · <span class="dn">stop first ${(stp / N * 100).toFixed(1)}%</span> · <span class="mid">neither ${(nei / N * 100).toFixed(1)}%</span>\n<b>${esc(verdict.split(':')[0])}</b>. <a href="#" id="tmMore">Full result ↓</a>`;
    $('#tmMore').onclick = e => { e.preventDefault(); showTab('tm'); $('#p-tm').scrollIntoView({ behavior: 'smooth' }); };
    renderTM(); log(`Time Machine ${p.sym}: target ${(tgt / N * 100).toFixed(1)}% · stop ${(stp / N * 100).toFixed(1)}% · neither ${(nei / N * 100).toFixed(1)}% (seed 19)`);
  } catch (e) { $('#tmMsg').innerHTML = `<span class="dn">${esc(e.message)}</span>`; }
  $('#btnTM').disabled = false;
}
function renderTM() {
  const t = S.tm; if (!t) return; const p = t.p, N = t.N, f = x => (x / N * 100).toFixed(1) + '%';
  $('#tmDetail').innerHTML = `<div style="white-space:pre-wrap;color:var(--text)">${N.toLocaleString()} replays of the rest of the session for <b>${p.sym}</b>, ${min2hm(570 + t.startIdx * 5)} to ${min2hm(570 + t.endIdx * 5)} ET (${t.endIdx - t.startIdx} five-minute bars), seed 19, from ${t.sessions} past sessions.
  entry ${px(p.entry)} · stop ${px(p.stop)} · target ${px(p.target)} (${p.R}R)

  <span class="up">target first  ${f(t.tgt)}</span>
  <span class="dn">stop first    ${f(t.stp)}</span>
  neither       ${f(t.nei)}   still open at ${S.cfg.flat_by}
  green         ${f(t.green)}   target first, or above the entry at the end
  Price at the end: median ${px(t.fin[2])}, 90% of replays between ${px(t.fin[0])} and ${px(t.fin[4])}.
  Average R: ${t.avgR >= 0 ? '+' : ''}${t.avgR.toFixed(3)}
${t.hist ? `History: the same rule on those ${t.sessions} real sessions fired ${t.fired} times: ${t.hT} target, ${t.hS} stop, ${t.hN} neither. Average R ${t.fired ? (t.hR / t.fired >= 0 ? '+' : '') + (t.hR / t.fired).toFixed(3) : '—'}.` : 'History: only runs for opening-range setups.'}
<b>${esc(t.verdict)}</b>
${t.lines.map(esc).join('\n')}
<span class="dim">A simulation from the last 60 days, not a prediction. Earnings, news and halts can do things those days never did.</span></div>`;
  drawFan();
}
function clearCanvas(cv) { const r = devicePixelRatio || 1; cv.width = cv.clientWidth * r; cv.height = cv.clientHeight * r; }
function drawFan() {
  const t = S.tm, cv = $('#tmFan'); if (!t || !cv.clientWidth) return; const r = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * r; cv.height = h * r; const x = cv.getContext('2d'); x.scale(r, r);
  const all = t.bands.flatMap(b => [b[0], b[4]]).concat(t.p.stop, t.p.target); const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * .06;
  const L = 6, Rr = w - 62, X = i => L + i / (t.bands.length - 1) * (Rr - L), Y = v => h - 14 - (v - (lo - pad)) / (hi - lo + 2 * pad) * (h - 24);
  const band = (a, b, col) => { x.beginPath(); t.bands.forEach((q, i) => i ? x.lineTo(X(i), Y(q[a])) : x.moveTo(X(i), Y(q[a]))); for (let i = t.bands.length - 1; i >= 0; i--) x.lineTo(X(i), Y(t.bands[i][b])); x.fillStyle = col; x.fill(); };
  band(0, 4, 'rgba(95,224,200,.10)'); band(1, 3, 'rgba(95,224,200,.18)');
  x.lineWidth = .6; for (const s of t.samples.slice(0, 40)) { x.beginPath(); s.forEach((v, i) => i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))); x.strokeStyle = 'rgba(139,152,169,.18)'; x.stroke(); }
  x.beginPath(); t.bands.forEach((q, i) => i ? x.lineTo(X(i), Y(q[2])) : x.moveTo(X(i), Y(q[2]))); x.strokeStyle = '#ff7a3d'; x.lineWidth = 1.6; x.stroke();
  x.font = '10px JetBrains Mono';
  [[t.p.target, THEME_UP, 'target'], [t.p.entry, '#5aa7ff', 'entry'], [t.p.stop, THEME_DN, 'stop']].forEach(([v, c, n]) => { x.setLineDash([4, 4]); x.strokeStyle = c; x.lineWidth = 1; x.beginPath(); x.moveTo(L, Y(v)); x.lineTo(Rr, Y(v)); x.stroke(); x.setLineDash([]); x.fillStyle = c; x.fillText(`${n} ${px(v)}`, Rr + 4, Y(v) + 3); });
  x.fillStyle = '#5d6b7c'; x.fillText(min2hm(570 + t.startIdx * 5), L, h - 2); x.fillText(min2hm(570 + t.endIdx * 5), Rr - 30, h - 2);
}

// ======================= today's trades board & journal =======================
function renderBoard() {
  const T = todays().concat(S.trades.filter(t => t.status === 'open' && t.date !== ny().date)).sort((a, b) => a.entryT - b.entryT), c = S.cfg;
  const live = t => t.status === 'open' ? (Q(t.sym).price ?? t.entry) : t.exit, pnl = t => (live(t) - t.entry) * t.qty;
  const closed = T.filter(t => t.status === 'closed'), wins = closed.filter(t => t.pnl > 0), losses = closed.filter(t => t.pnl <= 0);
  const realized = closed.reduce((a, t) => a + t.pnl, 0), unreal = T.filter(t => t.status === 'open').reduce((a, t) => a + pnl(t), 0);
  const used = todays().reduce((a, t) => a + t.maxLoss, 0);
  $('#boardDate').textContent = ny().date + ' · ';
  const card = (k, v, s = '', cl = '') => `<div class="card"><span class="lbl">${k}</span><b class="${cl}">${v}</b><span class="dim" style="font-size:10px">${s}</span></div>`;
  $('#sumrow').innerHTML = card('Trades', `${todays().length} / ${c.max_trades_per_day}`, 'entries today') +
    card('Open', T.filter(t => t.status === 'open').length, 'positions') + card('Wins', wins.length, closed.length ? `${(wins.length / closed.length * 100).toFixed(0)}% win rate` : '', 'up') +
    card('Losses', losses.length, '', 'dn') + card('Realized', sMoney(realized), 'closed today', ud(realized)) + card('Unrealized', sMoney(unreal), 'open, delayed price', ud(unreal)) +
    card('Daily loss used', `$${nf(used, 0)}`, `of $${c.max_daily_loss_usd} (max loss at stops)`, used > c.max_daily_loss_usd * .8 ? 'dn' : '');
  // timeline 9:30–16:00
  const L = m => Math.max(0, Math.min(100, (m - 570) / 390 * 100)), nowM = ny().min;
  let tl = [570, 600, 660, 720, 780, 840, 900, 960].map(m => `<span class="tk" style="left:${L(m)}%">${min2hm(m)}</span>`).join('');
  if (nowM >= 570 && nowM <= 960) tl += `<span class="now" style="left:${L(nowM)}%"></span>`;
  tl += T.filter(t => t.date === ny().date).map(t => { const a = ny(new Date(t.entryT)).min, b = t.exitT ? ny(new Date(t.exitT)).min : Math.min(nowM, 960), p = pnl(t);
    return `<div class="seg" style="margin-left:${L(a)}%;width:${Math.max(.8, L(b) - L(a))}%;background:${t.status === 'open' ? '#5aa7ff' : p >= 0 ? THEME_UP : THEME_DN}" title="${t.sym} ${min2hm(a)}–${t.exitT ? min2hm(b) : 'open'}">${t.sym} ${sMoney(p)}</div>`; }).join('');
  if (!T.length) tl += '<div class="dim" style="padding:4px 8px;font-size:11px">No trades today. When you place a paper order, each entry and exit shows here on a 9:30–4:00 timeline.</div>';
  $('#timeline').innerHTML = tl;
  $('#board').innerHTML = T.map(t => { const p = pnl(t), r = (live(t) - t.entry) / t.rps, tm = ms => ny(new Date(ms)).hm;
    const st = t.status === 'open' ? '<span class="tag b">OPEN</span>' : `<span class="tag ${t.reason === 'target' ? 'g' : t.reason === 'stop' ? 'r' : 'a'}">${t.reason.toUpperCase()}</span>`;
    return `<tr class="click" data-s="${t.sym}"><td><b>${t.sym}</b></td><td>${tm(t.entryT)}</td><td>${t.qty}</td><td>${px(t.entry)}</td><td class="dn">${px(t.stop)}</td><td class="up">${px(t.target)}</td>
      <td>${t.exitT ? tm(t.exitT) : '<span class="dim">—</span>'}</td><td>${t.exit != null ? px(t.exit) : `<span class="dim">${px(live(t))}</span>`}</td>
      <td class="${ud(p)}">${sMoney(p)}</td><td class="${ud(r)}">${r >= 0 ? '+' : ''}${r.toFixed(2)}R</td><td>${st}</td>
      <td>${t.status === 'open' ? `<button class="dng" data-close="${t.id}" style="padding:2px 8px;font-size:10px">Close</button>` : ''}</td></tr>`; }).join('') ||
    '<tr><td colspan="12" class="dim" style="text-align:center;padding:14px">Nothing in or out yet today.</td></tr>';
}
function renderJournal() {
  const C = S.trades.filter(t => t.status === 'closed').sort((a, b) => a.exitT - b.exitT);
  const W = C.filter(t => t.pnl > 0), Lo = C.filter(t => t.pnl <= 0), gw = W.reduce((a, t) => a + t.pnl, 0), gl = -Lo.reduce((a, t) => a + t.pnl, 0);
  const net = gw - gl, card = (k, v, cl = '') => `<div class="card"><span class="lbl">${k}</span><b class="${cl}">${v}</b></div>`;
  $('#jStats').innerHTML = card('Closed trades', C.length) + card('Win rate', C.length ? (W.length / C.length * 100).toFixed(0) + '%' : '—') + card('Net P&L', sMoney(net), ud(net)) +
    card('Avg win', W.length ? sMoney(gw / W.length) : '—', 'up') + card('Avg loss', Lo.length ? sMoney(-gl / Lo.length) : '—', 'dn') +
    card('Profit factor', gl ? (gw / gl).toFixed(2) : W.length ? '∞' : '—') + card('Expectancy', C.length ? (C.reduce((a, t) => a + t.r, 0) / C.length).toFixed(2) + 'R' : '—');
  $('#jRows').innerHTML = [...C].reverse().map(t => `<tr><td>${t.date}</td><td><b>${t.sym}</b></td><td>${t.qty}</td><td>${px(t.entry)}</td><td>${px(t.exit)}</td><td class="${ud(t.pnl)}">${sMoney(t.pnl)}</td><td class="${ud(t.r)}">${t.r.toFixed(2)}R</td><td>${t.reason}</td><td class="dim">${t.setup}</td></tr>`).join('') ||
    '<tr><td colspan="9" class="dim" style="text-align:center;padding:14px">Closed paper trades appear here.</td></tr>';
  const cv = $('#equity'); if (!cv.clientWidth) return; const r = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; cv.width = w * r; cv.height = h * r;
  const x = cv.getContext('2d'); x.scale(r, r); const pts = [S.cfg.budget]; C.forEach(t => pts.push(pts.at(-1) + t.pnl));
  const lo = Math.min(...pts), hi = Math.max(...pts), pad = Math.max((hi - lo) * .1, 10), X = i => 8 + i / Math.max(1, pts.length - 1) * (w - 80), Y = v => h - 10 - (v - lo + pad) / (hi - lo + 2 * pad) * (h - 20);
  x.strokeStyle = '#1c2430'; x.fillStyle = '#5d6b7c'; x.font = '10px JetBrains Mono';
  for (let i = 0; i <= 3; i++) { const v = lo - pad + (hi - lo + 2 * pad) * i / 3; x.beginPath(); x.moveTo(8, Y(v)); x.lineTo(w - 72, Y(v)); x.stroke(); x.fillText(money(v), w - 68, Y(v) + 3); }
  x.beginPath(); pts.forEach((v, i) => i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))); x.strokeStyle = net >= 0 ? THEME_UP : THEME_DN; x.lineWidth = 1.8; x.stroke();
  x.fillStyle = '#8b98a9'; x.fillText('Equity curve (realized, paper)', 10, 12);
}
function renderAccount() {
  const open = S.trades.filter(t => t.status === 'open'), mv = open.reduce((a, t) => a + t.qty * (Q(t.sym).price ?? t.entry), 0);
  const unreal = open.reduce((a, t) => a + t.qty * ((Q(t.sym).price ?? t.entry) - t.entry), 0), eq = S.cash + mv, ret = eq - S.cfg.budget;
  const it = (k, v, cl = '') => `<div><span>${k}</span><b class="${cl}" style="font-size:14px;color:#fff">${v}</b></div>`;
  $('#acct').innerHTML = it('Equity', money(eq)) + it('Cash', money(S.cash)) + it('Total P&L', sMoney(ret), ud(ret)) + it('In positions', money(mv)) + it('Unrealized', sMoney(unreal), ud(unreal)) + it('Open risk', money(open.reduce((a, t) => a + t.qty * Math.max(0, (Q(t.sym).price ?? t.entry) - t.stop), 0)));
  $('#acctRules').textContent = `max loss $${S.cfg.max_loss_per_trade_usd}/trade · $${S.cfg.max_daily_loss_usd}/day`;
}

// ======================= alerts =======================
function addAlert(a) {
  const type = a.type, sym = (a.sym || '').toUpperCase(), val = String(a.val ?? '').trim();
  if (['above', 'below', 'pct'].includes(type) && (!SYMRE.test(sym) || !(+val > 0))) return toast('Alert needs a ticker and a positive number.', 'a');
  if (type === 'time' && hm2min(val) == null) return toast('Time alerts need HH:MM, like 15:55.', 'a');
  const label = type === 'above' ? `${sym} above $${px(+val)}` : type === 'below' ? `${sym} below $${px(+val)}` : type === 'pct' ? `${sym} moves ${val}% from prev close` : type === 'time' ? `Time ${val} ET` : 'Opening bell';
  S.alerts.push({ id: uid(), type, sym, val, label, hit: null, hitDay: null }); save.alerts(); renderAlerts(); drawLines();
  toast(`Alert set: ${esc(label)}`); log(`alert added · ${esc(label)}`);
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
  if (sym) pollQuotes();
}
function checkPriceAlerts(sym, price) {
  let ch = false; const q = Q(sym);
  for (const a of S.alerts) {
    if (a.hit || a.sym !== sym) continue;
    if ((a.type === 'above' && price >= +a.val) || (a.type === 'below' && price <= +a.val) || (a.type === 'pct' && q.prev && Math.abs((price - q.prev) / q.prev * 100) >= +a.val)) {
      a.hit = Date.now(); ch = true; ring(a.label, `${sym} is $${px(price)} (delayed quote)`);
    }
  }
  if (ch) { save.alerts(); renderAlerts(); drawLines(); }
}
function checkClockAlerts() {
  const mk = market(), n = mk.n; let ch = false;
  if (!mk.s) return;
  for (const a of S.alerts) {
    if (a.hitDay === n.date) continue;
    if (a.type === 'bell' && mk.open) { a.hitDay = n.date; ch = true; ring('Opening bell', `NYSE is open (${n.hm} ET).`, 'g'); }
    if (a.type === 'time') { const m = hm2min(a.val) - (a.label === 'Flat by close' && mk.s.early ? 180 : 0); if (n.min >= m && n.min < mk.s.close + 60) { a.hitDay = n.date; ch = true;
      const open = S.trades.filter(t => t.status === 'open');
      ring(a.label, a.label === 'Flat by close' ? (open.length ? `Close what is still open: ${open.map(t => t.sym).join(', ')}.` : 'Nothing open.') : `It is ${n.hm} ET.`, a.label === 'Flat by close' && open.length ? 'r' : 'a');
      if (a.label === 'Flat by close' && S.cfg.auto_flatten) flattenAll('flat-by'); } }
  }
  if (ch) { save.alerts(); renderAlerts(); }
}
function renderAlerts() {
  $('#alerts').innerHTML = S.alerts.map(a => { const done = a.hit || a.hitDay === ny().date;
    return `<tr><td style="white-space:normal" class="${done ? 'dim' : ''}">${done ? '✓ ' : '🔔 '}${esc(a.label)}</td><td>${a.hit ? `<button data-rearm="${a.id}" style="padding:1px 6px;font-size:10px">re-arm</button>` : ''} <span class="x" style="cursor:pointer;color:var(--dim)" data-del="${a.id}">✕</span></td></tr>`; }).join('') ||
    '<tr><td class="dim">No alerts.</td></tr>';
}
function flattenAll(reason = 'manual') { S.trades.filter(t => t.status === 'open').forEach(t => { const p = Q(t.sym).price; if (p) closeTrade(t, p, reason, reason === 'flat-by' ? 'Flat by close' : 'Flattened'); }); }

// ======================= news =======================
const TAGS = [['earnings', /earning|eps\b|revenue|quarter|guidance|results|beat|miss/i], ['analyst', /upgrade|downgrade|price target|analyst|rating|initiat|overweight|underweight/i],
  ['deal', /merger|acquir|buyout|takeover|deal\b|stake|partnership/i], ['legal', /lawsuit|sue[sd]?\b|court|probe|investigat|settle/i], ['capital', /offering|buyback|dividend|split|debt|notes\b/i],
  ['people', /\bceo\b|\bcfo\b|resign|appoint|steps down|chief/i], ['halt', /halt/i], ['regulatory', /\bfda\b|approval|regulat|antitrust|\bftc\b|\bdoj\b|\bsec\b/i],
  ['macro', /\bfed\b|inflation|\bcpi\b|jobs report|rates?\b|tariff|economy|futures|treasury/i]];
async function loadNews(sym) {
  $('#news').innerHTML = '<div class="dim">Loading…</div>';
  try {
    const j = await api.search(sym); if (sym !== S.sym) return; const q = Q(sym), mv = q.price && q.prev ? (q.price - q.prev) / q.prev * 100 : null;
    const items = (j.news || []).slice(0, 10);
    const head = mv != null ? `<div style="padding-bottom:6px;border-bottom:1px solid var(--line)">${sym} <b class="${ud(mv)}">${pct(mv)}</b> vs yesterday's close${Math.abs(mv) >= 3 ? ' <span class="tag a">MOVING</span>' : ''}${Math.abs(mv) >= 3 && !items.length ? ' · a move with no headline' : ''}</div>` : '';
    $('#news').innerHTML = head + (items.map(n => { const tags = TAGS.filter(([, re]) => re.test(n.title)).map(([k]) => `<span class="tag">${k}</span>`).join('');
      const t = new Date(n.providerPublishTime * 1000), ago = Math.round((Date.now() - t) / 60000);
      return `<a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}<small>${esc(n.publisher)} · ${ago < 60 ? ago + 'm' : ago < 1440 ? Math.round(ago / 60) + 'h' : Math.round(ago / 1440) + 'd'} ago · ${ny(t).hm} ET ${tags}</small></a>`; }).join('') || '<div class="dim">No headlines for this ticker.</div>');
  } catch (e) { $('#news').innerHTML = `<div class="dn">News unavailable: ${esc(e.message)}</div>`; }
}

// ======================= scanner & movers =======================
const UNIVERSE = 'AAPL MSFT NVDA AMZN META GOOGL TSLA AMD AVGO NFLX CRM ORCL ADBE INTC QCOM MU PLTR COIN MSTR SHOP UBER ABNB SNOW CRWD PANW NET DDOG ZS MDB SMCI ARM DELL IBM CSCO TXN AMAT LRCX KLAC MRVL ON JPM BAC WFC C GS MS SCHW V MA PYPL AXP KO PEP MCD SBUX NKE WMT COST TGT HD LOW DIS CMCSA T VZ XOM CVX OXY COP SLB LLY UNH JNJ PFE MRK ABBV BMY GILD AMGN MRNA BA CAT DE GE LMT RTX F GM RIVN LCID SOFI HOOD RBLX DKNG AFRM UPST ROKU SNAP PINS SPOT BABA NIO JD PDD TSM ASML'.split(' ');
let scanning = false;
async function scan(mode) {
  if (scanning) return; scanning = true; $$('[data-scan]').forEach(b => b.classList.toggle('on', b.dataset.scan === mode));
  const list = [...new Set([...S.watch.filter(s => /^[A-Z.]{1,6}$/.test(s)), ...UNIVERSE])], info = $('#scanInfo'), out = $('#scanOut');
  out.innerHTML = ''; let fetched = 0, failed = 0;
  try {
    if (mode === 'daily') {
      const hits = [];
      for (let i = 0; i < list.length; i += 20) {
        info.textContent = `Daily scan: ${Math.min(i + 20, list.length)} / ${list.length} charts…`;
        try { const j = await api.spark(list.slice(i, i + 20), '3mo', '1d');
          for (const [s, d] of Object.entries(j || {})) { const c = (d.close || []).filter(x => x != null); if (c.length < 30) { failed++; continue; } fetched++;
            const L = c.length - 1, tags = [], r = rsi(c), m20 = sma(c, 20);
            if (c[L] > Math.max(...c.slice(L - 20, L))) tags.push('breakout 20d');
            const pole = (c[L - 5] - c[L - 15]) / c[L - 15], flag = c.slice(L - 4); if (pole > .10 && (Math.max(...flag) - Math.min(...flag)) / Math.min(...flag) < .05) tags.push('bull flag');
            if (m20[L - 1] != null && c[L - 1] < m20[L - 1] && c[L] > m20[L]) tags.push('reclaim MA20');
            if (r[L] < 30) tags.push('oversold');
            if (r[L - 1] < 30 && c[L] > c[L - 1]) tags.push('oversold bounce');
            if (tags.length) hits.push({ s, tags, c: c[L], ch: (c[L] - c[L - 1]) / c[L - 1] * 100 }); } } catch (e) { failed += 20; }
        await sleep(250);
      }
      info.textContent = `Daily setups on closes: ${hits.length} hits in ${fetched} charts${failed ? ` (${failed} failed)` : ''}. Today's bar counts after 4:00 PM.`;
      out.innerHTML = hits.sort((a, b) => b.tags.length - a.tags.length || Math.abs(b.ch) - Math.abs(a.ch)).map(h => `<tr class="click" data-s="${h.s}"><td><b>${h.s}</b><div>${h.tags.map(t => `<span class="tag ${/oversold/.test(t) ? 'r' : 'g'}" style="margin:0 3px 0 0">${t}</span>`).join('')}</div></td><td>${px(h.c)}<div class="${ud(h.ch)}">${pct(h.ch)}</div></td></tr>`).join('') || '<tr><td class="dim">No setups.</td></tr>';
    } else {
      const cands = []; const n = ny(), now = Date.now() / 1000;
      for (let i = 0; i < list.length; i += 20) {
        info.textContent = `ORB stage 1: ${Math.min(i + 20, list.length)} / ${list.length}…`;
        try { const j = await api.spark(list.slice(i, i + 20), '1d', '5m');
          for (const [s, d] of Object.entries(j || {})) { const ts = d.timestamp || [], cl = d.close || []; const bars = ts.map((t, k) => ({ t, c: cl[k] })).filter(b => b.c != null && (nyS(b.t).min - 570) % 5 === 0 && nyS(b.t).min >= 570);
            if (bars.length < 4) { failed++; continue; } fetched++;
            const today = nyS(bars[0].t).date === n.date, rc = Math.max(...bars.slice(0, 3).map(b => b.c));
            if (bars.slice(3).some(b => (!today || b.t + 300 <= now) && b.c >= rc)) cands.push({ s, ch: d.chartPreviousClose ? (bars.at(-1).c - d.chartPreviousClose) / d.chartPreviousClose * 100 : 0 }); } } catch (e) { failed += 20; }
        await sleep(200);
      }
      cands.sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)); const check = cands.slice(0, 30), hits = [];
      for (let i = 0; i < check.length; i += 5) {
        info.textContent = `ORB stage 2: confirming ${Math.min(i + 5, check.length)} / ${check.length} with real highs and lows…`;
        await Promise.all(check.slice(i, i + 5).map(async c => { try { const { bars } = await api.chart(c.s, '5m', '1d'); const o = orbEval(bars, 'orb'); if (o.status === 'triggered') hits.push({ ...c, o }); } catch (e) {} }));
      }
      const last = hits[0]?.o?.today === false ? ' (last session)' : '';
      info.textContent = `ORB${last}: ${hits.length} of ${fetched} charts broke their 15-min range${cands.length > 30 ? ` (checked the 30 biggest movers of ${cands.length} candidates: PARTIAL)` : ''}.`;
      out.innerHTML = hits.sort((a, b) => a.o.trig.t - b.o.trig.t).map(h => `<tr class="click" data-s="${h.s}"><td><b>${h.s}</b><div class="dim">${min2hm(nyS(h.o.trig.t).min)} ET</div></td><td>${px(h.o.trig.price)}<div class="up">${pct((h.o.trig.price - h.o.hi) / h.o.hi * 100)} over</div></td></tr>`).join('') || '<tr><td class="dim">No breakouts.</td></tr>';
    }
    log(`scan ${mode}: done`);
  } catch (e) { info.textContent = 'Scan failed: ' + e.message; }
  scanning = false;
}
let moverId = 'day_gainers';
async function loadMovers() {
  try { const j = await api.movers(moverId); const qs = j?.finance?.result?.[0]?.quotes || [];
    $('#movers').innerHTML = qs.slice(0, 10).map(q => `<tr class="click" data-s="${esc(q.symbol)}"><td><b>${esc(q.symbol)}</b><div class="dim" style="font-size:10px;max-width:120px;overflow:hidden;text-overflow:ellipsis">${esc(q.shortName || '')}</div></td><td>${px(q.regularMarketPrice)}<div class="${ud(q.regularMarketChangePercent)}">${pct(q.regularMarketChangePercent)}</div></td></tr>`).join('') || '<tr><td class="dim">No data.</td></tr>';
  } catch (e) { $('#movers').innerHTML = '<tr><td class="dim">Movers unavailable.</td></tr>'; }
}

// ======================= 15-minute recorder (the original TikTok idea, for stocks) =======================
let rec = { sym: null, w: {} };
async function recLoad(sym) {
  rec = { sym, w: LS.get('rec.' + sym, {}) };
  try { const { bars } = await api.chart(sym, '15m', '1mo'); if (sym !== S.sym) return; const now = Date.now() / 1000;
    for (const b of bars) { const m = nyS(b.t).min; if (b.t + 900 <= now && m >= 570 && m < 960) rec.w[b.t] = { s: b.t, o: b.o, c: b.c }; }
    LS.set('rec.' + sym, rec.w); } catch (e) {}
  renderRec();
}
function renderRec() {
  const ws = Object.values(rec.w).sort((a, b) => a.s - b.s), n = ws.length; if (!n) { $('#recStats').innerHTML = ''; $('#recTiles').innerHTML = ''; return; }
  const ups = ws.filter(w => w.c >= w.o).length, mv = ws.map(w => (w.c - w.o) / w.o * 100), days = new Set(ws.map(w => nyS(w.s).date)).size;
  const lastUp = ws[n - 1].c >= ws[n - 1].o; let k = 0; for (let i = n - 1; i >= 0 && (ws[i].c >= ws[i].o) === lastUp; i--) k++;
  const bu = ws.reduce((a, w) => w.c - w.o > a.c - a.o ? w : a), bd = ws.reduce((a, w) => w.c - w.o < a.c - a.o ? w : a);
  const card = (a, b, c = '') => `<div class="card"><span class="lbl">${a}</span><b class="${c}">${b}</b></div>`;
  $('#recHead').textContent = `${rec.sym}: 15-minute up/down windows, regular hours (26 a day), ${days} trading days.`;
  $('#recStats').innerHTML = card('Windows', n) + card('Up %', (ups / n * 100).toFixed(1) + '%') + card('Avg |move|', (mv.reduce((a, v) => a + Math.abs(v), 0) / n).toFixed(3) + '%') +
    card('Streak', `${k}× ${lastUp ? 'UP' : 'DN'}`, lastUp ? 'up' : 'dn') + card('Biggest up', sMoney(bu.c - bu.o), 'up') + card('Biggest down', sMoney(bd.c - bd.o), 'dn') + card('Days', `${Math.min(days, 7)} of 7`);
  $('#recTiles').innerHTML = ws.slice(-30).reverse().map(w => { const u = w.c >= w.o; return `<div class="tile ${u ? 'u' : 'd'}" title="${nyS(w.s).date}"><span>${min2hm(nyS(w.s).min)}</span><b class="${u ? 'up' : 'dn'}">${u ? 'UP' : 'DN'}</b><span>${sMoney(w.c - w.o)}</span></div>`; }).join('');
  rec.pts = null;
}
let rotX = 1.05, rotY = 0, drag = null;
function drawTorus() {
  const cv = $('#torus'); if (!$('#p-recorder').classList.contains('on') || !cv.clientWidth) return;
  const r0 = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.round(w * r0)) { cv.width = w * r0; cv.height = h * r0; }
  const x = cv.getContext('2d'); x.setTransform(r0, 0, 0, r0, 0, 0); x.clearRect(0, 0, w, h); if (!drag) rotY += .004;
  const ws = Object.values(rec.w).sort((a, b) => a.s - b.s), dates = [...new Set(ws.map(o => nyS(o.s).date))], ND = Math.max(dates.length, 7);
  const S0 = Math.min(w * .6, h) * .36, r = .42, cx = w / 2, cy = h / 2, cX = Math.cos(rotX), sX = Math.sin(rotX), cY = Math.cos(rotY), sY = Math.sin(rotY);
  const pj = (u, v) => { const X = (1 + r * Math.cos(v)) * Math.cos(u), Y = (1 + r * Math.cos(v)) * Math.sin(u), Z = r * Math.sin(v), x1 = X * cY - Y * sY, y1 = X * sY + Y * cY, y2 = y1 * cX - Z * sX, z2 = y1 * sX + Z * cX, f = 3 / (3 + y2); return [cx + x1 * S0 * f, cy - z2 * S0 * f, y2, f]; };
  x.strokeStyle = 'rgba(95,224,200,.08)'; x.lineWidth = 1;
  for (let j = 0; j < ND; j++) { const v = j / ND * Math.PI * 2; x.beginPath(); for (let i = 0; i <= 52; i++) { const [a, b] = pj(i / 52 * Math.PI * 2, v); i ? x.lineTo(a, b) : x.moveTo(a, b); } x.stroke(); }
  if (!ws.length) return;
  if (!rec.pts) { const mx = Math.max(...ws.map(o => Math.abs(o.c - o.o) / o.o), 1e-9); rec.pts = ws.map(o => ({ u: (nyS(o.s).min - 570) / 15 / 26 * Math.PI * 2, v: dates.indexOf(nyS(o.s).date) / ND * Math.PI * 2, up: o.c >= o.o, k: Math.abs(o.c - o.o) / o.o / mx })); }
  const pts = rec.pts.map(p => { const [a, b, z, f] = pj(p.u, p.v); return { ...p, a, b, z, f }; }).sort((p, q) => q.z - p.z);
  for (const p of pts) { const al = .35 + .65 * Math.min(1, p.f * .9); x.fillStyle = p.up ? `rgba(61,220,132,${al})` : `rgba(255,77,94,${al})`; x.beginPath(); x.arc(p.a, p.b, (1.4 + p.k * 5) * p.f, 0, 7); x.fill(); }
  x.fillStyle = '#5d6b7c'; x.font = '10px JetBrains Mono'; [['9:30', 0], ['11:00', 6], ['12:30', 12], ['2:00', 18], ['3:30', 24]].forEach(([t, s]) => { const [a, b] = pj(s / 26 * Math.PI * 2, 0); x.fillText(t, a + 6, b); });
}

// ======================= search, settings, tabs, events =======================
let sTimer = null, sItems = [], sAct = -1;
function showSugg(items) { sItems = items; sAct = -1; const el = $('#sugg');
  el.innerHTML = items.map((q, i) => `<div data-i="${i}"><b>${esc(q.symbol)}</b><span class="dim">${esc(q.shortname || q.longname || '')} · ${esc(q.exchDisp || '')}</span></div>`).join(''); el.style.display = items.length ? 'block' : 'none'; }
function pick(sym) { $('#q').value = ''; $('#sugg').style.display = 'none'; $('#q').blur(); loadSymbol(sym); }
function showTab(id) { $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === id)); $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + id)); if (id === 'journal') renderJournal(); if (id === 'tm') drawFan(); }
function renderToolbar() {
  $('#tfs').innerHTML = Object.keys(TFS).map((k, i) => `<button data-tf="${k}" class="${k === S.tf ? 'on' : ''}" title="key ${i + 1}">${k}</button>`).join('');
  $('#inds').innerHTML = Object.entries(IND).map(([k, [n, c]]) => `<button data-ind="${k}" class="${S.ind[k] ? 'on' : ''}" style="${S.ind[k] ? `border-color:${c};color:${c}` : ''}">${n}</button>`).join('');
}
function openSettings() {
  $('#cfgForm').innerHTML = CFG_FIELDS.map(([k, l, t]) => t === 'checkbox' ? `<label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-k="${k}" ${S.cfg[k] ? 'checked' : ''} style="width:auto">${l}</label>` :
    `<label>${l}<input type="${t}" data-k="${k}" value="${esc(S.cfg[k])}" ${t === 'number' ? 'step="any"' : ''}></label>`).join('');
  $('#mSettings').classList.add('on');
}
function wire() {
  $('#q').addEventListener('input', e => { clearTimeout(sTimer); const v = e.target.value.trim(); if (!v) return showSugg([]);
    sTimer = setTimeout(async () => { try { const j = await api.search(v); showSugg((j.quotes || []).filter(q => q.symbol)); } catch (e) {} }, 220); });
  $('#q').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sAct = Math.max(0, Math.min(sItems.length - 1, sAct + (e.key === 'ArrowDown' ? 1 : -1))); $$('#sugg div').forEach((d, i) => d.classList.toggle('act', i === sAct)); }
    if (e.key === 'Enter') { e.preventDefault(); const s = sItems[sAct]?.symbol || sItems[0]?.symbol || e.target.value.trim().toUpperCase(); if (s) pick(s); }
    if (e.key === 'Escape') { $('#sugg').style.display = 'none'; e.target.blur(); } });
  $('#sugg').onclick = e => { const d = e.target.closest('[data-i]'); if (d) pick(sItems[+d.dataset.i].symbol); };
  document.addEventListener('click', e => { if (!e.target.closest('.search')) $('#sugg').style.display = 'none'; if (!e.target.closest('#chartWrap')) $('#clickMenu').style.display = 'none'; });
  document.addEventListener('keydown', e => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName);
    if (e.key === 'Escape') { $$('.modal').forEach(m => m.classList.remove('on')); $('#clickMenu').style.display = 'none'; }
    if (typing) return; if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
    const tf = Object.keys(TFS)[+e.key - 1]; if (tf) { S.tf = tf; LS.set('tf', tf); renderToolbar(); reloadTF(true); } });
  document.body.addEventListener('click', e => {
    const s = e.target.closest('[data-s]'); const rm = e.target.closest('[data-rm]'); const cl = e.target.closest('[data-close]');
    if (rm) { S.watch = S.watch.filter(x => x !== rm.dataset.rm); save.watch(); renderWatch(); renderStar(); return; }
    if (cl) { const t = S.trades.find(t => t.id === cl.dataset.close); const p = Q(t.sym).price; if (t && p && confirm(`Close ${t.qty} ${t.sym} at about $${px(p)} (paper)?`)) closeTrade(t, p, 'manual', 'Closed by you'); return; }
    if (s && !e.target.closest('button')) loadSymbol(s.dataset.s);
  });
  $('#tfs').onclick = e => { const b = e.target.closest('[data-tf]'); if (!b) return; S.tf = b.dataset.tf; LS.set('tf', S.tf); renderToolbar(); reloadTF(true); };
  $('#inds').onclick = e => { const b = e.target.closest('[data-ind]'); if (!b) return; S.ind[b.dataset.ind] = !S.ind[b.dataset.ind]; LS.set('ind', S.ind); renderToolbar(); setChart(S.tfBars, false); };
  $('#wlAdd').onsubmit = e => { e.preventDefault(); const s = $('#wlIn').value.trim().toUpperCase(); if (SYMRE.test(s) && !S.watch.includes(s)) { S.watch.push(s); save.watch(); renderWatch(); renderStar(); pollQuotes(); } $('#wlIn').value = ''; };
  $('#btnStar').onclick = () => { S.watch = S.watch.includes(S.sym) ? S.watch.filter(x => x !== S.sym) : [...S.watch, S.sym]; save.watch(); renderWatch(); renderStar(); };
  $$('[data-scan]').forEach(b => b.onclick = () => scan(b.dataset.scan));
  $$('[data-mv]').forEach(b => b.onclick = () => { moverId = b.dataset.mv; $$('[data-mv]').forEach(x => x.classList.toggle('on', x === b)); loadMovers(); });
  ['#eSetup', '#eLevel', '#xStop', '#xStopV', '#xR', '#xEntry'].forEach(id => $(id).addEventListener('input', runPipeline));
  $('#btnTM').onclick = runTM;
  $('#btnPlace').onclick = () => { $('#confirmText').textContent = ticketText(S.plan, S.size); $('#mConfirm').classList.add('on'); };
  $('#cNo').onclick = () => { $('#mConfirm').classList.remove('on'); log('paper order declined'); };
  $('#cYes').onclick = () => { $('#mConfirm').classList.remove('on'); placePaper(); };
  $('#btnFlatten').onclick = () => { const n = S.trades.filter(t => t.status === 'open').length; if (!n) return toast('Nothing open.'); if (confirm(`Close all ${n} open paper trade(s) at the latest delayed prices?`)) flattenAll('manual'); };
  $('#alForm').onsubmit = e => { e.preventDefault(); addAlert({ type: $('#alType').value, sym: $('#alSym').value, val: $('#alVal').value }); $('#alVal').value = ''; };
  $('#alerts').onclick = e => { const d = e.target.dataset; if (d.del) { S.alerts = S.alerts.filter(a => a.id !== d.del); } if (d.rearm) { const a = S.alerts.find(a => a.id === d.rearm); a.hit = null; } save.alerts(); renderAlerts(); drawLines(); };
  $('#tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); };
  $('#recCsv').onclick = () => { const rows = [['symbol', 'window_start_et', 'open', 'close', 'move', 'result']].concat(Object.values(rec.w).sort((a, b) => a.s - b.s).map(w => [rec.sym, `${nyS(w.s).date} ${min2hm(nyS(w.s).min)}`, w.o, w.c, (w.c - w.o).toFixed(4), w.c >= w.o ? 'UP' : 'DOWN']));
    download(`${rec.sym}_15m_windows.csv`, rows.map(r => r.join(',')).join('\n'), 'text/csv'); };
  const tc = $('#torus'); tc.onpointerdown = e => { drag = [e.clientX, e.clientY]; tc.setPointerCapture(e.pointerId); };
  tc.onpointermove = e => { if (!drag) return; rotY += (e.clientX - drag[0]) * .01; rotX += (e.clientY - drag[1]) * .01; drag = [e.clientX, e.clientY]; }; tc.onpointerup = () => drag = null;
  $('#btnSettings').onclick = openSettings; $('#sClose').onclick = () => $('#mSettings').classList.remove('on');
  $('#sSave').onclick = () => { $$('#cfgForm [data-k]').forEach(i => { const k = i.dataset.k, t = CFG_FIELDS.find(f => f[0] === k)[2]; S.cfg[k] = t === 'checkbox' ? i.checked : t === 'number' ? (+i.value || 0) : i.value.trim(); });
    save.cfg(); $('#mSettings').classList.remove('on'); toast('Rules saved.'); runPipeline(); renderBoard(); renderAccount(); };
  $('#sReset').onclick = () => { if (!confirm('Reset the paper account? This deletes every paper trade and sets cash back to your account size.')) return; S.trades = []; S.cash = S.cfg.budget; save.trades(); save.cash(); renderBoard(); renderJournal(); renderAccount(); runPipeline(); drawLines(); drawMarkers(); toast('Paper account reset.'); };
  $('#sExport').onclick = () => download(`trader-workstation-backup-${ny().date}.json`, JSON.stringify({ cfg: S.cfg, cash: S.cash, trades: S.trades, alerts: S.alerts, watch: S.watch }, null, 2), 'application/json');
  $('#sImport').onchange = async e => { try { const j = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(j.trades)) throw new Error('not a backup file');
    Object.assign(S, { cfg: { ...CFG_DEFAULT, ...j.cfg }, cash: +j.cash || S.cfg.budget, trades: j.trades, alerts: j.alerts || S.alerts, watch: j.watch || S.watch });
    Object.values(save).forEach(f => f()); toast('Backup imported.'); location.reload(); } catch (err) { toast('Import failed: ' + esc(err.message), 'r'); } };
  addEventListener('resize', () => { renderJournal(); drawFan(); });
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

// ======================= clock & timers =======================
function tick() {
  const mk = market(); $('#clock').textContent = `${mk.n.hm}:${String(mk.n.sec).padStart(2, '0')} ET · ${mk.n.wd}`;
  $('#mkt').className = 'pill ' + (mk.open ? 'g' : 'a'); $('#mkt').innerHTML = `<span class="dot"></span>${mk.label}`; if (mk.tip) $('#mkt').dataset.tip = mk.tip;
  checkClockAlerts();
}
async function boot() {
  if (!window.LightweightCharts) { document.body.insertAdjacentHTML('afterbegin', '<div class="card dn" style="margin-bottom:8px">The chart library did not load (no internet?). Reload the page.</div>'); return; }
  initCharts(); renderToolbar(); wire(); renderAlerts(); renderBoard(); renderJournal(); renderAccount(); renderStrip(); renderWatch(); tick();
  log('workstation starting · paper trading · data: Yahoo Finance (delayed)');
  await loadSymbol(S.sym); pollQuotes(); loadMovers();
  setInterval(tick, 1000);
  setInterval(() => { pollQuotes(); }, 15000);
  setInterval(() => { if (market().open) refreshActive(); }, 10000);
  setInterval(() => { if (market().open && !['1Y', '5Y'].includes(S.tf)) reloadTF(false); }, 60000);
  setInterval(() => { loadMovers(); if (market().open) recLoad(S.sym); }, 120000);
  setInterval(() => renderBoard(), 5000);
  (function loop() { drawTorus(); requestAnimationFrame(loop); })();
}
boot();
