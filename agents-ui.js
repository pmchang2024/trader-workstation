// Ideas inbox (research agents) + targets editor + the Autopilot switch for the Alpaca PAPER account.
// Autopilot itself runs in the local server (autopilot.js), which refuses a live account.
(() => {
  const A = { data: null, busy: false, auto: false, ap: null, seen: null };
  const call = async (p, body) => {
    const r = await fetch('/api/' + p, { method: body ? 'POST' : 'GET', headers: { 'X-TWS': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({ error: 'Bad reply from the local server.' })); if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j;
  };
  const dismissed = () => new Set(LS.get('ideas.dismissed', []));
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const ideas = () => (A.data?.result?.ideas || []).filter(i => !dismissed().has(i.id));

  // ---------- inbox ----------
  function render() {
    const r = A.data?.result;
    $('#idRun').disabled = A.busy; $('#idRun').textContent = A.busy ? 'Researching…' : 'Run research';
    $('#idAge').textContent = r ? `${r.source || 'this Mac'} · ${ago(r.at)}` : '';
    $('#idTrace').innerHTML = r ? r.trace.map(s => `<span class="${s.ok ? '' : 'bad'}" title="${esc(s.what)}">${esc(s.id)} <b>${esc(s.note)}</b></span>`).join('') : '';
    const B = r?.brief;
    $('#idBrief').innerHTML = !B ? '' : `<details class="brief" ${LS.get('brief.open', true) ? 'open' : ''}><summary style="cursor:pointer;list-style:none"><span class="lbl" style="color:#ffd23f">☀ Morning brief · ${B.total} headlines, last ${B.hours} h</span>
        <div class="bl">${esc(B.market?.line || '')}</div></summary>
      <div class="id-trace" style="margin:6px 0">${B.topics.map(([n, c]) => `<span>${esc(n)} <b>${c}</b></span>`).join('')}</div>
      ${B.mentions.length ? `<div class="lbl" style="margin:6px 0 2px">Stocks in the news vs their charts</div><table><tbody>${B.mentions.map(m => `<tr class="click" data-sym="${esc(m.sym)}"><td><b>${esc(m.sym)}</b></td><td class="dim">${m.count}×</td>
        <td class="${m.news === 'good' ? 'up' : m.news === 'bad' ? 'dn' : 'dim'}">${m.news} news</td><td>${m.chart ? `<span class="${m.chart.trend === 'up' ? 'up' : m.chart.trend === 'down' ? 'dn' : 'dim'}">${m.chart.trend === 'up' ? '▲' : m.chart.trend === 'down' ? '▼' : '•'}</span> ${esc(m.chart.text)}` : '—'}</td>
        <td class="${m.agree === 'agree' ? 'up' : m.agree === 'conflict' ? 'am' : 'dim'}">${esc(m.read)}${m.idea ? ' · <b>idea below</b>' : ''}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="lbl" style="margin:8px 0 2px">Top headlines</div><div class="hl">${B.headlines.map(h => `<a href="${esc(h.link)}" target="_blank" rel="noopener"><span class="${h.tone === 'pos' ? 'up' : h.tone === 'neg' ? 'dn' : 'dim'}">●</span> ${esc(h.title)} <span class="dim">· ${esc(h.src)}</span></a>`).join('')}</div></details>`;
    const M = r?.memory, pc = g => g.n ? Math.round(g.wins / g.n * 100) + '%' : '—', sg = v => v == null ? '—' : `<span class="${v > 0 ? 'up' : v < 0 ? 'dn' : 'dim'}">${v > 0 ? '+' : ''}${v.toFixed(2)}</span>`;
    const mrow = (g, sub) => `<tr${sub ? ' class="dim"' : ''}><td>${sub ? '&nbsp;&nbsp;' : ''}${esc(g.name)}${g.n && g.n < 20 ? ' <span class="am" title="Too few trades to trust yet">few</span>' : ''}</td><td>${g.seen}</td><td>${g.n}</td><td>${g.n ? `${g.wins} (${pc(g)})` : '—'}</td><td>${g.goal} / ${g.stop}</td><td>${g.n ? sg(g.avg) : '—'}</td><td>${sg(g.swing)}</td></tr>`;
    $('#idMemory').innerHTML = !M ? '' : `<details class="brief mem" ${LS.get('mem.open', false) ? 'open' : ''}><summary style="cursor:pointer;list-style:none"><span class="lbl" style="color:#5aa7ff">🧠 Memory · ${M.replayed} past ideas replayed, ${M.liveDone} of ${M.live} real ideas checked</span>
        <div class="bl">${M.all.n ? `Ideas like these made money ${M.all.wins} of ${M.all.n} times when sold the same day (${pc(M.all)}), on average ${M.all.avg > 0 ? '+' : ''}${M.all.avg.toFixed(2)}× the risk. Each new idea's score is nudged by this record.` : 'No record yet. It builds as research runs.'}</div></summary>
      <table style="margin-top:6px"><thead><tr><th>What</th><th title="How many times the setup showed up">Seen</th><th title="How many crossed their buy level the next day">Bought</th><th>Made money</th><th title="Hit the goal / hit the stop, the same day">Goal / stop</th><th title="Average result when sold the same day, in multiples of the risk">Same day</th><th title="Average result if held up to 10 trading days">Held 10 days</th></tr></thead>
        <tbody>${M.setups.map(s => mrow(s) + (s.up.n ? mrow(s.up, 1) : '') + (s.dn.n ? mrow(s.dn, 1) : '')).join('')}${M.bands.map(b => mrow(b)).join('')}</tbody></table>
      ${M.recent.length ? `<div class="lbl" style="margin:8px 0 2px">What happened to the last real ideas</div><table><tbody>${M.recent.map(x => `<tr class="click" data-sym="${esc(x.sym)}"><td><b>${esc(x.sym)}</b> <span class="dim">${esc(x.setup)} · ${esc(x.asOf)} · score ${x.score}</span></td>
        <td colspan="6">${!x.entered ? `<span class="dim">${x.ran ? 'jumped past the buy level, not chased' : 'never reached the buy level'}</span>` : `${x.day.how === 'goal' ? 'hit the goal' : x.day.how === 'stop' ? 'hit the stop' : 'sold at the close'} ${sg(x.day.R)} · held: ${x.swing ? sg(x.swing.R) : '<span class="dim">still running</span>'}`}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="dim" style="font-size:10.5px;margin-top:6px;line-height:1.45">Results are in multiples of the risk: +1.00 = made as much as was risked, −1.00 = the stop was hit. ${esc(M.note)}</div></details>`;
    const list = ideas();
    $('#ideas').innerHTML = !r ? '<div class="dim" style="padding:6px 0">No research yet. Set your targets, then press <b>Run research</b>.</div>'
      : !list.length ? `<div class="dim" style="padding:6px 0">No ideas passed your targets this run${r.ideas.length ? ' (the rest were dismissed)' : ''}. That is a normal result: most days most stocks have no clean setup.</div>`
      : list.map(i => `<details class="idea" data-id="${esc(i.id)}"><summary>
          <span class="sc ${i.score >= 70 ? 'up' : i.score >= 60 ? 'am' : ''}">${i.score}</span><b>${esc(i.sym)}</b>
          <span><span>${esc(i.setupName)}</span><br><span class="lv">buy above <b>${px(i.trigger)}</b> · stop <b class="dn">${px(i.stop)}</b> · goal <b class="up">${px(i.target)}</b> · risk ${i.riskPct}%${i.memory?.delta ? ` · <span class="${i.memory.delta > 0 ? 'up' : 'am'}" title="${esc(i.memory.notes.join(' · '))}">🧠 ${i.memory.delta > 0 ? '+' : ''}${i.memory.delta}</span>` : ''}</span></span>
          <span class="toolbar"><button data-load="${esc(i.id)}" class="pri">Load into plan</button><button data-dis="${esc(i.id)}" title="Dismiss">✕</button></span></summary>
          <div class="dim" style="font-size:10.5px;margin-top:6px">${esc(i.name)} · closed ${px(i.price)} on ${esc(i.asOf)} · speed meter ${i.stats.rsi} · 1-month ${i.stats.ret20 >= 0 ? '+' : ''}${i.stats.ret20}% · volume ${i.stats.relVol ?? '—'}× normal</div>
          <ul>${i.reasons.map(x => `<li><span class="up">+</span> ${esc(x)}</li>`).join('')}${i.cautions.map(x => `<li><span class="am">!</span> ${esc(x)}</li>`).join('')}</ul>
          <div class="hl">${i.headlines.map(h => `<a href="${esc(h.link)}" target="_blank" rel="noopener"><span class="${h.tone === 'pos' ? 'up' : h.tone === 'neg' ? 'dn' : 'dim'}">●</span> ${esc(h.title)}</a>`).join('') || '<span class="dim" style="font-size:11px">No headlines in the last 3 days.</span>'}</div>
          <div style="margin-top:6px"><a href="/quant?sym=${encodeURIComponent(i.sym)}"><button>Open in Quant Lab</button></a></div></details>`).join('');
    renderAuto();
  }
  async function load() { try { A.data = await call('agents/ideas'); } catch (e) { $('#ideas').innerHTML = `<span class="am">${esc(e.message)}</span>`; return; } render(); }
  async function runResearch(quiet) {
    if (A.busy) return; A.busy = true; render();
    try { const r = await call('agents/run', { watch: S.watch }); A.data = { ...A.data, result: r.result }; const n = ideas().length;
      if (!quiet || n) toast(`<b>Research finished</b><br>${n} idea${n === 1 ? '' : 's'} in the inbox`, n ? 'g' : 'a'); log(`research agents: ${r.result.trace.map(s => s.id + ' ' + s.note).join(' → ')}`);
    } catch (e) { toast(`<b>Research failed</b><br>${esc(e.message)}`, 'r'); }
    A.busy = false; render();
  }
  async function loadIdea(id) {
    const i = ideas().find(x => x.id === id); if (!i) return;
    await loadSymbol(i.sym);
    $('#eSetup').value = 'level'; $('#eLevel').value = i.trigger; $('#xStop').value = 'price'; $('#xStopV').value = i.stop; $('#xR').value = String(i.R); $('#xEntry').value = i.trigger;
    runPipeline(); $('#planSym').closest('.card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast(`<b>${esc(i.sym)} loaded into the plan</b><br>buy above ${px(i.trigger)} · stop ${px(i.stop)} · goal ${px(i.target)}`, 'g'); log(`idea loaded: ${esc(i.sym)} ${esc(i.setupName)} (score ${i.score})`);
  }

  // ---------- targets ----------
  function openTargets() {
    const T = A.data?.targets; if (!T) return;
    $('#tgSyms').value = T.symbols.join(', '); $('#tgWatch').checked = !!T.use_watchlist; $('#tgWide').checked = !!T.scan_wide; if (A.data.wide) $('#tgWideN').textContent = A.data.wide;
    $('#tgSetups').innerHTML = Object.entries(A.data.setups).map(([k, n]) => `<label style="flex-direction:row;align-items:center;gap:6px;font-size:11.5px;color:var(--text)"><input type="checkbox" value="${k}" style="width:auto" ${T.setups.includes(k) ? 'checked' : ''}> ${esc(n)}</label>`).join('');
    $('#tgMin').value = T.min_score; $('#tgMax').value = T.max_ideas; $('#tgAtr').value = T.stop_atr; $('#tgR').value = String(T.target_r); $('#tgPrice').value = T.min_price; $('#tgVol').value = T.min_dollar_volume_m;
    $('#tgAvoid').value = T.avoid_words.join(', '); $('#tgAuto').value = T.auto_minutes; $('#tgMorning').value = T.morning_time; $('#tgGh').value = T.github_ideas_url; $('#mTargets').classList.add('on');
  }
  async function saveTargets() {
    try {
      const r = await call('agents/targets', { symbols: $('#tgSyms').value, use_watchlist: $('#tgWatch').checked, scan_wide: $('#tgWide').checked, setups: [...document.querySelectorAll('#tgSetups input:checked')].map(x => x.value),
        min_score: $('#tgMin').value, max_ideas: $('#tgMax').value, stop_atr: $('#tgAtr').value, target_r: $('#tgR').value, min_price: $('#tgPrice').value, min_dollar_volume_m: $('#tgVol').value,
        avoid_words: $('#tgAvoid').value, auto_minutes: $('#tgAuto').value, morning_time: $('#tgMorning').value.trim(), github_ideas_url: $('#tgGh').value });
      A.data.targets = r.targets; $('#mTargets').classList.remove('on'); toast('Targets saved.', 'g'); runResearch();
    } catch (e) { toast(`<b>Could not save</b><br>${esc(e.message)}`, 'r'); }
  }

  // ---------- Autopilot (Alpaca paper only). The engine runs in the local server (autopilot.js); this page only switches it and shows what it does. ----------
  const autoBody = () => ({ cfg: S.cfg, minScore: +$('#autoMin').value || 70, dismissed: [...dismissed()].slice(-150) });
  function renderAuto() {
    const st = A.ap, c = S.cfg, L = st?.limits || { trades: Math.min(c.max_trades_per_day, 5), lossEach: c.max_loss_per_trade_usd, lossDay: c.max_daily_loss_usd, from: c.no_entries_before, to: c.no_entries_after, flat: c.flat_by }, used = st?.today || [];
    A.auto = !!st?.on; $('#autoBox').classList.toggle('on', A.auto); $('#autoBtn').textContent = A.auto ? '■ Stop Autopilot' : 'Turn on'; $('#autoBtn').className = A.auto ? 'dng' : '';
    $('#autoState').textContent = A.auto ? '· ON · ' + (st.state || 'starting…') : '· off';
    $('#autoMsg').innerHTML = `When on, it watches the ideas above and buys on your <b>Alpaca practice account</b> when a price climbs above its buy level, with the stop and goal attached. Limits${A.auto ? '' : ' from your Rules'}: up to <b>${L.trades}</b> trades a day, <b>$${nf(L.lossEach, 0)}</b> max loss each, <b>$${nf(L.lossDay, 0)}</b> a day, entries ${esc(L.from)}–${esc(L.to)} ET, everything sold by ${esc(L.flat)} ET. Today: ${used.length} trade${used.length === 1 ? '' : 's'}${used.length ? ' (' + used.map(x => esc(x.sym)).join(', ') + ')' : ''}. Prices can be delayed, so entries can be late. It keeps running on every page while the app is open; turn it off here or on the Agents page, or quit the app. It cannot trade real money.`;
  }
  async function pollAuto() {
    try { A.ap = await call('auto/status'); } catch (e) { return; }
    const first = A.seen == null, fresh = A.ap.events.filter(e => e.t > (A.seen || 0));
    for (const e of fresh) {
      if (first || e.kind === 'on' || e.kind === 'off') log(`AUTOPILOT ${esc(e.text)}`);
      else if (e.kind === 'buy') ring('Autopilot bought ' + e.sym + ' (paper)', e.text, 'g');
      else if (e.kind === 'flat') ring('Autopilot: flat for the day', e.text, 'a');
      else log(`<span class="dn">AUTOPILOT</span> ${esc(e.text)}`);
    }
    A.seen = fresh.length ? fresh.at(-1).t : A.seen || 0;
    if (!first && fresh.some(e => e.kind === 'buy' || e.kind === 'flat')) $('#bkRefresh')?.click();
    renderAuto();
  }
  async function toggleAuto() {
    try {
      if (A.auto) { await call('auto/stop', {}); toast('Autopilot turned off. Open trades keep their stop and goal at Alpaca.', 'a'); return pollAuto(); }
      const body = autoBody(), k = await call('auto/check', body), L = k.limits;
      if (!k.connected) return toast('<b>Connect an Alpaca paper account first</b><br>Use the Broker box on the right.', 'a');
      if (k.mode !== 'paper') return toast('<b>Autopilot is for the practice account only</b><br>Disconnect and connect your Alpaca Paper keys.', 'a');
      if (!confirm(`Turn on Autopilot for your Alpaca PAPER account?\n\nIt will buy ideas scoring ${L.minScore}+ when they trade above their buy level, with a stop and a goal attached.\nLimits: ${L.trades} trades a day, $${L.lossEach} max loss each, $${L.lossDay} a day, all sold by ${L.flat} ET.\n\nPractice money only. It keeps running on every page until you turn it off or quit the app.`)) return;
      await call('auto/start', body); pollAuto();
    } catch (e) { toast(`<b>Autopilot</b><br>${esc(e.message)}`, 'r'); }
  }

  // run once each trading morning (also the first time the app is opened after that time)
  function morningDue() {
    const mt = hm2min(A.data?.targets?.morning_time), mk = market(), n = mk.n, r = A.data?.result; if (mt == null || !mk.s || n.min < mt || A.busy) return false;
    if (LS.get('brief.day', '') === n.date) return false;
    if (r) { const rn = ny(new Date(r.at)); if (rn.date === n.date && rn.min >= mt) { LS.set('brief.day', n.date); return false; } }
    return true;
  }
  async function morningRun() {
    if (!morningDue()) return; const day = ny().date; LS.set('brief.day', day);
    await runResearch(true); const r = A.data?.result, B = r?.brief; if (!B) return;
    ring('☀ Morning brief ready', `${B.market?.line || ''} ${ideas().length} idea${ideas().length === 1 ? '' : 's'} in the inbox.`, 'a');
  }

  function wire() {
    $('#autoMin').value = LS.get('auto.min', 70); $('#autoMin').onchange = () => { LS.set('auto.min', Math.max(50, Math.min(100, +$('#autoMin').value || 70))); $('#autoMin').value = LS.get('auto.min', 70); if (A.auto) call('auto/start', autoBody()).then(pollAuto).catch(() => {}); };
    $('#idRun').onclick = () => runResearch(); $('#idTargets').onclick = openTargets;
    $('#tgClose').onclick = $('#tgCancel').onclick = () => $('#mTargets').classList.remove('on'); $('#tgSave').onclick = saveTargets;
    $('#ideas').onclick = ev => { const l = ev.target.closest('[data-load]'), d = ev.target.closest('[data-dis]');
      if (l) { ev.preventDefault(); loadIdea(l.dataset.load); }
      if (d) { ev.preventDefault(); LS.set('ideas.dismissed', [...dismissed(), d.dataset.dis].slice(-300)); render(); call('auto/dismissed', { ids: [...dismissed()].slice(-150) }).catch(() => {}); } };
    $('#autoBtn').onclick = toggleAuto;
    $('#idBrief').onclick = ev => { const t = ev.target.closest('[data-sym]'); if (t && !ev.target.closest('a')) loadSymbol(t.dataset.sym); };
    $('#idBrief').addEventListener('toggle', ev => LS.set('brief.open', ev.target.open), true);
    $('#idMemory').addEventListener('toggle', ev => LS.set('mem.open', ev.target.open), true);
    $('#idMemory').onclick = ev => { const t = ev.target.closest('[data-sym]'); if (t) loadSymbol(t.dataset.sym); };
    load().then(() => { const id = new URLSearchParams(location.search).get('idea'); if (id) loadIdea(id); return morningRun(); });
    pollAuto(); setInterval(pollAuto, 10000);
    setInterval(morningRun, 60000);
    setInterval(() => { const m = A.data?.targets?.auto_minutes, r = A.data?.result; if (m > 0 && !A.busy && !document.hidden && (!r || Date.now() - r.at > m * 60000)) runResearch(true); else if (r) $('#idAge').textContent = `${r.source || 'this Mac'} · ${ago(r.at)}`; }, 60000);
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', wire) : wire();
})();
