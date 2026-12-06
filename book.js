// Trade Book page: every trade and what it gained or lost. It only reads; it never places, changes or cancels an order.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = (k, d) => { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const usd = (n, d = 2) => n == null || !isFinite(n) ? '—' : '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = n => n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + usd(n);
const ud = n => n > 0 ? 'up' : n < 0 ? 'dn' : 'm';
const gl = n => `<span class="${ud(n)}">${sgn(n)}</span>`;
const pc = x => x == null || !isFinite(x) ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(2) + '%';
const px = n => n == null || !isFinite(n) ? '—' : usd(n, n < 1 ? 4 : 2);
const sh = n => Number.isInteger(n) ? String(n) : String(+n.toFixed(4));
const tf = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayF = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const when = t => t ? tf.format(t) : '—';
const held = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h'; };
const nyDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const s = n => n === 1 ? '' : 's';
const WHO = { auto: '<span class="tag au">AUTOPILOT</span>', you: '<span class="tag">YOU</span>', other: '<span class="tag">OUTSIDE THE APP</span>' };
const HOW = { goal: 'goal reached', stop: 'stop hit', sold: 'sold at the market price' };

const B = { acct: LS('book.acct', ''), alp: null, connected: false, err: '', book: null, q: {} };

// ---------- the practice account kept on this Mac (the Workstation's paper trades), put into the same shape the broker uses ----------
async function localBook() {
  const tr = LS('trades', []), cfg = LS('cfg', {}), budget = +cfg.budget || 5000, cash = +LS('cash', budget);
  const open = tr.filter(t => t.status === 'open'), syms = [...new Set(open.map(t => t.sym))].slice(0, 20);
  if (syms.length) try {
    const j = await (await fetch(`/api/spark?symbols=${syms.map(encodeURIComponent).join(',')}&range=1d&interval=5m`)).json();
    for (const [k, d] of Object.entries(j || {})) { const cl = (d.close || []).filter(x => x != null); if (cl.length) B.q[k] = { price: cl.at(-1), prev: d.chartPreviousClose ?? d.previousClose }; }
  } catch (e) {}
  const iso = t => new Date(t).toISOString(), acts = [], orders = [], pos = new Map(), today = nyDay(Date.now());
  for (const t of tr) {
    if (!(t.qty > 0) || !(t.entry > 0) || !t.entryT) continue;
    acts.push({ activity_type: 'FILL', order_id: 'b' + t.id, symbol: t.sym, side: 'buy', qty: t.qty, price: t.entry, transaction_time: iso(t.entryT) });
    const o = { id: 'b' + t.id, symbol: t.sym, side: 'buy', type: 'market', status: 'filled', filled_qty: t.qty, client_order_id: 'tws-local', legs: [] }; orders.push(o);
    if (t.status === 'closed' && t.exit > 0 && t.exitT) {
      acts.push({ activity_type: 'FILL', order_id: 's' + t.id, symbol: t.sym, side: 'sell', qty: t.qty, price: t.exit, transaction_time: iso(t.exitT) });
      o.legs.push({ id: 's' + t.id, symbol: t.sym, side: 'sell', type: t.reason === 'target' ? 'limit' : t.reason === 'stop' ? 'stop' : 'market', status: 'filled', filled_qty: t.qty });
    } else if (t.status === 'open') {
      o.legs.push({ id: 'g' + t.id, symbol: t.sym, side: 'sell', type: 'limit', status: 'new', filled_qty: 0, limit_price: t.target }, { id: 'x' + t.id, symbol: t.sym, side: 'sell', type: 'stop', status: 'held', filled_qty: 0, stop_price: t.stop });
      const q = B.q[t.sym], p = q?.price ?? t.entry, P = pos.get(t.sym) || { symbol: t.sym, qty: 0, cost: 0, price: p, intraday: 0 };
      P.qty += t.qty; P.cost += t.qty * t.entry; P.intraday += t.qty * (p - (t.date === today || !q?.prev ? t.entry : q.prev)); pos.set(t.sym, P);
    }
  }
  const positions = [...pos.values()].map(P => ({ symbol: P.symbol, qty: P.qty, avg_entry_price: P.cost / P.qty, current_price: P.price, market_value: P.qty * P.price,
    unrealized_pl: P.qty * P.price - P.cost, unrealized_plpc: P.qty * P.price / P.cost - 1, unrealized_intraday_pl: P.intraday }));
  const mv = positions.reduce((a, p) => a + p.market_value, 0);
  const book = Ledger.build({ account: { equity: cash + mv, last_equity: 0, cash }, positions, activities: acts, orders, complete: true });
  book.mode = 'local'; book.budget = budget; return book;
}

// ---------- load ----------
async function load() {
  B.err = '';
  try {
    const r = await fetch('/api/broker/book', { headers: { 'X-TWS': '1' } }), j = await r.json();
    if (r.ok) { B.alp = j; B.connected = true; }
    else if (/No broker/i.test(j.error || '')) { B.alp = null; B.connected = false; }
    else { B.connected = true; B.err = j.error || 'The broker did not answer.'; }
  } catch (e) { B.err = 'The app\'s server is not answering.'; }
  const hasLocal = LS('trades', []).length > 0;
  if (B.acct !== 'alpaca' && B.acct !== 'local') B.acct = B.connected ? 'alpaca' : 'local';
  if (B.acct === 'alpaca' && !B.connected) B.acct = 'local';
  const book = B.acct === 'alpaca' ? B.alp : await localBook();
  if (book) B.book = book;
  B.showSwitch = B.connected && (hasLocal || B.acct === 'local');
  render();
}

// ---------- draw the page ----------
function acctName(mode) { return mode === 'live' ? 'ALPACA LIVE ACCOUNT · REAL MONEY' : mode === 'paper' ? 'ALPACA PRACTICE ACCOUNT' : 'PRACTICE ACCOUNT ON THIS MAC'; }
function render() {
  const b = B.book, mode = B.acct === 'alpaca' ? (B.alp?.mode || 'paper') : 'local';
  $('#acctName').textContent = acctName(mode); $('#acctName').style.color = mode === 'live' ? 'var(--pk)' : '#fff';
  $('#accts').innerHTML = B.showSwitch ? `<button class="k ${B.acct === 'alpaca' ? 'on' : ''} ${B.alp?.mode === 'live' ? 'real' : ''}" data-acct="alpaca">${B.alp?.mode === 'live' ? 'ALPACA · REAL MONEY' : 'ALPACA PRACTICE'}</button><button class="k ${B.acct === 'local' ? 'on' : ''}" data-acct="local">PRACTICE ON THIS MAC</button>` : '';
  $('#msg').textContent = B.err ? B.err + ' Showing the last numbers I have.' : '';
  if (!b) { $('#read').textContent = B.err || 'Reading your trades…'; return; }
  const t = b.totals, st = b.stats, n = b.open.length;

  // scoreboard
  $('#stV').textContent = usd(b.account.equity); $('#stT').textContent = sgn(t.total); $('#stTw').className = ud(t.total) === 'm' ? '' : ud(t.total);
  $('#stD').textContent = sgn(t.day); $('#stDw').className = ud(t.day) === 'm' ? '' : ud(t.day);
  $('#stO').textContent = n; $('#stC').textContent = st.closed; $('#stW').textContent = st.closed ? `${st.wins} of ${st.closed}` : '—';

  // the score, in plain words
  const start = mode === 'local' ? b.budget : b.paidIn, ofStart = start > 0 ? ` (${pc(t.total / start).replace(/^[+−]/, '')} of the ${usd(start)} you started with)` : '';
  let read;
  if (!st.closed && !n) read = 'No trades yet. When you or Autopilot buy something, it shows up here with its gain or loss.';
  else {
    read = t.total === 0 ? 'You are <b>even</b> overall.' : `You are <b class="${ud(t.total)}">${t.total > 0 ? 'up' : 'down'} ${usd(t.total)}</b> overall${ofStart}.`;
    read += st.closed ? ` The ${st.closed} trade${s(st.closed)} you have sold ${t.realized === 0 ? 'came out even' : `${t.realized > 0 ? 'made' : 'lost'} <b>${usd(t.realized)}</b> in total`}: ${st.wins} won, ${st.losses} lost${st.even ? `, ${st.even} even` : ''}.` : ' Nothing has been sold yet.';
    if (n) read += ` The ${n} trade${s(n)} you still hold ${n === 1 ? 'is' : 'are'} ${t.open === 0 ? 'even' : `<b>${t.open > 0 ? 'up' : 'down'} ${usd(t.open)}</b>`} right now. That part is not final: it moves with the price until you sell.`;
    if (Math.abs(t.extra) >= 0.01) read += ` Dividends, interest and fees ${t.extra > 0 ? 'added' : 'took'} ${usd(t.extra)}.`;
    if (st.closed && st.closed < 20) read += ` With only ${st.closed} finished trade${s(st.closed)}, the win rate does not tell you much yet.`;
    if (b.gaps) read += ' Some shares were sold that this record never shows being bought (older history, or a short sale), so those sales are left out of the totals for closed trades.';
  }
  $('#read').innerHTML = read;
  const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  $('#score').innerHTML = row('Trades finished', st.closed) + row('Won · lost · even', `<span class="up">${st.wins}</span> · <span class="dn">${st.losses}</span> · ${st.even}`) +
    row('Win rate', st.winRate == null ? '—' : Math.round(st.winRate * 100) + '%') + row('Average win', st.avgWin == null ? '—' : gl(st.avgWin)) + row('Average loss', st.avgLoss == null ? '—' : gl(st.avgLoss)) +
    row('Best trade', st.best ? `${esc(st.best.sym)} ${gl(st.best.pl)}` : '—') + row('Worst trade', st.worst ? `${esc(st.worst.sym)} ${gl(st.worst.pl)}` : '—') +
    (mode !== 'local' ? row('Placed by Autopilot', st.auto ? `${st.auto} trade${s(st.auto)} · ${gl(st.autoPl)}` : 'none yet') : '') +
    row('Gain / loss from sold trades', gl(t.realized)) + row('Gain / loss on trades still open', gl(t.open)) +
    row(mode === 'local' ? 'Account size you set' : mode === 'paper' ? 'Practice money put in' : 'Money put in', usd(start)) + row('Cash not in a trade', usd(b.account.cash));
  $('#daysWrap').style.display = b.days.length ? '' : 'none';
  const mx = Math.max(1, ...b.days.map(d => Math.abs(d.pl)));
  $('#days').innerHTML = b.days.slice(0, 8).map(d => `<div class="day"><span class="m">${dayF.format(new Date(d.day + 'T12:00:00Z'))}</span><span class="d">${d.n} trade${s(d.n)}</span><span class="sb"><s class="${d.pl < 0 ? 'dn' : ''}" style="width:${Math.abs(d.pl) / mx * 50}%"></s></span><b>${gl(d.pl)}</b></div>`).join('');

  // open trades
  $('#oSum').innerHTML = n ? `${n} open · ${gl(t.open)} right now` : '';
  $('#open').innerHTML = n ? `<table><tr><th>STOCK</th><th>SHARES</th><th>PAID EACH</th><th>PRICE NOW</th><th>GAIN / LOSS</th><th>TODAY</th><th class="l">STOP · WHERE THE PRICE IS · GOAL</th><th>IF THE STOP HITS</th><th>IF THE GOAL HITS</th><th>BOUGHT</th><th>BY</th></tr>` + b.open.map(p => {
    let trk = '<span class="d">no stop or goal waiting</span>';
    if (p.stop && p.goal && p.goal > p.stop) { const f = v => Math.max(0, Math.min(100, (v - p.stop) / (p.goal - p.stop) * 100)).toFixed(1) + '%';
      trk = `<div class="trk" style="--e:${f(p.avg)};--p:${f(p.price)};--c:${p.pl >= 0 ? 'var(--gr)' : 'var(--pk)'}"><u></u><s></s></div><div class="trl"><span class="dn">stop ${px(p.stop)}</span><span class="up">goal ${px(p.goal)}</span></div>`; }
    else if (p.stop || p.goal) trk = `<span class="m">${p.stop ? 'stop ' + px(p.stop) : ''}${p.goal ? 'goal ' + px(p.goal) : ''}</span>`;
    return `<tr data-sym="${esc(p.sym)}" title="Click to look at ${esc(p.sym)}"><td><b>${esc(p.sym)}</b></td><td>${sh(p.qty)}</td><td>${px(p.avg)}</td><td class="w">${px(p.price)}</td><td><span class="big">${gl(p.pl)}</span><small class="${ud(p.plpc)}">${pc(p.plpc)}</small></td><td>${gl(p.today)}</td><td class="l">${trk}</td><td>${p.atStop == null ? '—' : gl(p.atStop)}</td><td>${p.atGoal == null ? '—' : gl(p.atGoal)}</td><td class="m">${when(p.opened)}</td><td>${WHO[p.who] || ''}</td></tr>`;
  }).join('') + '</table>' : `<div class="none">Nothing open right now.<br>${mode === 'local' ? 'Paper trades you place in the Workstation show up here.' : 'When Autopilot or you buy on this account, the trade shows up here until it is sold.'}</div>`;

  // closed trades
  $('#cSum').innerHTML = st.closed ? `${st.closed} finished · ${gl(t.realized)} in total` : '';
  $('#closed').innerHTML = st.closed ? `<table><tr><th>SOLD</th><th class="l">STOCK</th><th>SHARES</th><th>BOUGHT AT</th><th>SOLD AT</th><th>GAIN / LOSS</th><th class="l">HOW IT ENDED</th><th>HELD FOR</th><th>BY</th></tr>` + b.closed.map(c =>
    `<tr data-sym="${esc(c.sym)}" title="Bought ${when(c.opened)} · click to look at ${esc(c.sym)}"><td class="m">${when(c.closed)}</td><td class="l"><b>${esc(c.sym)}</b></td><td>${sh(c.qty)}</td><td>${px(c.buy)}</td><td>${px(c.sell)}</td><td><span class="big">${gl(c.pl)}</span><small class="${ud(c.plpc)}">${pc(c.plpc)}</small></td><td class="l"><span class="how ${c.how}">${HOW[c.how] || ''}</span></td><td class="m">${held(c.closed - c.opened)}</td><td>${WHO[c.who] || ''}</td></tr>`).join('') + '</table>'
    : '<div class="none">No finished trades yet.<br>A trade lands here once it is sold: at its goal, at its stop, or by hand.</div>';

  // activity
  const what = a => a.kind === 'buy' ? `<span class="tg bl">BOUGHT</span> ${sh(a.qty)} <b class="w">${esc(a.sym)}</b> at ${px(a.price)} ${a.who === 'auto' ? '<span class="o">· Autopilot</span>' : ''}`
    : a.kind === 'sell' ? `<span class="tg ${a.pl > 0 ? 'gr' : a.pl < 0 ? 'pk' : 'yl'}">SOLD</span> ${sh(a.qty)} <b class="w">${esc(a.sym)}</b> at ${px(a.price)} · ${HOW[a.how] || ''}${a.pl == null ? '' : ' · ' + gl(a.pl)}`
    : a.kind === 'cash' ? `<span class="tg yl">${a.amount >= 0 ? (mode === 'paper' ? 'PRACTICE MONEY ADDED' : 'MONEY ADDED') : 'MONEY TAKEN OUT'}</span> ${usd(a.amount)}`
    : a.kind === 'other' ? `<span class="tg yl">${{ DIV: 'DIVIDEND', INT: 'INTEREST', FEE: 'FEE' }[a.type] || esc(a.type)}</span> ${a.sym ? esc(a.sym) + ' ' : ''}${gl(a.amount)}`
    : a.kind === 'dead' ? `<span class="m">${a.side === 'buy' ? 'Buy' : 'Sell'} order for ${sh(a.qty)} ${esc(a.sym)} was ${a.status === 'rejected' ? 'turned down by the broker' : a.status === 'expired' ? 'never filled and ran out' : 'cancelled'}</span>`
    : `<span class="tg yl">WAITING</span> ${a.side === 'buy' ? 'buy' : 'sell'} order for ${sh(a.qty)} <b class="w">${esc(a.sym)}</b> has not filled yet`;
  $('#act').innerHTML = b.activity.length ? b.activity.map(a => `<div><span>${when(a.t)}</span><span>${what(a)}</span></div>`).join('') : '<div class="none" style="display:block">Nothing has happened in this account yet.</div>';

  $('#cAge').textContent = 'checked ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(b.at) + ' ET';
  $('#cFrom').textContent = 'From ' + when(b.curve[0].t) + ' to now';
  $('#foot').textContent = 'Educational, not financial advice. This page only reads your trades. It never places, changes or cancels an order. ' + (mode === 'paper' ? 'This is Alpaca\'s practice account: the money is pretend, fills are simulated and there are no fees. Real trading has fees and often worse prices, so real results would be a little lower.'
    : mode === 'live' ? 'This is a real-money account. Numbers come from Alpaca and can lag by a few seconds.' : 'These are paper trades kept on this Mac, filled at free prices that can be late, with no fees. Real results would be a little lower.');
  draw();
}

// ---------- gain and loss over time ----------
const themeTok = (name, fallback) => (window.NAV && NAV.tok ? NAV.tok(name, fallback) : fallback);   // theme colours (tron.css tokens), else this page's own
const THEME_UP = themeTok('gain', '#4be3a0'), THEME_DN = themeTok('loss', '#ff5c8a');
const cv = $('#curve'), cx = cv.getContext('2d'); let geo = null;
function draw() {
  const b = B.book; if (!b) return; const r = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  cx.setTransform(r, 0, 0, r, 0, 0); cx.clearRect(0, 0, w, h);
  const P = b.curve, L = 10, R = w - 84, T = 16, Bt = h - 12, vs = P.map(p => p.v), lo = Math.min(0, ...vs), hi = Math.max(0, ...vs), pad = Math.max((hi - lo) * .18, 4);
  const t0 = P[0].t, t1 = P.at(-1).t, X = t => L + (t1 > t0 ? (t - t0) / (t1 - t0) : 1) * (R - L), Y = v => Bt - (v - lo + pad) / (hi - lo + 2 * pad) * (Bt - T);
  cx.font = '10px JetBrains Mono, monospace'; cx.textBaseline = 'middle'; cx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = lo - pad + (hi - lo + 2 * pad) * i / 4; cx.strokeStyle = themeTok('ch-grid', '#141b29'); cx.beginPath(); cx.moveTo(L, Y(v)); cx.lineTo(R, Y(v)); cx.stroke(); cx.fillStyle = themeTok('ch-text', '#5f6d84'); cx.fillText(sgn(Math.round(v * 100) / 100), R + 8, Y(v)); }
  cx.strokeStyle = themeTok('ch-edge', '#3a4a66'); cx.setLineDash([2, 4]); cx.beginPath(); cx.moveTo(L, Y(0)); cx.lineTo(R, Y(0)); cx.stroke(); cx.setLineDash([]);
  const end = P.at(-1), col = end.v > 0 ? THEME_UP : end.v < 0 ? THEME_DN : '#93a1b6', last = P.at(-2);
  // the finished part: a step at each sale
  const path = () => { cx.beginPath(); cx.moveTo(X(t0), Y(0)); for (let i = 1; i < P.length - 1; i++) { cx.lineTo(X(P[i].t), Y(P[i - 1].v)); cx.lineTo(X(P[i].t), Y(P[i].v)); } };
  path(); cx.lineTo(X(t1), Y(end.v)); cx.lineTo(X(t1), Y(0)); cx.closePath();
  const g = cx.createLinearGradient(0, T, 0, Bt); g.addColorStop(0, end.v >= 0 ? 'rgba(75,227,160,.22)' : 'rgba(255,92,138,.02)'); g.addColorStop(1, end.v >= 0 ? 'rgba(75,227,160,.02)' : 'rgba(255,92,138,.22)'); cx.fillStyle = g; cx.fill();
  cx.shadowColor = col; cx.shadowBlur = 8; cx.strokeStyle = col; cx.lineWidth = 1.8; cx.lineJoin = 'round'; path(); cx.stroke();
  // the part still open: from the last sale to right now
  cx.setLineDash([5, 4]); cx.beginPath(); cx.moveTo(X(last.t), Y(last.v)); cx.lineTo(X(t1), Y(end.v)); cx.stroke(); cx.setLineDash([]); cx.shadowBlur = 0;
  for (let i = 1; i < P.length - 1; i++) { if (P[i].hold) continue; const d = P[i].v - P[i - 1].v; cx.fillStyle = d >= 0 ? THEME_UP : THEME_DN; cx.beginPath(); cx.arc(X(P[i].t), Y(P[i].v), 3, 0, 7); cx.fill(); }
  const k = (performance.now() % 1600) / 1600; cx.strokeStyle = col; cx.globalAlpha = 1 - k; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(X(t1), Y(end.v), 4 + k * 12, 0, 7); cx.stroke(); cx.globalAlpha = 1;
  cx.fillStyle = col; cx.beginPath(); cx.arc(X(t1), Y(end.v), 4, 0, 7); cx.fill();
  cx.fillStyle = '#fff'; cx.font = '800 12px JetBrains Mono, monospace'; cx.textAlign = 'right'; cx.fillText(sgn(end.v) + '  now', X(t1) - 10, Math.max(T, Y(end.v) - 14)); cx.textAlign = 'left';
  geo = { P, X, Y };
}
cv.addEventListener('mousemove', e => {
  if (!geo) return; const r = cv.getBoundingClientRect(), x = e.clientX - r.left, tip = $('#ctip');
  let best = 0, bd = 1e9; geo.P.forEach((p, i) => { const d = Math.abs(geo.X(p.t) - x); if (d < bd) { bd = d; best = i; } });
  const p = geo.P[best], prev = geo.P[best - 1];
  tip.innerHTML = p.now ? `Right now · ${gl(p.v)} with open trades counted` : best === 0 ? `${when(p.t)} · the start` : p.hold ? `${when(p.t)} · bought the oldest trade you still hold` : `${when(p.t)} · sold ${esc(p.sym)} ${gl(p.v - prev.v)} · total ${gl(p.v)}`;
  tip.style.display = 'block'; tip.style.left = Math.min(geo.X(p.t) + 12, r.width - tip.offsetWidth - 6) + 'px'; tip.style.top = Math.max(4, geo.Y(p.v) - 30) + 'px';
});
cv.addEventListener('mouseleave', () => { $('#ctip').style.display = 'none'; });

// ---------- wiring ----------
document.addEventListener('click', e => {
  const a = e.target.closest('[data-acct]'); if (a) { B.acct = a.dataset.acct; try { localStorage.setItem('tws.book.acct', JSON.stringify(B.acct)); } catch (x) {} B.book = null; geo = null; $('#ctip').style.display = 'none'; load(); return; }
  const row = e.target.closest('tr[data-sym]'); if (row) location.href = '/terminal?sym=' + encodeURIComponent(row.dataset.sym);
});
const clockF = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
setInterval(() => { $('#clock').textContent = clockF.format(Date.now()) + ' ET'; }, 1000);
(function loop() { draw(); requestAnimationFrame(loop); })();
setInterval(draw, 1000);                                                        // keeps the picture current where animation frames are paused
window.addEventListener('resize', draw);
load(); setInterval(load, 10000);
