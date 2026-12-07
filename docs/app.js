// Autopilot on your phone: sign in, see what Autopilot is doing, and start, pause, stop or emergency-stop it.
// This page holds no broker keys and never talks to Alpaca. It signs in with Supabase, then asks the cloud function,
// which checks the login on the server before it answers anything.
(() => {
  'use strict';
  const C = window.TWS_CLOUD || {}, BASE = String(C.url || '').replace(/\/$/, ''), KEY = C.key || '', FN = BASE + '/functions/v1/autopilot/control';
  const $ = id => document.getElementById(id);
  // Everything shown is built with textContent, so text from the server can never run as code.
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; for (const k of kids.flat()) if (k != null && k !== false) n.append(k); return n; };
  const fill = (box, kids, empty) => { box.replaceChildren(...(kids.length ? kids : [el('p', 'empty', empty)])); };

  // ---------- numbers and times ----------
  const usd = n => n == null || !isFinite(n) ? '–' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const signed = n => (n >= 0 ? '+' : '−') + usd(Math.abs(n));
  const pct = n => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(2) + '%';
  const tone = n => n > 0 ? 'gain' : n < 0 ? 'loss' : '';
  // Times are stored in UTC and shown in New York time, the market's clock.
  const etTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  const etDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
  const etKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const when = (iso, nowIso) => { const d = new Date(iso); if (isNaN(d)) return ''; return (etKey.format(d) === etKey.format(new Date(nowIso)) ? '' : etDay.format(d) + ', ') + etTime.format(d) + ' ET'; };
  const span = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? s + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; };

  // ---------- the login (Supabase Auth). Only the login tokens are kept on the phone, never a broker key. ----------
  const SKEY = 'tws.cloud.session';
  let sess = (() => { try { const s = JSON.parse(localStorage.getItem(SKEY)); return s && s.access_token && s.refresh_token ? s : null; } catch { return null; } })();
  function keep(j) {
    sess = j && j.access_token ? { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) } : null;
    try { if (sess) localStorage.setItem(SKEY, JSON.stringify(sess)); else localStorage.removeItem(SKEY); } catch { /* private mode: stay signed in for this visit only */ }
  }
  async function auth(path, body, token) {
    const r = await fetch(BASE + '/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error_description || j.msg || j.message || 'Sign-in failed.'), { status: r.status });
    return j;
  }
  const signedOut = () => Object.assign(new Error('Please sign in again.'), { signedOut: true });
  let refreshing = null;
  const refresh = () => refreshing || (refreshing = auth('token?grant_type=refresh_token', { refresh_token: sess.refresh_token }).then(keep).finally(() => { refreshing = null; }));
  async function token() {
    if (!sess) throw signedOut();
    if (sess.expires_at * 1000 - Date.now() < 90000) await refresh().catch(e => { if (e.status >= 400 && e.status < 500) { keep(null); throw signedOut(); } throw e; });
    return sess.access_token;
  }
  // One request to the cloud function. A refused login is retried once with a fresh token.
  async function call(action, extra) {
    for (let i = 0; ; i++) {
      const t = await token();
      const r = await fetch(FN, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 && i === 0) { try { await refresh(); continue; } catch { keep(null); throw signedOut(); } }
      if (r.status === 401) throw Object.assign(new Error('You are signed in, but this login is not the owner of this Autopilot.'), { denied: true });
      if (!r.ok) throw new Error(j.error || 'The server answered ' + r.status + '.');
      return j;
    }
  }

  // ---------- what is on screen ----------
  let last = null, lastAt = 0, busy = false, dirty = false, stale = false;
  function show(view) { $('login').hidden = view !== 'login'; $('app').hidden = view !== 'app'; $('bar').hidden = view !== 'app'; }
  let toastTimer = 0;
  function toast(text, bad) { const t = $('toast'); t.textContent = text; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3500); }
  const CAPS = { max_position_pct: 50 };   // the server never goes past these, so the boxes show what is really enforced
  const stat = (name, value, cls) => el('div', 'stat', el('span', '', name), el('b', cls || '', value));

  function follow() { const on = $('r_follow').checked; $('pctBox').hidden = !on; $('usdBox').hidden = on; }   // percent boxes or dollar boxes, never both
  function buttons() {
    const s = last, off = busy || !s;
    $('bStart').textContent = s && s.mode === 'paused' ? 'Resume' : 'Start';
    $('bStart').disabled = off || s.mode === 'on' || s.estop || !s.keys;
    $('bPause').disabled = off || s.mode !== 'on';
    $('bStop').disabled = off || s.mode === 'off';
    $('bReset').hidden = !(s && s.estop); $('bReset').disabled = busy;
    $('bEstop').disabled = busy; $('rulesSave').disabled = busy; $('cYes').disabled = busy;
  }
  function clock() {   // the lines that count up between refreshes
    const s = last; if (!s) return;
    const drift = Date.now() - lastAt, now = Date.parse(s.now) + drift, bits = [];
    if (s.clock) bits.push(s.clock.is_open ? 'Market open · closes ' + when(s.clock.next_close, s.now) : 'Market closed · opens ' + when(s.clock.next_open, s.now));
    if (s.mode !== 'off') {
      if (s.nextCheck && Date.parse(s.nextCheck) > now) bits.push('asleep until ' + when(s.nextCheck, s.now));
      else if (s.lastTick) bits.push('last check ' + span(now - Date.parse(s.lastTick)) + ' ago');
    }
    $('stateMeta').textContent = bits.join(' · ');
    $('updated').textContent = (stale ? 'Cannot reach the server. Showing what was last seen, ' : 'Updated ') + span(drift) + ' ago';
  }
  function render(s) {
    last = s; lastAt = Date.now(); stale = false;
    const kind = s.estop ? 'estop' : s.mode;
    $('stateCard').className = 'card state ' + kind;
    $('stateWord').textContent = { estop: 'STOPPED', on: 'ON', paused: 'PAUSED', off: 'OFF' }[kind] || '…';
    $('stateLine').textContent = s.estop ? 'The emergency stop is set. Autopilot cannot start until you clear it.'
      : s.mode === 'off' ? 'Autopilot is not trading. Trades that are still open keep their stop and goal at Alpaca.'
      : s.status || (s.mode === 'paused' ? 'No new buys. Open trades keep their stop and goal.' : 'starting…');

    const notes = [];
    if (!s.keys) notes.push(el('p', 'note', 'The Alpaca practice keys are not on the server yet. Add ALPACA_KEY and ALPACA_SECRET in Supabase, under Edge Functions, Secrets. Autopilot cannot start until then.'));
    if (s.brokerError) notes.push(el('p', 'note bad', 'Could not read the practice account at Alpaca: ' + s.brokerError));
    if (s.account && s.account.trading_blocked) notes.push(el('p', 'note bad', 'Alpaca has blocked trading on this practice account.'));
    $('notes').replaceChildren(...notes);

    const a = s.account;
    $('acct').replaceChildren(stat('Value', a ? usd(a.equity) : '–'), stat('Today', a ? signed(a.dayPL) : '–', a ? tone(a.dayPL) : ''), stat('Cash', a ? usd(a.cash) : '–'));

    const mine = new Set((s.today || []).map(t => t.sym));
    fill($('positions'), (s.positions || []).map(p => el('div', 'item',
      el('div', 'head', el('span', '', el('b', '', p.sym), mine.has(p.sym) && el('span', 'tag', 'Autopilot')), el('span', 'num ' + tone(p.pl), signed(p.pl) + ' (' + pct(p.plPct) + ')')),
      el('p', 'sub', `${p.qty} share${p.qty === 1 ? '' : 's'} · bought at ${usd(p.avg)} · now ${usd(p.price)} · worth ${usd(p.value)}`),
      (p.stop || p.target) && el('p', 'sub', [p.stop && 'stop ' + usd(p.stop), p.target && 'goal ' + usd(p.target)].filter(Boolean).join(' · ')))), 'Nothing is held right now.');

    fill($('today'), (s.today || []).map(t => el('div', 'item',
      el('div', 'head', el('b', '', t.sym), el('span', 'num', `${t.qty} share${t.qty === 1 ? '' : 's'}`)),
      el('p', 'sub', [t.status, t.price && 'at ' + usd(t.price), when(t.t, s.now)].filter(Boolean).join(' · ')))), 'No Autopilot trades today.');

    $('watchAt').textContent = s.watchAt && (s.watch || []).length ? 'as of ' + when(s.watchAt, s.now) : '';
    fill($('watch'), (s.watch || []).map(w => el('div', 'item',
      el('div', 'head', el('b', '', w.sym), el('span', 'num', 'score ' + w.score)),
      el('p', 'sub', 'buys above ' + usd(w.trigger) + (w.price ? ` · now ${usd(w.price)} (${Math.abs(w.gap * 100).toFixed(1)}% ${w.gap < 0 ? 'below' : 'above'})` : '')),
      el('p', 'sub', w.why || ''))), s.mode === 'off' ? 'Autopilot is off, so it is not watching anything.' : 'Nothing on the watch list right now.');

    fill($('events'), (s.events || []).map(e => el('div', 'item ev ' + String(e.kind || '').replace(/[^a-z]/g, ''),
      el('p', 'when', when(e.t, s.now)), el('p', 'what', e.body))), 'No activity yet.');

    const l = s.limits || {};
    $('rulesLine').textContent = `${l.trades ? 'Up to ' + l.trades + ' trades a day' : 'No limit on trades a day'} · ${usd(l.lossEach)} at risk each · stops for the day at −${usd(l.lossDay)}${l.follow ? ' · follows your balance' : ''}`;
    $('pctNow').textContent = l.follow ? `Today that is ${usd(l.lossEach)} a trade, ${usd(l.lossDay)} a day, and up to ${usd(l.each)} in one stock.` : 'The dollar amounts are worked out from your balance at the start of each day.';
    if (!dirty) { $('r_minScore').value = s.minScore; for (const k of Object.keys(s.cfg || {})) { const f = $('r_' + k); if (!f) continue;
      if (f.type === 'checkbox') f.checked = !!s.cfg[k]; else f.value = k.startsWith('no_') || k === 'flat_by' ? String(s.cfg[k]).padStart(5, '0') : CAPS[k] ? Math.min(s.cfg[k], CAPS[k]) : s.cfg[k]; }
      follow(); }
    buttons(); clock();
    const key = (s.today || []).map(t => t.sym + t.status).join() + '|' + (s.positions || []).map(p => p.sym).join();   // a trade opened or finished: look again
    if (key !== scoreKey || Date.now() - scoreAt > 300000) { scoreKey = key; loadScore(); }
  }

  // ---------- the scorecard: Autopilot's finished practice trades after an estimate of costs, next to holding the whole market.
  // It is asked for less often than the status, because it only changes when a trade finishes. ----------
  const dayText = d => { const x = new Date(d + 'T12:00:00Z'); return isNaN(x) ? String(d) : new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(x); };
  const many = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  let scoreAt = 0, scoreKey = '', scored = false;
  function renderScore(c) {
    scored = true;
    const n = c.n, m = c.market, o = c.open || { n: 0, pl: 0 }, head = $('scoreHead'), say = $('scoreSay');
    const openText = o.n ? `${many(o.n, 'trade')} still open (${signed(o.pl)} right now)` : '', down = c.brokerError ? 'The practice account could not be reached just now, so open trades and the market comparison are missing.' : '';
    const cost = `Costs are an estimate (${(c.costBps || 0) / 100}% of every buy and every sell), because the practice account charges nothing.`;
    if (!n) {
      head.textContent = 'No finished trades yet'; head.className = 'score';
      $('scoreSub').textContent = [openText, down].filter(Boolean).join(' · ');
      $('scoreVs').replaceChildren(); $('scoreStats').replaceChildren(); $('scoreBy').replaceChildren(); say.hidden = true;
      $('scoreNote').textContent = 'Each Autopilot trade is counted here once it is sold: what it made or lost, next to simply holding the whole market (SPY) instead. ' + cost;
      return;
    }
    head.textContent = signed(c.total) + ' after costs'; head.className = 'score ' + tone(c.total);
    $('scoreSub').textContent = [`${many(n, 'finished trade')} since ${dayText(c.since)}`, `${c.wins} won, ${c.losses} lost`, openText, down].filter(Boolean).join(' · ');
    $('scoreVs').replaceChildren(...(m ? [stat('Autopilot', `${signed(c.total)} (${pct(m.autoPct)})`, tone(c.total)), stat('Just holding the market (SPY)', `${signed(m.usd)} (${pct(m.pct)})`, tone(m.usd))] : []));
    say.textContent = { early: `Too early to judge: ${n} of ${c.enough} finished trades. With this few, luck decides most of it.`,
      ahead: m ? `Ahead of the market by ${usd(m.diff)} so far.` : '', behind: m ? `Behind the market by ${usd(-m.diff)} so far.` : '',
      up: 'Ahead overall so far. The market comparison is not available right now.', down: 'Behind overall so far. The market comparison is not available right now.' }[c.verdict] || '';
    say.hidden = !say.textContent;
    $('scoreStats').replaceChildren(stat('Trades won', Math.round(c.winRate * 100) + '%'), stat('Average win', c.avgWin == null ? '–' : signed(c.avgWin), c.avgWin == null ? '' : 'gain'),
      stat('Average loss', c.avgLoss == null ? '–' : signed(c.avgLoss), c.avgLoss == null ? '' : 'loss'), stat('Deepest dip', c.dip > 0 ? '−' + usd(c.dip) : usd(0)), stat('Trading costs counted', '−' + usd(c.costs)));
    const e = c.ended || {};
    $('scoreBy').replaceChildren(...(c.byScore || []).map(g => el('div', 'item',
      el('div', 'head', el('span', '', g.label === 'no score kept' ? 'Trades with no idea score kept' : 'Ideas scoring ' + g.label), el('span', 'num ' + tone(g.net), signed(g.net))),
      el('p', 'sub', `${many(g.n, 'trade')} · ${g.wins} won`))),
      ...(c.bySetup || []).map(g => el('div', 'item',
        el('div', 'head', el('span', '', g.label === 'not recorded' ? 'Trades with no setup recorded' : 'Setup: ' + g.label), el('span', 'num ' + tone(g.net), signed(g.net))),
        el('p', 'sub', `${many(g.n, 'trade')} · ${g.wins} won`))),
      el('div', 'item', el('p', 'sub', `How they ended: ${e.goal || 0} reached the goal · ${e.stop || 0} hit the stop · ${e.close || 0} sold before the close`)));
    $('scoreNote').textContent = 'Practice money. ' + cost + ' Past results do not promise future results.';
  }
  async function loadScore() {
    scoreAt = Date.now();
    try { renderScore(await call('score')); }
    catch (e) { if (!scored && !(e && e.signedOut)) { $('scoreHead').textContent = 'The scorecard could not be loaded'; $('scoreHead').className = 'score'; } }
  }

  function fail(e, quiet) {
    if (e && e.signedOut) { last = null; show('login'); $('loginErr').textContent = 'Please sign in again.'; $('loginErr').hidden = false; return; }
    if (quiet && !(e && e.denied)) { stale = true; clock(); return; }
    toast(e instanceof TypeError ? 'Cannot reach the server. Check your connection and try again.' : e.message, true);
  }
  async function load(quiet) {
    if (busy) return;
    try { render(await call('status')); } catch (e) { fail(e, quiet); }
  }
  async function act(action, extra, done) {
    if (busy) return false;
    busy = true; buttons();
    try { render(await call(action, extra)); if (done) toast(done); return true; }
    catch (e) { fail(e); return false; }
    finally { busy = false; buttons(); }
  }

  // ---------- buttons ----------
  $('loginForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const email = $('email').value.trim(), pw = $('pw').value, err = $('loginErr');
    if (!email || !pw) { err.textContent = 'Type your email and password.'; err.hidden = false; return; }
    $('loginBtn').disabled = true; err.hidden = true;
    try { keep(await auth('token?grant_type=password', { email, password: pw })); $('pw').value = ''; show('app'); await load(); }
    catch (e) { err.textContent = e instanceof TypeError ? 'Cannot reach the server. Check your connection and try again.' : e.status === 400 ? 'That email and password did not match.' : e.message; err.hidden = false; }
    finally { $('loginBtn').disabled = false; }
  });
  $('signOut').addEventListener('click', async () => {
    const t = sess && sess.access_token; keep(null); last = null; scoreAt = 0; show('login'); $('loginErr').hidden = true;
    if (t) auth('logout', {}, t).catch(() => {});   // tell the server too; the phone has already forgotten the login
  });
  $('bStart').addEventListener('click', () => act('start', null, 'Autopilot is on.'));
  $('bPause').addEventListener('click', () => act('pause', null, 'Paused. No new buys.'));
  $('bStop').addEventListener('click', () => act('stop', null, 'Autopilot is off.'));
  $('bReset').addEventListener('click', () => act('reset', null, 'Emergency stop cleared. Autopilot is still off.'));
  $('bEstop').addEventListener('click', () => $('confirm').showModal());
  $('cNo').addEventListener('click', () => $('confirm').close());
  $('cYes').addEventListener('click', async () => { $('confirm').close(); await act('estop', null, 'Emergency stop done. Autopilot is off.'); window.scrollTo(0, 0); });
  $('rules').addEventListener('input', () => { dirty = true; follow(); $('rulesMsg').textContent = 'Not saved yet.'; });
  $('rules').addEventListener('submit', async ev => {
    ev.preventDefault();
    const cfg = {}; for (const f of $('rules').querySelectorAll('input')) if (f.id !== 'r_minScore') cfg[f.id.slice(2)] = f.type === 'checkbox' ? f.checked : f.value;
    const was = dirty; dirty = false;                                   // so the saved (cleaned and capped) numbers come back into the boxes
    if (await act('rules', { cfg, minScore: $('r_minScore').value })) $('rulesMsg').textContent = 'Saved. The server keeps numbers inside its safety limits.';
    else dirty = was;
  });

  // ---------- keep it fresh ----------
  setInterval(() => { if (!document.hidden && sess && last) clock(); }, 1000);
  setInterval(() => { if (!document.hidden && sess && !$('app').hidden) load(true); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && sess && !$('app').hidden) load(true); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  if (!BASE || !KEY) { show('login'); $('loginErr').textContent = 'This page is not set up yet: config.js needs the project address and its public key.'; $('loginErr').hidden = false; $('loginBtn').disabled = true; }
  else if (sess) { show('app'); load(); }
  else show('login');
})();
