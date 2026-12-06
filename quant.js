// Quant Lab: risk stats, Monte Carlo, volatility surface, strategy surface, portfolio cloud, correlations.
// All math runs in the browser on Yahoo daily closes fetched through the local server.
const $ = s => document.querySelector(s);
const LSget = (k, d) => { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const SYMRE = /^[A-Z0-9.^=-]{1,15}$/;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (n, d = 2) => n == null || !isFinite(n) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (n, d = 1) => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+' : '−') + Math.abs(n * 100).toFixed(d) + '%';
const cls = n => n >= 0 ? 'up' : 'dn';
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((t, x) => t + (x - m) ** 2, 0) / (a.length - 1)); };
const quant = (sorted, q) => { const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };

async function bars(sym, range) {
  const r = await fetch(`/api/chart?symbol=${encodeURIComponent(sym)}&interval=1d&range=${range}`);
  if (!r.ok) throw new Error(`${sym}: no data (HTTP ${r.status})`);
  const res = (await r.json()).chart?.result?.[0]; if (!res?.timestamp) throw new Error(`${sym}: no data`);
  const cl = res.indicators.adjclose?.[0]?.adjclose || res.indicators.quote[0].close, out = [];
  res.timestamp.forEach((t, i) => { if (cl[i] != null && cl[i] > 0) out.push({ d: new Date(t * 1000).toISOString().slice(0, 10), c: cl[i] }); });
  if (out.length < 60) throw new Error(`${sym}: not enough history`);
  return out;
}
const rets = b => b.slice(1).map((x, i) => x.c / b[i].c - 1);

// ---------- plot theme ----------
const themeTok = (name, fallback) => (window.NAV && NAV.tok ? NAV.tok(name, fallback) : fallback);   // theme colours (tron.css tokens), else this page's own
const THEME_UP = themeTok('gain', '#4be3a0'), THEME_DN = themeTok('loss', '#ff5c8a');
const TRON = !!(window.NAV && NAV.look() === 'tron'), FONT_C = themeTok('ch-font', '#d5deea');
const AX = t => ({ title: { text: t, font: { size: 11 } }, gridcolor: TRON ? 'rgba(24,231,255,.2)' : 'rgba(120,150,205,.22)', zerolinecolor: TRON ? 'rgba(24,231,255,.45)' : 'rgba(120,150,205,.4)', color: themeTok('ch-text', '#93a1b6'), showbackground: false });
const L3 = (x, y, z, cam) => ({ paper_bgcolor: 'rgba(0,0,0,0)', font: { color: FONT_C, family: 'JetBrains Mono, ui-monospace, monospace', size: 10.5 }, margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: false,
  scene: { xaxis: AX(x), yaxis: AX(y), zaxis: AX(z), camera: { eye: cam || { x: 1.55, y: -1.55, z: 0.95 } }, aspectmode: 'manual', aspectratio: { x: 1.3, y: 1.1, z: 0.75 } } });
const CFG = { displayModeBar: false, responsive: true, plotGlPixelRatio: Math.max(2, Math.min(3, (window.devicePixelRatio || 1) * 1.5)) };   // draw the 3D charts at extra resolution so edges stay crisp
const CB = t => ({ thickness: 8, len: .6, x: .98, tickfont: { size: 9, color: themeTok('ch-text', '#a3b0c2') }, title: { text: t, font: { size: 9, color: themeTok('ch-text', '#a3b0c2') } }, outlinewidth: 0 });
const GLASS = TRON ? [[0, '#001018'], [.22, '#07495c'], [.5, '#18e7ff'], [.78, '#a5f8ff'], [1, '#ffffff']] : [[0, '#0f1626'], [.22, '#27458c'], [.48, '#5aa7ff'], [.74, '#4be3a0'], [1, '#ffd23f']];
const HEAT = [[0, TRON ? '#001018' : '#0f1626'], [.32, '#5b3fa6'], [.6, '#ff5c8a'], [.84, '#ff7a3d'], [1, '#ffd23f']];
const RG = [[0, THEME_DN], [.5, TRON ? '#0c3a48' : '#2c3650'], [1, THEME_UP]];

// soften a grid (rows × cols) with a 1-2-1 blur, skipping empty cells; more passes = flowier
function blur(z, passes = 1) {
  for (let p = 0; p < passes; p++) {
    for (const horiz of [true, false]) {
      z = z.map((row, i) => row.map((v, j) => { if (v == null) return null; let t = 2 * v, w = 2;
        for (const d of [-1, 1]) { const u = horiz ? row[j + d] : z[i + d]?.[j]; if (u != null) { t += u; w++; } } return t / w; }));
    }
  }
  return z;
}
const LIGHT = { lighting: { ambient: .6, diffuse: .8, specular: .35, roughness: .45, fresnel: .2 }, lightposition: { x: 200, y: -300, z: 600 } };

// Add in-between points to a grid (rows × cols) along a smooth curve through the real ones, so a surface is drawn with many small faces instead of a few big flat ones.
// Empty cells stay empty. The curve passes through every real value, so nothing measured is changed.
function curve(p0, p1, p2, p3, t) { if (p1 == null || p2 == null) return null; if (p0 == null) p0 = 2 * p1 - p2; if (p3 == null) p3 = 2 * p2 - p1;
  return .5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); }
const finer = (a, f) => { const out = []; for (let i = 0; i < a.length - 1; i++) for (let k = 0; k < f; k++) out.push(k ? curve(a[i - 1], a[i], a[i + 1], a[i + 2], k / f) : a[i]); out.push(a[a.length - 1]); return out; };
const finerAxis = (a, f) => { const out = []; for (let i = 0; i < a.length - 1; i++) for (let k = 0; k < f; k++) out.push(a[i] + (a[i + 1] - a[i]) * k / f); out.push(a[a.length - 1]); return out; };
function refine(xs, ys, z, fx, fy, floor) {
  let g = fx > 1 ? z.map(r => finer(r, fx)) : z;
  if (fy > 1) { const cols = g[0].map((_, j) => finer(g.map(r => r[j]), fy)); g = cols[0].map((_, i) => cols.map(c => c[i])); }
  if (floor != null) g = g.map(r => r.map(v => v == null ? null : Math.max(floor, v)));
  return { x: fx > 1 ? finerAxis(xs, fx) : xs, y: fy > 1 ? finerAxis(ys, fy) : ys, z: g };
}

// ---------- risk report ----------
function report(sym, b, spy, rf) {
  const r = rets(b), n = r.length, cagr = (b[n].c / b[0].c) ** (252 / n) - 1, vol = sd(r) * Math.sqrt(252), mu = mean(r) * 252;
  const sharpe = (mu - rf) / vol, dn = Math.sqrt(mean(r.map(x => Math.min(x - rf / 252, 0) ** 2)) * 252), sortino = (mu - rf) / dn;
  let peak = b[0].c, mdd = 0; for (const x of b) { peak = Math.max(peak, x.c); mdd = Math.min(mdd, x.c / peak - 1); }
  const s = [...r].sort((a, c) => a - c), var95 = -quant(s, .05), tail = s.filter(x => x <= -var95), cvar = -mean(tail);
  const m = mean(r), sdv = sd(r), skew = mean(r.map(x => ((x - m) / sdv) ** 3)), kurt = mean(r.map(x => ((x - m) / sdv) ** 4)) - 3;
  let beta = null, alpha = null, corr = null;
  if (spy && sym !== 'SPY') {
    const sm = new Map(spy.slice(1).map((x, i) => [x.d, x.c / spy[i].c - 1])), A = [], M = [];
    b.slice(1).forEach((x, i) => { const v = sm.get(x.d); if (v != null) { A.push(r[i]); M.push(v); } });
    if (A.length > 40) { const ma = mean(A), mm = mean(M); let cov = 0, vm = 0, va = 0; for (let i = 0; i < A.length; i++) { cov += (A[i] - ma) * (M[i] - mm); vm += (M[i] - mm) ** 2; va += (A[i] - ma) ** 2; }
      beta = cov / vm; corr = cov / Math.sqrt(vm * va); alpha = (ma - rf / 252 - beta * (mm - rf / 252)) * 252; }
  }
  const last = b[n].c, k = (label, val, c, plain) => `<div><span>${label}</span><b class="${c || ''}">${val}</b><em>${plain}</em></div>`;
  $('#rSym').textContent = `${sym} · ${b[0].d} → ${b[n].d}`;
  $('#rKv').innerHTML =
    k('Yearly return', pc(cagr), cls(cagr), 'average growth per year') +
    k('Volatility', (vol * 100).toFixed(1) + '%', '', 'typical yearly swing') +
    k('Sharpe', sharpe.toFixed(2), sharpe >= 1 ? 'up' : sharpe < 0 ? 'dn' : '', 'return per unit of risk (1+ is good)') +
    k('Sortino', sortino.toFixed(2), '', 'same, counting only the drops') +
    k('Worst drop', pc(mdd), 'dn', 'biggest fall from a high') +
    k('Bad day (VaR 95%)', '−' + (var95 * 100).toFixed(2) + '%', 'dn', `1 day in 20 is worse: −$${nf(last * var95)} a share`) +
    k('Very bad day (CVaR)', '−' + (cvar * 100).toFixed(2) + '%', 'dn', 'average of those worst days') +
    k('Beta vs SPY', beta == null ? '—' : beta.toFixed(2), '', beta == null ? 'this is the market itself' : beta > 1.1 ? 'swings more than the market' : beta < .9 ? 'swings less than the market' : 'swings about like the market') +
    k('Alpha', alpha == null ? '—' : pc(alpha), alpha == null ? '' : cls(alpha), 'yearly return beyond what the market explains') +
    k('Moves with SPY', corr == null ? '—' : corr.toFixed(2), '', '1 = in lockstep, 0 = unrelated') +
    k('Skew', skew.toFixed(2), '', skew < -.3 ? 'big drops more common than big jumps' : skew > .3 ? 'big jumps more common than big drops' : 'drops and jumps about even') +
    k('Fat tails', kurt.toFixed(1), '', kurt > 1 ? 'extreme days happen more than "normal"' : 'extreme days are rare');
  $('#rRes').innerHTML = `<b>${esc(sym)}</b> grew <b class="${cls(cagr)}">${pc(cagr)} a year</b> with swings of about <b>${(vol * 100).toFixed(0)}%</b> a year. ` +
    `Its return for the risk taken was <b>${sharpe >= 1 ? 'good' : sharpe >= .5 ? 'okay' : sharpe >= 0 ? 'weak' : 'negative'}</b> (Sharpe ${sharpe.toFixed(2)}). ` +
    `The worst fall from a high was <b class="dn">${pc(mdd)}</b>, and on a bad day (1 in 20) it loses <b class="dn">${(var95 * 100).toFixed(1)}%</b> or more.` +
    (beta != null ? ` It moves about <b>${beta.toFixed(1)}×</b> as much as the market.` : '');
  return { r, last, vol };
}

// ---------- 1 · Monte Carlo density surface ----------
function monteCarlo(sym, b) {
  const lr = b.slice(1).map((x, i) => Math.log(x.c / b[i].c)), N = 12000, H = 63, p0 = b[b.length - 1].c, R = rng(19);
  const day = Array.from({ length: H + 1 }, () => new Float32Array(N)); day[0].fill(p0);
  for (let i = 0; i < N; i++) { let v = Math.log(p0); for (let t = 1; t <= H; t++) { v += lr[Math.floor(R() * lr.length)]; day[t][i] = Math.exp(v); } }
  const fin = Array.from(day[H]).sort((a, c) => a - c), lo = Math.min(quant(fin, .005), p0 * .97), hi = Math.max(quant(fin, .995), p0 * 1.03), NB = 180, w = (hi - lo) / NB;
  const ys = Array.from({ length: NB }, (_, i) => lo + (i + .5) * w), xs = [], z = ys.map(() => []);
  for (let t = 2; t <= H; t++) { xs.push(t); const cnt = new Float32Array(NB); for (let i = 0; i < N; i++) { const k = Math.floor((day[t][i] - lo) / w); if (k >= 0 && k < NB) cnt[k]++; } for (let k = 0; k < NB; k++) z[k].push(cnt[k]); }
  let zs = blur(z, 6); for (let j = 0; j < xs.length; j++) { let mx = 0; for (let k = 0; k < NB; k++) mx = Math.max(mx, zs[k][j]); for (let k = 0; k < NB; k++) zs[k][j] = zs[k][j] / (mx || 1) * 100; }
  const band = q => Array.from({ length: H + 1 }, (_, t) => quant(Array.from(day[t]).sort((a, c) => a - c), q));
  const q5 = band(.05), q50 = band(.5), q95 = band(.95), T = Array.from({ length: H + 1 }, (_, t) => t), line = (y, col, name) => ({ type: 'scatter3d', mode: 'lines', x: T, y, z: T.map(() => 0), line: { color: col, width: 6 }, name, hovertemplate: `${name}: $%{y:.2f}<br>day %{x}<extra></extra>` });
  const F = refine(xs, ys, zs, 4, 1, 0);
  Plotly.react('mcPlot', [{ type: 'surface', x: F.x, y: F.y, z: F.z, colorscale: GLASS, colorbar: CB('likelihood'), ...LIGHT,
    hovertemplate: 'day %{x}<br>price $%{y:.2f}<br>%{z:.0f}% as likely as the top price that day<extra></extra>' }, line(q95, THEME_UP, 'high (95%)'), line(q50, '#ffffff', 'middle'), line(q5, THEME_DN, 'low (5%)')],
    L3('trading days ahead', 'price $', 'how likely'), CFG);
  const up = fin.filter(x => x > p0).length / N; $('#mcN').textContent = N.toLocaleString('en-US');
  $('#mcRes').innerHTML = `Starting at <b>$${nf(p0)}</b>, the middle run ends at <b>$${nf(q50[H])}</b> in about 3 months. 9 out of 10 runs ended between <b class="dn">$${nf(q5[H])}</b> and <b class="up">$${nf(q95[H])}</b>. <b>${(up * 100).toFixed(0)}%</b> of runs ended higher than today.`;
}

// ---------- 2 · realized volatility surface ----------
function volSurface(sym, b) {
  const r = rets(b), n = r.length, wins = []; for (let w = 5; w <= Math.min(120, Math.floor(n / 2)); w += 1) wins.push(w);
  const step = Math.max(1, Math.round(n / 420)), xs = [], idx = []; for (let i = n - 1; i >= 20; i -= step) { idx.unshift(i); xs.unshift(b[i + 1].d); }
  const p1 = new Float64Array(n + 1), p2 = new Float64Array(n + 1); r.forEach((x, i) => { p1[i + 1] = p1[i] + x; p2[i + 1] = p2[i] + x * x; });
  const v = (i, w) => { if (i + 1 < w) return null; const s = p1[i + 1] - p1[i + 1 - w], q = p2[i + 1] - p2[i + 1 - w]; return Math.sqrt(Math.max(0, (q - s * s / w) / (w - 1)) * 252) * 100; };
  const z = blur(wins.map(w => idx.map(i => v(i, w))), step > 1 ? 1 : 2);
  Plotly.react('volPlot', [{ type: 'surface', x: xs, y: wins, z, colorscale: HEAT, colorbar: CB('vol %'), connectgaps: false, ...LIGHT,
    hovertemplate: '%{x}<br>%{y}-day window<br>%{z:.1f}% a year<extra></extra>' }], L3('', 'days averaged', 'volatility % / yr', { x: -1.6, y: -1.5, z: .9 }), CFG);
  const hist = []; for (let i = 20; i < n; i++) hist.push(v(i, 20)); const now = v(n - 1, 20), s = [...hist].sort((a, c) => a - c), med = quant(s, .5), rank = s.filter(x => x <= now).length / s.length;
  $('#volRes').innerHTML = `Right now it swings about <b>${now.toFixed(0)}% a year</b> (last 20 days), versus a usual <b>${med.toFixed(0)}%</b>. That is <b class="${rank > .7 ? 'dn' : rank < .3 ? 'up' : 'am'}">${rank > .8 ? 'much wilder than usual' : rank > .6 ? 'a bit wilder than usual' : rank < .2 ? 'much calmer than usual' : rank < .4 ? 'a bit calmer than usual' : 'about normal'}</b> (wilder than ${(rank * 100).toFixed(0)}% of days). Wilder = bigger wins and bigger losses, so smaller positions make sense.`;
}

// ---------- 3 · SMA crossover parameter surface ----------
function strategy(sym, b) {
  const c = b.map(x => x.c), n = c.length, pre = new Float64Array(n + 1); c.forEach((x, i) => pre[i + 1] = pre[i] + x);
  const sma = (i, w) => (pre[i + 1] - pre[i + 1 - w]) / w, maxSlow = Math.min(200, Math.floor(n * .45 / 10) * 10), start = maxSlow + 1;
  const fast = [], slow = []; for (let f = 5; f <= 50; f += 1) fast.push(f); for (let s = 20; s <= maxSlow; s += 2) slow.push(s);
  const dr = c.map((x, i) => i ? x / c[i - 1] - 1 : 0), run = (f, s) => { const out = []; let eq = 1, inMkt = 0; for (let t = start; t < n; t++) { const on = sma(t - 1, f) > sma(t - 1, s); const x = on ? dr[t] : 0; out.push(x); eq *= 1 + x; if (on) inMkt++; } return { sh: mean(out) / (sd(out) || 1e-9) * Math.sqrt(252), tot: eq - 1, time: inMkt / out.length }; };
  const bh = dr.slice(start), bhS = mean(bh) / sd(bh) * Math.sqrt(252), bhT = c[n - 1] / c[start - 1] - 1;
  let best = null; const z = slow.map(s => fast.map(f => { if (s - f < 10) return null; const r = run(f, s); if (!best || r.sh > best.sh) best = { ...r, f, s }; return +r.sh.toFixed(3); }));
  const flat = z.flat().filter(x => x != null), beat = flat.filter(x => x > bhS).length / flat.length, F = refine(fast, slow, blur(z, 2), 3, 3);
  Plotly.react('stPlot', [{ type: 'surface', x: F.x, y: F.y, z: F.z, colorscale: RG, cmid: bhS, colorbar: CB('score'), ...LIGHT,
    hovertemplate: 'fast %{x} / slow %{y}<br>score %{z:.2f}<extra></extra>' },
    { type: 'scatter3d', mode: 'markers+text', x: [best.f], y: [best.s], z: [best.sh], text: ['best'], textposition: 'top center', textfont: { color: '#fff', size: 11 }, marker: { size: 6, color: '#fff', symbol: 'diamond' }, hovertemplate: `best: ${best.f}/${best.s}<br>score ${best.sh.toFixed(2)}<extra></extra>` },
    { type: 'surface', x: [fast[0], fast.at(-1)], y: [slow[0], slow.at(-1)], z: [[bhS, bhS], [bhS, bhS]], opacity: .16, showscale: false, colorscale: [[0, '#ffffff'], [1, '#ffffff']], hovertemplate: `just holding: ${bhS.toFixed(2)}<extra></extra>` }],
    L3('fast average (days)', 'slow average (days)', 'score (Sharpe)'), CFG);
  $('#stRes').innerHTML = `Best pair on the past: <b>${best.f}-day / ${best.s}-day</b>, score <b>${best.sh.toFixed(2)}</b> and <b class="${cls(best.tot)}">${pc(best.tot)}</b> total, in the market ${(best.time * 100).toFixed(0)}% of the time. Just holding scored <b>${bhS.toFixed(2)}</b> and made <b class="${cls(bhT)}">${pc(bhT)}</b>. ` +
    `<b class="${beat > .6 ? 'up' : beat < .3 ? 'dn' : 'am'}">${(beat * 100).toFixed(0)}% of the pairs beat just holding</b> on risk-adjusted score${beat < .3 ? ', so this rule mostly did not help here' : beat > .6 ? ', so the rule helped broadly, not just at one lucky setting' : ', so results depend a lot on the setting'}. The faint white sheet is "just holding".`;
}

// ---------- 4 · portfolio cloud + 5 · correlation ----------
function portfolio(names, data, rf) {
  const maps = data.map(b => new Map(b.slice(1).map((x, i) => [x.d, x.c / b[i].c - 1]))), dates = [...maps[0].keys()].filter(d => maps.every(m => m.has(d)));
  if (dates.length < 60) throw new Error('The basket does not share enough history.');
  const k = names.length, X = maps.map(m => dates.map(d => m.get(d))), mu = X.map(x => mean(x) * 252), cov = X.map((a, i) => X.map((c, j) => { const ma = mean(a), mc = mean(c); let s = 0; for (let t = 0; t < a.length; t++) s += (a[t] - ma) * (c[t] - mc); return s / (a.length - 1) * 252; }));
  const ev = w => { let r = 0, v = 0; for (let i = 0; i < k; i++) { r += w[i] * mu[i]; for (let j = 0; j < k; j++) v += w[i] * w[j] * cov[i][j]; } const vol = Math.sqrt(v); return { w, r, vol, sh: (r - rf) / vol }; };
  const R = rng(19), P = []; for (let i = 0; i < 20000; i++) { const conc = R() < .5 ? 1 : 3; let w = names.map(() => (-Math.log(1 - R())) ** conc), s = w.reduce((a, c) => a + c, 0); P.push(ev(w.map(x => x / s))); }
  const best = P.reduce((a, c) => c.sh > a.sh ? c : a), calm = P.reduce((a, c) => c.vol < a.vol ? c : a), eq = ev(names.map(() => 1 / k));
  const mk = (p, sym, col, name) => ({ type: 'scatter3d', mode: 'markers+text', x: [p.vol * 100], y: [p.r * 100], z: [p.sh], text: [name], textposition: 'top center', textfont: { color: '#fff', size: 11 }, marker: { size: 7, color: col, symbol: sym, line: { color: '#000', width: 1 } }, hovertemplate: `${name}<br>risk %{x:.1f}%<br>return %{y:.1f}%<br>score %{z:.2f}<extra></extra>` });
  Plotly.react('pfPlot', [{ type: 'scatter3d', mode: 'markers', x: P.map(p => p.vol * 100), y: P.map(p => p.r * 100), z: P.map(p => p.sh), marker: { size: 1.3, color: P.map(p => p.sh), colorscale: GLASS, opacity: .75, colorbar: CB('score') },
    hovertemplate: 'risk %{x:.1f}%<br>return %{y:.1f}%<br>score %{z:.2f}<extra></extra>' }, mk(best, 'diamond', '#ffffff', 'best score'), mk(calm, 'circle', '#5aa7ff', 'calmest'), mk(eq, 'x', '#ffd23f', 'equal split')],
    L3('risk (swings % / yr)', 'return % / yr', 'score (Sharpe)'), CFG);
  const top = p => p.w.map((w, i) => [names[i], w]).sort((a, c) => c[1] - a[1]).filter(x => x[1] >= .05).slice(0, 3).map(x => `${x[0]} ${(x[1] * 100).toFixed(0)}%`).join(', ');
  $('#pfRes').innerHTML = `Out of 20,000 mixes, the <b>best score</b> was mostly <b>${top(best)}</b>: about <b class="${cls(best.r)}">${pc(best.r)}</b> a year with ${(best.vol * 100).toFixed(0)}% swings. The <b>calmest</b> mix (${top(calm)}) swung ${(calm.vol * 100).toFixed(0)}%. An equal split scored ${eq.sh.toFixed(2)} vs ${best.sh.toFixed(2)} for the best.`;
  const row = (n, p) => `<tr><td><b>${n}</b></td>${p.w.map(w => `<td class="${w >= .2 ? 'up' : w < .03 ? 'dim' : ''}">${(w * 100).toFixed(0)}</td>`).join('')}<td>${pc(p.r)}</td><td>${(p.vol * 100).toFixed(1)}%</td><td>${p.sh.toFixed(2)}</td></tr>`;
  $('#pfTable').innerHTML = `<tr><th>Mix</th>${names.map(n => `<th>${esc(n)}</th>`).join('')}<th>Return</th><th>Risk</th><th>Score</th></tr>` + row('◆ Best score', best) + row('● Calmest', calm) + row('✕ Equal split', eq) +
    `<tr><td class="dim">each alone</td>${names.map((n, i) => `<td class="dim">${pc(mu[i], 0)}</td>`).join('')}<td></td><td></td><td></td></tr>`;
  // correlation
  const sdv = cov.map((r, i) => Math.sqrt(r[i])), C = cov.map((r, i) => r.map((v, j) => v / (sdv[i] * sdv[j])));
  Plotly.react('coPlot', [{ type: 'heatmap', x: names, y: names, z: C, zmin: -1, zmax: 1, colorscale: [[0, THEME_DN], [.5, TRON ? '#04161d' : '#111827'], [1, THEME_UP]], colorbar: CB(''), text: C.map(r => r.map(v => v.toFixed(2))), texttemplate: k <= 10 ? '%{text}' : '', textfont: { size: 9 }, hovertemplate: '%{y} & %{x}: %{z:.2f}<extra></extra>' }],
    { paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', font: { color: FONT_C, family: 'JetBrains Mono, ui-monospace, monospace', size: 10 }, margin: { l: 50, r: 10, t: 6, b: 40 }, yaxis: { autorange: 'reversed' } }, CFG);
  let hi = [null, null, -2], lo = [null, null, 2], sum = 0, cnt = 0; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) { const v = C[i][j]; sum += v; cnt++; if (v > hi[2]) hi = [names[i], names[j], v]; if (v < lo[2]) lo = [names[i], names[j], v]; }
  const avg = sum / cnt;
  $('#coRes').innerHTML = `On average your stocks move together at <b>${avg.toFixed(2)}</b> (${avg > .6 ? 'very alike: they will mostly rise and fall together' : avg > .35 ? 'fairly alike' : 'well spread out'}). Most alike: <b>${esc(hi[0])} & ${esc(hi[1])}</b> (${hi[2].toFixed(2)}). Least alike: <b>${esc(lo[0])} & ${esc(lo[1])}</b> (${lo[2].toFixed(2)}).`;
}

// ---------- run ----------
let seq = 0;
async function run() {
  const my = ++seq, sym = $('#qSym').value.trim().toUpperCase(), range = $('#qRange').value, rf = (+$('#qRf').value || 0) / 100;
  const names = [...new Set($('#qBasket').value.toUpperCase().split(/[\s,]+/).filter(s => SYMRE.test(s)))].slice(0, 12);
  if (!SYMRE.test(sym)) return;
  const st = $('#status'), ban = $('#banner'); st.textContent = 'crunching…'; ban.style.display = 'none';
  history.replaceState(null, '', '?sym=' + encodeURIComponent(sym));
  const fail = (id, e) => { $(id).innerHTML = `<span class="am">${esc(e.message)}</span>`; };
  try {
    if (typeof Plotly === 'undefined') throw new Error('The 3D chart library could not load. Check your internet connection and reload.');
    const [b, spy] = await Promise.all([bars(sym, range), sym === 'SPY' ? null : bars('SPY', range).catch(() => null)]); if (my !== seq) return;
    report(sym, b, spy, rf);
    for (const [fn, id] of [[monteCarlo, '#mcRes'], [volSurface, '#volRes'], [strategy, '#stRes']]) { try { fn(sym, b); } catch (e) { fail(id, e); } await new Promise(r => setTimeout(r, 0)); }
    if (names.length >= 2) {
      const got = await Promise.all(names.map(n => bars(n, range).then(d => [n, d]).catch(() => null))); if (my !== seq) return;
      const ok = got.filter(Boolean); try { if (ok.length < 2) throw new Error('Need at least 2 stocks with data in the basket.'); portfolio(ok.map(x => x[0]), ok.map(x => x[1]), rf); } catch (e) { fail('#pfRes', e); fail('#coRes', e); }
    } else { fail('#pfRes', new Error('Add at least 2 stocks to the basket.')); }
    st.textContent = `${sym} · ${b.length} days · done`;
  } catch (e) {
    st.textContent = 'error'; ban.style.display = 'block';
    ban.innerHTML = /Failed to fetch|NetworkError/.test(e.message) ? '<b>The data server is not running.</b> Open the Trader Workstation app (or double-click “Start Trader Workstation.command”), then reload.' : esc(e.message);
  }
}
$('#qSym').value = (new URLSearchParams(location.search).get('sym') || LSget('sym', 'SPY')).toUpperCase();
$('#qBasket').value = LSget('watch', ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AMD', 'GOOGL']).filter(s => SYMRE.test(s) && !/[\^=]/.test(s)).slice(0, 10).join(', ');
$('#ctl').onsubmit = e => { e.preventDefault(); run(); };
$('#qRange').onchange = run;
run();
