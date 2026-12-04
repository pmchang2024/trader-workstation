// Ideas inbox (research agents) + targets editor + Autopilot for the Alpaca PAPER account.
// Autopilot only ever sends orders flagged auto:true, which the local server refuses for a live account.
(() => {
  const A = { data: null, busy: false, auto: false, state: '', tickBusy: false, lastTick: 0 };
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
    $('#idBrief').innerHTML = !B ? '' : `<details class="brief" ${LS.get('brief.open', true) ? 'open' : ''}><summary style="cursor:pointer;list-style:none"><span class="lbl" style="color:#ffd27a">☀ Morning brief · ${B.total} headlines, last ${B.hours} h</span>
        <div class="bl">${esc(B.market?.line || '')}</div></summary>
      <div class="id-trace" style="margin:6px 0">${B.topics.map(([n, c]) => `<span>${esc(n)} <b>${c}</b></span>`).join('')}</div>
      ${B.mentions.length ? `<div class="lbl" style="margin:6px 0 2px">Stocks in the news vs their charts</div><table><tbody>${B.mentions.map(m => `<tr class="click" data-sym="${esc(m.sym)}"><td><b>${esc(m.sym)}</b></td><td class="dim">${m.count}×</td>
        <td class="${m.news === 'good' ? 'up' : m.news === 'bad' ? 'dn' : 'dim'}">${m.news} news</td><td>${m.chart ? `<span class="${m.chart.trend === 'up' ? 'up' : m.chart.trend === 'down' ? 'dn' : 'dim'}">${m.chart.trend === 'up' ? '▲' : m.chart.trend === 'down' ? '▼' : '•'}</span> ${esc(m.chart.text)}` : '—'}</td>
        <td class="${m.agree === 'agree' ? 'up' : m.agree === 'conflict' ? 'am' : 'dim'}">${esc(m.read)}${m.idea ? ' · <b>idea below</b>' : ''}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="lbl" style="margin:8px 0 2px">Top headlines</div><div class="hl">${B.headlines.map(h => `<a href="${esc(h.link)}" target="_blank" rel="noopener"><span class="${h.tone === 'pos' ? 'up' : h.tone === 'neg' ? 'dn' : 'dim'}">●</span> ${esc(h.title)} <span class="dim">· ${esc(h.src)}</span></a>`).join('')}</div></details>`;
    const M = r?.memory, pc = g => g.n ? Math.round(g.wins / g.n * 100) + '%' : '—', sg = v => v == null ? '—' : `<span class="${v > 0 ? 'up' : v < 0 ? 'dn' : 'dim'}">${v > 0 ? '+' : ''}${v.toFixed(2)}</span>`;
    const mrow = (g, sub) => `<tr${sub ? ' class="dim"' : ''}><td>${sub ? '&nbsp;&nbsp;' : ''}${esc(g.name)}${g.n && g.n < 20 ? ' <span class="am" title="Too few trades to trust yet">few</span>' : ''}</td><td>${g.seen}</td><td>${g.n}</td><td>${g.n ? `${g.wins} (${pc(g)})` : '—'}</td><td>${g.goal} / ${g.stop}</td><td>${g.n ? sg(g.avg) : '—'}</td><td>${sg(g.swing)}</td></tr>`;
    $('#idMemory').innerHTML = !M ? '' : `<details class="brief mem" ${LS.get('mem.open', false) ? 'open' : ''}><summary style="cursor:pointer;list-style:none"><span class="lbl" style="color:#9cc2ff">🧠 Memory · ${M.replayed} past ideas replayed, ${M.liveDone} of ${M.live} real ideas checked</span>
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
    $('#tgSyms').value = T.symbols.join(', '); $('#tgWatch').checked = !!T.use_watchlist;
    $('#tgSetups').innerHTML = Object.entries(A.data.setups).map(([k, n]) => `<label style="flex-direction:row;align-items:center;gap:6px;font-size:11.5px;color:var(--text)"><input type="checkbox" value="${k}" style="width:auto" ${T.setups.includes(k) ? 'checked' : ''}> ${esc(n)}</label>`).join('');
    $('#tgMin').value = T.min_score; $('#tgMax').value = T.max_ideas; $('#tgAtr').value = T.stop_atr; $('#tgR').value = String(T.target_r); $('#tgPrice').value = T.min_price; $('#tgVol').value = T.min_dollar_volume_m;
    $('#tgAvoid').value = T.avoid_words.join(', '); $('#tgAuto').value = T.auto_minutes; $('#tgMorning').value = T.morning_time; $('#tgGh').value = T.github_ideas_url; $('#mTargets').classList.add('on');
  }
  async function saveTargets() {
    try {
      const r = await call('agents/targets', { symbols: $('#tgSyms').value, use_watchlist: $('#tgWatch').checked, setups: [...document.querySelectorAll('#tgSetups input:checked')].map(x => x.value),
        min_score: $('#tgMin').value, max_ideas: $('#tgMax').value, stop_atr: $('#tgAtr').value, target_r: $('#tgR').value, min_price: $('#tgPrice').value, min_dollar_volume_m: $('#tgVol').value,
        avoid_words: $('#tgAvoid').value, auto_minutes: $('#tgAuto').value, morning_time: $('#tgMorning').value.trim(), github_ideas_url: $('#tgGh').value });
      A.data.targets = r.targets; $('#mTargets').classList.remove('on'); toast('Targets saved.', 'g'); runResearch();
    } catch (e) { toast(`<b>Could not save</b><br>${esc(e.message)}`, 'r'); }
  }

  // ---------- Autopilot (Alpaca paper only) ----------
  const autoLog = () => LS.get('auto.log', []).filter(x => x.date === ny().date);
  function renderAuto() {
    const c = S.cfg, cap = Math.min(c.max_trades_per_day, 5), used = autoLog();
    $('#autoBox').classList.toggle('on', A.auto); $('#autoBtn').textContent = A.auto ? '■ Stop Autopilot' : 'Turn on'; $('#autoBtn').className = A.auto ? 'dng' : '';
    $('#autoState').textContent = A.auto ? '· ON · ' + (A.state || 'starting…') : '· off';
    $('#autoMsg').innerHTML = `When on, it watches the ideas above and buys on your <b>Alpaca practice account</b> when a price climbs above its buy level, with the stop and goal attached. Limits from your Rules: up to <b>${cap}</b> trades a day, <b>$${nf(c.max_loss_per_trade_usd, 0)}</b> max loss each, <b>$${nf(c.max_daily_loss_usd, 0)}</b> a day, entries ${esc(c.no_entries_before)}–${esc(c.no_entries_after)} ET, everything sold by ${esc(c.flat_by)} ET. Today: ${used.length} trade${used.length === 1 ? '' : 's'}${used.length ? ' (' + used.map(x => esc(x.sym)).join(', ') + ')' : ''}. Prices here can be delayed, so entries can be late. It stops when you close this window. It cannot trade real money.`;
  }
  const setState = s => { if (A.state !== s) { A.state = s; renderAuto(); } };
  async function tick(opts = {}) {
    if (!A.auto || A.tickBusy) return; A.tickBusy = true;
    try {
      const st = await call('broker/status');
      if (!st.connected || st.mode !== 'paper') { stopAuto(st.connected ? 'Autopilot stopped: the broker is not on a paper account.' : 'Autopilot stopped: Alpaca is not connected.'); return; }
      const mk = market(), n = mk.n, c = S.cfg, log0 = autoLog(), mine = new Set(log0.map(x => x.sym));
      if (!mk.open && !opts.ignoreClock) return setState('waiting for the market to open');
      const flat = ruleMin('flat_by', n.date), pos = await call('broker/positions');
      if (flat != null && n.min >= flat && !opts.ignoreClock) {
        for (const p of pos.filter(p => mine.has(p.symbol))) { await call('broker/close/' + p.symbol, {}); log(`<span class="am">AUTOPILOT</span> flat-by ${esc(c.flat_by)}: sold ${esc(p.symbol)}`); ring('Autopilot: flat for the day', `Sold ${p.symbol} at ${c.flat_by} ET`, 'a'); }
        return setState('flat for the day');
      }
      const b = ruleMin('no_entries_before', n.date), a = ruleMin('no_entries_after', n.date);
      if (!opts.ignoreClock && ((b != null && n.min < b) || (a != null && n.min > a))) return setState(n.min < b ? `waiting for ${c.no_entries_before} ET` : 'entry window closed · managing open trades');
      const cap = Math.min(c.max_trades_per_day, 5), acct = st.account, dayPL = acct.equity - acct.last_equity;
      if (log0.length >= cap) return setState(`daily trade limit reached (${cap})`);
      if (dayPL <= -c.max_daily_loss_usd) return setState(`daily loss limit hit ($${nf(-dayPL)}): no new trades`);
      const usedRisk = log0.reduce((t, x) => t + x.maxLoss, 0), minScore = +$('#autoMin').value || 70, r = A.data?.result;
      if (!r || Date.now() - r.at > 30 * 36e5) return setState('ideas are stale: run research');
      const blocked = new Set(c.blocked.split(/[\s,]+/).filter(Boolean).map(s => s.toUpperCase())), held = new Set(pos.map(p => p.symbol));
      const cands = ideas().filter(i => i.score >= minScore && !mine.has(i.sym) && !held.has(i.sym) && !blocked.has(i.sym));
      if (!cands.length) return setState(`no ideas scoring ${minScore}+ left to watch`);
      const quotes = await api.spark(cands.map(i => i.sym).slice(0, 20)), last = s => (quotes?.[s]?.close || []).filter(x => x != null).at(-1);
      for (const i of cands) {
        const p = last(i.sym); if (!(p > 0)) continue;
        if (p < i.trigger || p <= i.stop) continue;                                  // not triggered yet
        if (p > i.trigger + i.risk * .5) continue;                                    // already ran: don't chase
        const rps = p - i.stop, rr = (i.target - p) / rps; if (rr < c.min_reward_risk) continue;
        const qty = Math.min(Math.floor(c.max_loss_per_trade_usd / rps), Math.floor(Math.min(c.budget, acct.equity) * Math.min(c.max_position_pct, 50) / 100 / p), Math.floor(c.max_order_usd / p)), maxLoss = qty * rps;
        if (qty < 1 || qty * p < c.min_order_usd || usedRisk + maxLoss > c.max_daily_loss_usd) continue;
        const o = await call('broker/order', { symbol: i.sym, qty, stop: i.stop, target: i.target, ref: p, auto: true });
        LS.set('auto.log', [...LS.get('auto.log', []).slice(-200), { date: n.date, sym: i.sym, qty, entry: p, stop: i.stop, target: i.target, maxLoss, score: i.score, id: o.order.id, t: Date.now() }]);
        ring(`Autopilot bought ${i.sym} (paper)`, `${qty} shares near $${px(p)} · stop ${px(i.stop)} · goal ${px(i.target)}`, 'g');
        log(`<span class="up">AUTOPILOT</span> BUY ${qty} ${esc(i.sym)} ~$${px(p)} · stop ${px(i.stop)} · goal ${px(i.target)} · max loss $${nf(maxLoss)} · idea score ${i.score} → ${esc(o.order.status)}`);
        $('#bkRefresh')?.click(); return setState(`bought ${i.sym} · watching ${cands.length - 1} more`);   // one order per check
      }
      setState(`watching ${cands.length} idea${cands.length === 1 ? '' : 's'}: ${cands.slice(0, 4).map(i => `${i.sym} > ${px(i.trigger)}`).join(', ')}`);
    } catch (e) { setState('error: ' + e.message); log(`<span class="dn">AUTOPILOT</span> ${esc(e.message)}`); }
    finally { A.tickBusy = false; A.lastTick = Date.now(); }
  }
  function stopAuto(why) { A.auto = false; A.state = ''; renderAuto(); if (why) { toast(esc(why), 'a'); log(`AUTOPILOT off: ${esc(why)}`); } }
  async function toggleAuto() {
    if (A.auto) return stopAuto('Autopilot turned off. Open trades keep their stop and goal at Alpaca.');
    let st; try { st = await call('broker/status'); } catch (e) { return toast(esc(e.message), 'r'); }
    if (!st.connected) return toast('<b>Connect an Alpaca paper account first</b><br>Use the Broker box on the right.', 'a');
    if (st.mode !== 'paper') return toast('<b>Autopilot is for the practice account only</b><br>Disconnect and connect your Alpaca Paper keys.', 'a');
    const c = S.cfg;
    if (!confirm(`Turn on Autopilot for your Alpaca PAPER account?\n\nIt will buy ideas scoring ${+$('#autoMin').value || 70}+ when they trade above their buy level, with a stop and a goal attached.\nLimits: ${Math.min(c.max_trades_per_day, 5)} trades a day, $${c.max_loss_per_trade_usd} max loss each, $${c.max_daily_loss_usd} a day, all sold by ${c.flat_by} ET.\n\nPractice money only. Keep this window open and watch it.`)) return;
    A.auto = true; A.state = ''; renderAuto(); log(`AUTOPILOT on (Alpaca paper, min score ${+$('#autoMin').value || 70})`); tick();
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
    $('#autoMin').value = LS.get('auto.min', 70); $('#autoMin').onchange = () => { LS.set('auto.min', Math.max(50, Math.min(100, +$('#autoMin').value || 70))); $('#autoMin').value = LS.get('auto.min', 70); };
    $('#idRun').onclick = () => runResearch(); $('#idTargets').onclick = openTargets;
    $('#tgClose').onclick = $('#tgCancel').onclick = () => $('#mTargets').classList.remove('on'); $('#tgSave').onclick = saveTargets;
    $('#ideas').onclick = ev => { const l = ev.target.closest('[data-load]'), d = ev.target.closest('[data-dis]');
      if (l) { ev.preventDefault(); loadIdea(l.dataset.load); }
      if (d) { ev.preventDefault(); LS.set('ideas.dismissed', [...dismissed(), d.dataset.dis].slice(-300)); render(); } };
    $('#autoBtn').onclick = toggleAuto;
    $('#idBrief').onclick = ev => { const t = ev.target.closest('[data-sym]'); if (t && !ev.target.closest('a')) loadSymbol(t.dataset.sym); };
    $('#idBrief').addEventListener('toggle', ev => LS.set('brief.open', ev.target.open), true);
    $('#idMemory').addEventListener('toggle', ev => LS.set('mem.open', ev.target.open), true);
    $('#idMemory').onclick = ev => { const t = ev.target.closest('[data-sym]'); if (t) loadSymbol(t.dataset.sym); };
    load().then(() => { const id = new URLSearchParams(location.search).get('idea'); if (id) loadIdea(id); return morningRun(); });
    const beat = () => LS.set('auto.status', { on: A.auto, state: A.state, t: Date.now() }); beat();
    setInterval(() => { if (A.auto) tick(); beat(); }, 20000);
    setInterval(morningRun, 60000);
    setInterval(() => { const m = A.data?.targets?.auto_minutes, r = A.data?.result; if (m > 0 && !A.busy && !document.hidden && (!r || Date.now() - r.at > m * 60000)) runResearch(true); else if (r) $('#idAge').textContent = `${r.source || 'this Mac'} · ${ago(r.at)}`; }, 60000);
    window.__auto = { tick, state: () => A };                                         // for testing from the console
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', wire) : wire();
})();
