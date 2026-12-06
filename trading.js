// Live Trading page: watch the agents find ideas, watch prices, buy, hold and sell, as it happens.
// Everything shown is real: what Autopilot saw at its last look (/api/auto/status), the trades at Alpaca (/api/broker/book) and the last research run.
// The only thing this page can change is the Autopilot switch, which asks first and works on the practice account only.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = (k, d) => { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const usd = (n, d = 2) => n == null || !isFinite(n) ? '—' : '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = n => n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + usd(n);
const ud = n => n > 0 ? 'up' : n < 0 ? 'dn' : 'm';
const gl = n => `<span class="${ud(n)}">${sgn(n)}</span>`;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const s = n => n === 1 ? '' : 's';
const NY = 'America/New_York';
const tSec = new Intl.DateTimeFormat('en-US', { timeZone: NY, hour: 'numeric', minute: '2-digit', second: '2-digit' });
const tMin = new Intl.DateTimeFormat('en-US', { timeZone: NY, hour: 'numeric', minute: '2-digit' });
const tDay = new Intl.DateTimeFormat('en-US', { timeZone: NY, weekday: 'short', hour: 'numeric', minute: '2-digit' });
const tOld = new Intl.DateTimeFormat('en-US', { timeZone: NY, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const nyDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: NY });
const nyParts = new Intl.DateTimeFormat('en-US', { timeZone: NY, hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit' });
const nyNow = () => { const p = {}; for (const x of nyParts.formatToParts(new Date())) p[x.type] = x.value; return { min: (+p.hour % 24) * 60 + +p.minute, wd: p.weekday }; };
const hm = v => { const m = /^(\d{1,2}):(\d\d)$/.exec(String(v || '')); return m ? +m[1] * 60 + +m[2] : null; };
const clock12 = v => { const m = hm(v); if (m == null) return String(v || ''); const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const HOW = { goal: 'goal reached', stop: 'stop hit', sold: 'sold at the market price' };
const WHO = { auto: '<span class="tag au">AUTOPILOT</span>', you: '<span class="tag">YOU</span>', other: '<span class="tag">OUTSIDE THE APP</span>' };
const SYMRE = /^[A-Z][A-Z0-9.-]{0,9}$/;

const T = { a: null, book: null, br: null, ag: null, check: null, looks: [], runs: [], seenLook: 0, seenEv: null, err: '' };
async function api(url, body) {
  const r = await fetch(url, body === undefined ? { headers: { 'X-TWS': '1' } } : { method: 'POST', headers: { 'X-TWS': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j;
}
let msgT = 0; function say(text, cls) { const m = $('#msg'); m.textContent = text; m.className = cls || ''; m.style.opacity = 1; clearTimeout(msgT); msgT = setTimeout(() => { m.style.opacity = 0; }, 7000); }
const marketOpen = () => { const c = T.br?.clock; if (c) return !!c.is_open; const n = nyNow(); return !['Sat', 'Sun'].includes(n.wd) && n.min >= 570 && n.min < 960; };
const limits = () => T.a?.limits || T.check?.limits || null;

// ---------- keep rows on screen between updates, so a dot glides to its new place ----------
function sync(box, items, cls, make, fill) {
  const have = new Map([...box.children].map(e => [e.dataset.id, e]));
  items.forEach((it, k) => { let e = have.get(it.id); if (!e) { e = document.createElement('div'); e.className = cls; e.dataset.id = it.id; e.innerHTML = make(it); box.appendChild(e); setTimeout(() => e.classList.add('in'), 40); }
    have.delete(it.id); e.style.order = k; fill(e, it); });
  for (const e of have.values()) e.remove();
}
function setState(e, base, state) { const keep = e.classList.contains('in') ? ' in' : ''; e.className = base + keep + (state ? ' ' + state : ''); }

// ---------- 02 waiting to buy ----------
const RANK = { bought: 0, buy: 1, wait: 2, thin: 3, small: 3, budget: 3, ran: 4, noprice: 5, off: 6 };
const CHIP = { wait: 'WAITING', near: 'CLOSE', bought: 'BOUGHT', ran: 'RAN PAST', off: 'IDEA OFF', thin: 'TOO LITTLE LEFT', small: 'TOO SMALL', budget: 'OVER LOSS LIMIT', noprice: 'NO PRICE' };
const DOT = { wait: '#fff', near: 'var(--or)', buy: 'var(--gr)', bought: 'var(--gr)', ran: 'var(--yl)', thin: 'var(--yl)', small: 'var(--yl)', budget: 'var(--yl)', off: 'var(--pk)', noprice: 'var(--dim)' };
const SUB = { ran: 'too far past its buy level', off: 'fell under its stop', thin: 'too little left to gain', small: 'too small for your limits', budget: 'over the loss limit today', noprice: 'no price yet' };
const isNear = r => r.verdict === 'wait' && r.gap > -.003;
function lanes(a) {
  const rows = [...(a.watch || [])].sort((x, y) => (RANK[x.verdict] ?? 9) - (RANK[y.verdict] ?? 9) || (x.verdict === 'wait' ? y.gap - x.gap : y.score - x.score));
  sync($('#lanes'), rows, 'lane', r => `<div class="who"><b>${esc(r.sym)}</b><i>${r.score}</i><small>${esc(r.setup)}</small></div>
    <div><div class="rail"><u></u><s></s></div><div class="marks"><span class="ml"></span><span class="mb"></span></div></div>
    <div class="px"><b></b><small></small></div><div class="chip"></div>`, (e, r) => {
    const st = isNear(r) ? 'near' : r.verdict, hi = r.trigger + r.risk * .8;                 // the rail runs from the stop to a little past the no-chase line, so every buy mark lines up
    setState(e, 'lane', st); e.dataset.sym = r.sym;
    e.style.setProperty('--p', (r.price == null ? 1.5 : clamp((r.price - r.stop) / (hi - r.stop), .015, .985) * 100).toFixed(2) + '%'); e.style.setProperty('--c', DOT[st] || '#fff');
    const pb = e.querySelector('.px b'), was = e._p; pb.textContent = usd(r.price); if (was != null && r.price != null && r.price !== was) { pb.className = r.price > was ? 'up' : 'dn'; clearTimeout(e._t); e._t = setTimeout(() => { pb.className = ''; }, 2500); } e._p = r.price;
    e.querySelector('.px small').textContent = r.verdict === 'wait' ? `${(-r.gap * 100).toFixed(2)}% to go · +${usd(r.trigger - r.price)}` : r.verdict === 'buy' || r.verdict === 'bought' ? `${(r.gap * 100).toFixed(2)}% above its buy level` : SUB[r.verdict] || r.why;
    e.querySelector('.chip').textContent = r.verdict === 'buy' ? (a.on && a.buying ? 'BUYING NEXT' : 'ABOVE BUY LEVEL') : CHIP[st] || st.toUpperCase();
    e.querySelector('.ml').textContent = 'stop ' + usd(r.stop); e.querySelector('.mb').textContent = 'BUY ABOVE ' + usd(r.trigger); e.querySelector('.rail').title = `Stop ${usd(r.stop)} · buy above ${usd(r.trigger)} · no chasing past ${usd(r.chase)} · goal ${usd(r.target)}`;
  });
  const none = $('#lanesNone'); none.style.display = rows.length ? 'none' : '';
  if (!rows.length) none.innerHTML = !T.ag ? 'Reading the ideas…' : !T.ag.result ? 'No research run yet. Open AGENTS and press RUN THE AGENTS.' : `No ideas scoring ${a.minScore}+ are waiting right now.<br>The Scout looks again on its next run.`;
  $('#wAge').textContent = a.watchAt ? 'prices checked ' + tSec.format(a.watchAt) + ' ET' : '';
}

// ---------- 03 in a trade now ----------
function trades(a) {
  const open = T.book?.open || [], today = nyDay(Date.now()), L = limits(), mine = new Set((a.today || []).map(x => x.sym));
  sync($('#open'), open.map(p => ({ ...p, id: p.sym })), 'pos', p => `<div class="who"><b>${esc(p.sym)}</b> ${WHO[p.who] || ''}<small></small></div>
    <div><div class="trk"><u></u><s></s></div><div class="trl"><span class="dn"></span><span class="m"></span><span class="up"></span></div></div>
    <div class="px"><b></b><small></small></div><div class="nx"></div>`, (e, p) => {
    e.dataset.sym = p.sym; const has = p.stop != null && p.goal != null && p.goal > p.stop, f = x => (clamp((x - p.stop) / (p.goal - p.stop), .015, .985) * 100).toFixed(2) + '%';
    e.querySelector('.who small').textContent = `${p.qty} share${s(p.qty)} · paid ${usd(p.avg)}`;
    const trk = e.querySelector('.trk'), tl = e.querySelectorAll('.trl span'); trk.style.visibility = has ? '' : 'hidden';
    if (has) { e.style.setProperty('--e', f(p.avg)); e.style.setProperty('--p', f(p.price)); e.style.setProperty('--c', p.pl >= 0 ? 'var(--gr)' : 'var(--pk)'); tl[0].textContent = 'stop ' + usd(p.stop); tl[1].textContent = 'paid ' + usd(p.avg); tl[2].textContent = 'goal ' + usd(p.goal); }
    else { tl[0].textContent = ''; tl[1].textContent = 'no stop or goal is waiting for this trade'; tl[2].textContent = ''; }
    const pb = e.querySelector('.px b'); pb.textContent = sgn(p.pl); pb.className = ud(p.pl); e.querySelector('.px small').textContent = 'now ' + usd(p.price);
    e.querySelector('.nx').innerHTML = (has ? `stop ${gl(p.atStop)} · goal ${gl(p.atGoal)}` : '') + (a.on && mine.has(p.sym) && L ? `<br>Autopilot sells it at ${esc(clock12(L.flat))} ET` : '');
  });
  const none = $('#openNone'); none.style.display = open.length ? 'none' : '';
  if (!open.length) none.innerHTML = !a.connected ? 'No Alpaca practice account is connected.<br>Connect one in PLAN A TRADE, in the Broker box.' : T.err ? 'Could not read the account: ' + esc(T.err) : !T.book ? 'Reading the account…' : 'No trade is on right now.<br>When the Buyer buys, the trade shows here with its stop and its goal.';
  const sum = open.reduce((t, p) => t + p.pl, 0); $('#oSum').innerHTML = open.length ? `${open.length} open · ${gl(sum)}` : '';
  const done = (T.book?.closed || []).filter(t => t.day === today); $('#doneWrap').style.display = done.length ? '' : 'none';
  $('#done').innerHTML = done.map(t => `<div class="fin"><span><b>${esc(t.sym)}</b> ${WHO[t.who] || ''}</span><span class="m">${t.qty} share${s(t.qty)} · bought ${usd(t.buy)} · sold ${usd(t.sell)} · <span class="${t.how === 'goal' ? 'up' : t.how === 'stop' ? 'dn' : 'm'}">${HOW[t.how] || ''}</span></span><b>${gl(t.pl)}</b></div>`).join('');
}

// ---------- 01 the agents at work ----------
function plain(st, L, a) {                                                       // Autopilot's own status line, in plain words
  const c = T.br?.clock;
  if (/market to open/.test(st)) return 'the market is closed' + (c?.next_open ? `. It opens ${tDay.format(new Date(c.next_open))} ET` : '');
  let m = /^waiting for (\d{1,2}:\d\d) ET/.exec(st); if (m) return `it starts buying at ${clock12(m[1])} ET`;
  if (/entry window closed/.test(st)) return `it stopped buying for today at ${L ? clock12(L.to) : 'the cut-off'} ET and is only minding the open trades`;
  if (/flat for the day/.test(st)) return 'it has sold what it held and is done for today';
  if (/daily trade limit/.test(st)) return `it has used all ${L ? L.trades : ''} of its trades for today`;
  if (/daily loss limit/.test(st)) return 'it hit the loss limit for today, so it makes no new trades';
  if (/ideas are stale/.test(st)) return 'the ideas are more than a day old: open AGENTS and press RUN THE AGENTS';
  if (/could not read the market clock/.test(st)) return 'it could not read the market clock and will try again';
  if (/^error: /.test(st)) return 'something went wrong (' + st.slice(7) + ') and it will try again';
  if (/starting/.test(st) || !st) return 'it is starting up';
  return st;
}
function agents(a) {
  const L = limits(), on = a.on, live = on && a.buying, watch = a.watch || [], open = T.book?.open || [], r = T.ag?.result, mo = marketOpen(), n = nyNow();
  const wait = watch.filter(x => x.verdict === 'wait').sort((x, y) => y.gap - x.gap), above = watch.filter(x => x.verdict === 'buy' || x.verdict === 'bought'), top = above[0] || wait[0];
  const closest = !top ? '' : above[0] ? `<b>${esc(top.sym)}</b> is above its buy level` : `closest: <b>${esc(top.sym)}</b>, ${(-top.gap * 100).toFixed(2)}% to go`;
  const fresh = Date.now() - a.watchAt < 40000, used = (a.today || []).length, mine = open.filter(p => p.who === 'auto');
  const set = (id, work, html) => { const e = $(id); e.classList.toggle('work', !!work); e.querySelector('p').innerHTML = html; };
  const am = T.ag?.targets?.auto_minutes, next = r && am > 0 ? Math.max(0, Math.ceil((r.at + am * 60000 - Date.now()) / 60000)) : null;
  set('#aScout', T.ag?.running, T.ag?.running ? 'studying the stocks right now…' : r ? `studied <b>${r.studied || (T.ag.targets?.symbols || []).length}</b> stocks at ${tMin.format(r.at)} · kept <b>${(r.ideas || []).length}</b> idea${s((r.ideas || []).length)}${next == null ? '' : next ? ` · again in ${next} min` : ' · again any moment'}` : 'no run yet');
  set('#aWatch', fresh && mo, watch.length ? `${live ? 'checking' : 'looking at'} <b>${watch.length}</b> price${s(watch.length)}${live ? ' every 20 seconds' : ''}${mo ? '' : ' · market closed, prices are not moving'}${closest ? '<br>' + closest : ''}` : `no idea scoring ${a.minScore}+ to watch`);
  set('#aBuy', live, live ? `ready · <b>${used}</b>${L ? ` of <b>${L.trades}</b>` : ''} trade${L || used !== 1 ? 's' : ''} used today` : on ? `paused: ${esc(plain(a.state, L, a))}` : 'off · turn Autopilot on to let it buy');
  set('#aMind', open.length && mo, open.length ? `holding <b>${open.length}</b>: ${open.slice(0, 4).map(p => esc(p.sym)).join(', ')}${open.every(p => p.stop != null && p.goal != null) ? '<br>each stop and goal is waiting at Alpaca' : ''}` : 'nothing to hold right now');
  const flat = L ? hm(L.flat) : null, left = flat == null ? null : flat - n.min;
  set('#aClose', on && mo && left != null && left <= 10 && left > -5, flat == null ? 'sells what Autopilot holds before the close' : !mo ? `sells what is left at ${clock12(L.flat)} ET on trading days` : left > 0 ? `sells what Autopilot still holds at <b>${clock12(L.flat)} ET</b> · in ${left >= 60 ? Math.floor(left / 60) + ' h ' + left % 60 : left} min` : on ? 'sold what was left · done for today' : `its time (${clock12(L.flat)} ET) has passed for today`);
  $('#w1').classList.toggle('run', !!T.ag?.running); $('#w2').classList.toggle('run', fresh && mo && watch.length > 0); $('#w4').classList.toggle('run', on && mo && mine.length > 0);
  // one plain sentence: what is happening right now
  const hold = open.length ? ` ${mine.length ? 'It' : 'The account'} is holding ${open.slice(0, 4).map(p => `<b>${esc(p.sym)}</b>`).join(', ')}.` : '';
  $('#now').innerHTML = !a.connected ? 'No Alpaca practice account is connected, so nothing can be bought. Connect one in PLAN A TRADE, in the Broker box. The agents are still looking at prices below.'
    : !on ? `<b>Autopilot is off.</b> The agents are still looking at ${watch.length} idea${s(watch.length)}, but nothing will be bought until you turn it on with the AUTOPILOT button.${hold}`
    : live ? `<b>Autopilot is on and trading.</b> It is checking ${watch.length} idea${s(watch.length)} every 20 seconds${top ? (above[0] ? `: <b>${esc(top.sym)}</b> is above its buy level.` : `. Closest: <b>${esc(top.sym)}</b>, ${(-top.gap * 100).toFixed(2)}% under its buy level.`) : '.'}${hold}`
    : `<b>Autopilot is on, but not buying right now:</b> ${esc(plain(a.state, L, a))}.${hold}`;
  const mc = window.MarketClock ? MarketClock.now() : null, part = mc && mc.key !== 'regular' && mc.key !== 'closed' ? mc.label : 'MARKET CLOSED';   // which part of the day it is, in words (session.js)
  $('#mkt').innerHTML = mo ? '<span class="up">● MARKET OPEN</span>' : `<span class="d">○ ${part}</span>`; if (mc) $('#mkt').dataset.tip = mc.tip + ' Autopilot only buys in the regular session.';
  // header
  $('#stA').textContent = on ? 'ON' : 'OFF'; $('#stAw').className = on ? 'up' : 'off'; $('#stW').textContent = watch.length; $('#stO').textContent = T.book ? open.length : '—';
  $('#stN').textContent = L ? `${used} / ${L.trades}` : used; const day = T.book?.totals?.day; $('#stD').textContent = day == null ? '—' : sgn(day); $('#stDw').className = day == null ? '' : ud(day);
  $('#kAuto').textContent = on ? '● AUTOPILOT: ON' : '○ AUTOPILOT: OFF'; $('#kAuto').classList.toggle('on', on);
  $('#acctName').textContent = !a.connected ? 'NO BROKER CONNECTED' : a.mode === 'paper' ? 'ALPACA PRACTICE ACCOUNT' : 'ALPACA LIVE ACCOUNT (AUTOPILOT WILL NOT TRADE IT)';
  $('#beat').classList.toggle('live', live);
}

// ---------- 04 the live tape ----------
const EV = { on: ['AUTOPILOT', 'yl'], off: ['AUTOPILOT', 'yl'], buy: ['BUYER', 'gr'], flat: ['CLOSER', 'pk'], near: ['WATCHER', 'or'], ran: ['WATCHER', 'yl'], error: ['ERROR', 'pk'] };
function tape(a) {
  const today = nyDay(Date.now()), acts = (T.book?.activity || []).filter(x => (x.kind === 'buy' || x.kind === 'sell') && nyDay(x.t) === today), flats = (a.events || []).filter(e => e.kind === 'flat'), out = [];
  for (const x of acts) out.push(x.kind === 'buy' ? { t: x.t, tag: x.who === 'auto' ? 'BUYER' : 'YOU', c: 'gr', text: `bought ${x.qty} <b class="w">${esc(x.sym)}</b> at ${usd(x.price)}` }
    : { t: x.t, tag: x.how !== 'sold' ? 'MINDER' : flats.some(e => e.sym === x.sym && Math.abs(e.t - x.t) < 3e5) ? 'CLOSER' : 'SOLD', c: x.how === 'stop' ? 'pk' : x.how === 'goal' ? 'gr' : 'yl',
      text: `${x.how === 'goal' ? 'goal reached: ' : x.how === 'stop' ? 'stop hit: ' : ''}sold ${x.qty} <b class="w">${esc(x.sym)}</b> at ${usd(x.price)}${x.how === 'sold' ? ' at the market price' : ''}${x.pl == null ? '' : ' · ' + gl(x.pl)}` });
  for (const e of a.events || []) { if ((e.kind === 'buy' || e.kind === 'flat') && acts.some(x => x.kind === (e.kind === 'buy' ? 'buy' : 'sell') && x.sym === e.sym && Math.abs(x.t - e.t) < 3e5)) continue;   // the fill from Alpaca says the same thing with the real price
    const k = EV[e.kind] || ['AUTOPILOT', 'yl']; out.push({ t: e.t, tag: k[0], c: k[1], text: e.kind === 'flat' ? `the day is ending: sold <b class="w">${esc(e.sym)}</b>` : esc(e.text) }); }
  for (const r of T.runs) out.push({ t: r.at, tag: 'SCOUT', c: 'bl', text: `studied ${r.studied || 'the'} stocks · kept ${r.n} idea${s(r.n)}${r.top ? ` · best: ${esc(r.top)}` : ''}` });
  for (const l of T.looks) out.push({ t: l.t, tag: 'WATCHER', c: 'dm', q: true, text: l.text });
  out.sort((x, y) => y.t - x.t);
  const key = out.slice(0, 90).map(x => x.t + x.tag).join('|'); if (key === T.tapeKey) return; T.tapeKey = key;
  $('#tape').innerHTML = out.slice(0, 90).map(x => `<div class="${x.q ? 'q' : ''}"><span>${nyDay(x.t) === today ? tSec.format(x.t) : tOld.format(x.t)}</span><span><span class="tg ${x.c}">${x.tag}</span> ${x.text}</span></div>`).join('') || '<div class="none" style="display:block">Nothing has happened yet today.</div>';
}
function noteLook(a) {                                                            // one line on the tape for every fresh look at the prices
  if (!a.watchAt || a.watchAt === T.seenLook) return false; T.seenLook = a.watchAt;
  const w = a.watch || [], wait = w.filter(x => x.verdict === 'wait').sort((x, y) => y.gap - x.gap), up = w.find(x => x.verdict === 'buy' || x.verdict === 'bought');
  T.looks.push({ t: a.watchAt, text: !w.length ? 'nothing to watch right now' : `looked at ${w.length} price${s(w.length)}${up ? ` · <span class="up">${esc(up.sym)} is above its buy level</span>` : wait[0] ? ` · closest ${esc(wait[0].sym)}, ${(-wait[0].gap * 100).toFixed(2)}% to go` : ''}` });
  if (T.looks.length > 40) T.looks.shift(); return true;
}
function shot(id) { const e = $(id); e.classList.remove('shot'); void e.offsetWidth; e.classList.add('shot'); }
function flash(id) { const e = $(id); e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash'); }

function render() {
  const a = T.a; if (!a) return;
  const looked = noteLook(a); if (looked && T.seenEv != null) { flash('#aWatch'); if (!$('#w2').classList.contains('run')) shot('#w2'); }
  const evs = a.events || [], fresh = evs.filter(e => e.t > (T.seenEv || 0));
  if (T.seenEv != null) for (const e of fresh) {
    if (e.kind === 'buy') { shot('#w3'); flash('#aBuy'); setTimeout(() => flash('#aMind'), 700); say(`The Buyer bought ${e.sym} on the practice account`, 'up'); loadBook(); }
    if (e.kind === 'flat') { flash('#aClose'); say(`The Closer sold ${e.sym}: the trading day is ending`); loadBook(); }
    if (e.kind === 'near') say(e.text);
    if (e.kind === 'error') say('Autopilot: ' + e.text, 'dn');
  }
  T.seenEv = evs.length ? Math.max(T.seenEv || 0, evs.at(-1).t) : T.seenEv || 0;
  agents(a); lanes(a); trades(a); tape(a);
}

// ---------- loading ----------
async function loadAuto() { try { T.a = await api('/api/auto/status?live=1'); render(); } catch (e) { $('#now').textContent = 'Cannot reach the app: ' + e.message; } setTimeout(loadAuto, marketOpen() ? 3000 : 12000); }
async function loadBook() { if (!T.a?.connected) { T.book = null; return; } try { T.book = await api('/api/broker/book'); T.err = ''; } catch (e) { T.err = e.message; } render(); }
async function loadSlow() {
  try { T.br = await api('/api/broker/status'); } catch (e) {}
  try { T.ag = await api('/api/agents/ideas'); const r = T.ag.result; if (r && !T.runs.some(x => x.at === r.at)) { const i = r.ideas || []; T.runs.push({ at: r.at, studied: r.studied, n: i.length, top: i[0] ? `${i[0].sym} ${i[0].score}` : '' }); if (T.runs.length > 12) T.runs.shift(); }
    const m = T.ag.targets?.auto_minutes;                                         // keep the ideas fresh while this page is the one that is open, the same way the other pages do
    if (m > 0 && !T.ag.running && !T.running && !document.hidden && (!r || Date.now() - r.at > m * 60000)) { T.running = true; T.ag.running = true; render(); shot('#w1');
      api('/api/agents/run', { watch: LS('watch', []).filter(x => SYMRE.test(x)).slice(0, 40) }).catch(() => {}).finally(() => { T.running = false; loadSlow(); }); } } catch (e) {}
  try { T.check = await api('/api/auto/check', autoBody()); } catch (e) {}
  render();
}
const autoBody = () => ({ cfg: LS('cfg', {}), minScore: LS('auto.min', 70), dismissed: LS('ideas.dismissed', []).slice(-150) });

// ---------- the Autopilot switch (asks first; practice account only, the server refuses anything else) ----------
const ask = (title, html, yes) => new Promise(done => { $('#askT').textContent = title; $('#askText').innerHTML = html; $('#askYes').textContent = yes; $('#ask').classList.add('on');
  const end = v => { $('#ask').classList.remove('on'); $('#askYes').onclick = $('#askNo').onclick = null; done(v); }; $('#askYes').onclick = () => end(true); $('#askNo').onclick = () => end(false); });
async function toggleAuto() {
  try {
    if (T.a?.on) { T.a = await api('/api/auto/stop', {}); say('Autopilot turned off. Open trades keep their stop and goal at Alpaca.'); return render(); }
    const body = autoBody(), k = await api('/api/auto/check', body), L = k.limits;
    if (!k.connected) return say('Connect an Alpaca practice account first: PLAN A TRADE, then the Broker box', 'dn');
    if (k.mode !== 'paper') return say('Autopilot is for the practice account only. Connect your Alpaca Paper keys.', 'dn');
    const ok = await ask('TURN ON AUTOPILOT · ALPACA PRACTICE ACCOUNT', `It will buy ideas scoring <b>${L.minScore}+</b> when they trade above their buy level, with a stop and a goal attached.<br><br>
      Limits from your Rules: <b>${L.trades}</b> trades a day · <b>${usd(L.lossEach, 0)}</b> max loss each · <b>${usd(L.lossDay, 0)}</b> a day · buys from ${esc(clock12(L.from))} to ${esc(clock12(L.to))} ET · everything sold by <b>${esc(clock12(L.flat))} ET</b>.<br><br>
      <span class="y">Practice money only.</span> It keeps running on every page until you turn it off or quit the app. Prices can be late, so a buy can come a little late too.`, 'YES, TURN IT ON');
    if (!ok) return;
    T.a = await api('/api/auto/start', body); say('Autopilot is on (practice account)', 'up'); render();
  } catch (e) { say('Autopilot: ' + e.message, 'dn'); }
}

// ---------- clock and the countdown to the next look ----------
function beat() {
  $('#clock').textContent = tSec.format(Date.now()) + ' ET';
  const a = T.a; if (!a) return;
  const live = a.on && a.buying, period = live ? a.every || 20000 : marketOpen() ? 10000 : 15000, base = live ? a.lastTick || a.watchAt : a.watchAt, left = base ? clamp(base + period - Date.now(), 0, period) : 0;
  $('#ring').style.strokeDashoffset = (138.2 * left / period).toFixed(1); $('#stK').textContent = base ? Math.ceil(left / 1000) + 's' : '—';
  $('#beatT').textContent = (live ? 'Autopilot is live' : a.on ? 'Autopilot is on, not buying right now' : 'Autopilot is off: the agents are only looking') + (base ? ` · next look in ${Math.ceil(left / 1000)} s` : '');
}

document.addEventListener('click', ev => { const r = ev.target.closest('.lane[data-sym], .pos[data-sym]'); if (r) location.href = '/terminal?sym=' + encodeURIComponent(r.dataset.sym); });
$('#kAuto').onclick = toggleAuto;
loadAuto().then(() => { loadBook(); loadSlow(); });
setInterval(loadBook, 8000); setInterval(loadSlow, 30000); setInterval(beat, 250); beat();
