// Broker panel + "Send to Alpaca" for the trade plan. Talks only to this Mac's server (/api/broker/*),
// which holds the keys. Real orders always go through a confirm window; live orders also need the symbol typed.
(() => {
  const B = { st: null, pos: [], ord: [], busy: false, timer: null };
  const call = async (p, body) => {
    const r = await fetch('/api/broker/' + p, { method: body ? 'POST' : 'GET', headers: { 'X-TWS': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({ error: 'Bad reply from the local server.' }));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j;
  };
  const live = () => B.st?.mode === 'live';
  const usd = n => n == null || !isFinite(n) ? '—' : '$' + nf(n, 2);
  const tag = m => `<span class="mode-tag ${m}">${m === 'live' ? 'LIVE · REAL MONEY' : 'PAPER'}</span>`;
  const t2 = s => s ? new Date(s).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

  async function refresh(quiet) {
    try {
      B.st = await call('status');
      if (B.st.connected) [B.pos, B.ord] = await Promise.all([call('positions'), call('orders')]);
    } catch (e) { if (!quiet) toast(`<b>Broker</b><br>${esc(e.message)}`, 'r'); B.err = e.message; }
    render();
  }
  function render() {
    const c = B.st?.connected;
    $('#bkSetup').style.display = c ? 'none' : ''; $('#bkLive').style.display = c ? '' : 'none'; $('#bkDisc').style.display = c ? '' : 'none';
    $('#bkMode').innerHTML = c ? tag(B.st.mode) : '<span class="mode-tag" style="background:rgba(255,255,255,.06);color:var(--dim)">not connected</span>';
    window.onPlanRendered?.(window.__planOk);
    if (!c) return;
    const a = B.st.account || {}, day = a.equity - a.last_equity;
    $('#bkAcct').innerHTML = [['Equity', usd(a.equity)], ['Today', `<span class="${ud(day)}">${sMoney(day)}</span>`], ['Buying power', usd(a.buying_power)],
      ['Cash', usd(a.cash)], ['Day trades (5d)', `${a.daytrade_count ?? '—'}${a.equity < 25000 ? ' <span class="dim">of 3</span>' : ''}`], ['Market', B.st.clock ? (B.st.clock.is_open ? '<span class="up">open</span>' : '<span class="dim">closed</span>') : '—']]
      .map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
    const w = [];
    if (a.trading_blocked || a.account_blocked) w.push('<span class="tag r" style="white-space:normal">Alpaca has trading blocked on this account.</span>');
    if (a.equity < 25000 && a.daytrade_count >= 3) w.push('<span class="tag a" style="white-space:normal">Pattern-day-trader limit: under $25k you get 3 day trades per 5 days. Another one can lock the account.</span>');
    if (live()) w.push('<span class="tag r" style="white-space:normal">LIVE account: orders sent from here use real money.</span>');
    $('#bkWarn').innerHTML = w.join(' ');
    $('#bkPos').innerHTML = B.pos.length ? B.pos.map(p => `<tr><td><b>${esc(p.symbol)}</b></td><td>${p.qty} sh</td><td class="dim">avg ${px(p.avg)}</td><td>${px(p.price)}</td><td class="${ud(p.pl)}">${sMoney(p.pl)}</td><td><button data-close="${esc(p.symbol)}" class="dng" style="padding:1px 7px">Sell all</button></td></tr>`).join('')
      : '<tr><td class="dim">No positions.</td></tr>';
    const open = s => ['new', 'accepted', 'pending_new', 'partially_filled', 'held', 'accepted_for_bidding', 'pending_replace'].includes(s);
    const row = (o, leg) => `<tr><td class="dim" style="white-space:nowrap">${leg ? '↳' : t2(o.submitted_at)}</td><td>${leg ? '' : '<b>' + esc(o.symbol) + '</b>'}</td><td class="${o.side === 'buy' ? 'up' : 'dn'}">${o.side} ${o.qty}</td>` +
      `<td>${o.type}${o.stop_price ? ' ' + px(o.stop_price) : o.limit_price ? ' ' + px(o.limit_price) : ''}</td><td class="${o.status === 'filled' ? 'up' : open(o.status) ? 'am' : 'dim'}">${o.status.replace(/_/g, ' ')}${o.filled_avg_price ? ' @' + px(o.filled_avg_price) : ''}</td>` +
      `<td>${open(o.status) && !leg ? `<button data-cancel="${o.id}" style="padding:1px 7px">Cancel</button>` : ''}</td></tr>`;
    $('#bkOrd').innerHTML = B.ord.length ? B.ord.map(o => row(o) + (o.legs || []).map(l => row(l, true)).join('')).join('') : '<tr><td class="dim">No orders in the last 3 days.</td></tr>';
  }

  // step 6 button
  window.onPlanRendered = ok => {
    window.__planOk = ok; const b = $('#btnBroker'); if (!b) return;
    const c = B.st?.connected; b.style.display = c ? '' : 'none'; if (!c) return;
    b.disabled = !ok || B.busy; b.className = 'live-btn' + (ok ? ' armed' : '') + (live() ? ' real' : '');
    b.textContent = live() ? '⚠ Send REAL order to Alpaca' : 'Send to Alpaca paper account';
  };
  function openConfirm() {
    const p = S.plan, z = S.size; if (!p || !z || !S.risk?.pass) return;
    const q = Q(p.sym).price, L = live();
    $('#mbTitle').textContent = L ? 'Send a REAL order to Alpaca' : 'Send to Alpaca (paper)';
    $('#mbBanner').innerHTML = L ? '<div class="realbanner"><b>Real money.</b> This buys real shares in your live Alpaca account. A stop is not a guarantee: in a fast market it can fill worse.</div>' : '';
    $('#mbText').textContent = `ALPACA ${L ? 'LIVE' : 'PAPER'} · bracket order
  BUY ${z.qty} ${p.sym} at market, good for today
  then automatically:
    sell at ${px(p.target)} (take-profit, limit)
    or sell at ${px(p.stop)} (stop-loss, stop)
  about $${nf(z.cost)} · max loss about $${nf(z.maxLoss)} at the stop
  last price here ${px(q)} (delayed; Alpaca fills at its live price)
  risk check: PASS`;
    $('#mbTypeL').style.display = L ? '' : 'none'; $('#mbType').value = '';
    $('#mbYes').disabled = L; $('#mbYes').textContent = L ? `Send REAL order` : 'Send paper order';
    $('#mbYes').className = L ? 'dng' : 'pri';
    $('#mBroker').classList.add('on'); (L ? $('#mbType') : $('#mbYes')).focus();
  }
  async function send() {
    const p = S.plan, z = S.size; if (!p || !z || !S.risk?.pass || B.busy) return;
    B.busy = true; $('#mBroker').classList.remove('on'); window.onPlanRendered(window.__planOk);
    try {
      const r = await call('order', { symbol: p.sym, qty: z.qty, stop: p.stop, target: p.target, ref: Q(p.sym).price, confirm: live() ? $('#mbType').value.trim().toUpperCase() : undefined });
      toast(`<b>Sent to Alpaca ${r.mode === 'live' ? 'LIVE' : 'paper'}</b><br>BUY ${z.qty} ${esc(p.sym)} · ${esc(r.order.status)}<br>stop ${px(p.stop)} · target ${px(p.target)}`, 'g'); beep?.(660);
      log(`<span class="up">ALPACA ${r.mode.toUpperCase()}</span> BUY ${z.qty} ${esc(p.sym)} bracket stop ${px(p.stop)} target ${px(p.target)} → ${esc(r.order.status)} (${esc(r.order.id)})`);
    } catch (e) { toast(`<b>Alpaca refused the order</b><br>${esc(e.message)}`, 'r'); log(`<span class="dn">ALPACA</span> order failed: ${esc(e.message)}`); }
    B.busy = false; await refresh(true);
  }

  function wire() {
    $('#bkModeSel').onchange = () => { $('#bkAckL').style.display = $('#bkModeSel').value === 'live' ? '' : 'none'; };
    $('#bkForm').onsubmit = async ev => {
      ev.preventDefault(); const btn = ev.submitter || $('#bkForm button'); btn.disabled = true; btn.textContent = 'Checking keys with Alpaca…';
      try {
        B.st = await call('connect', { key: $('#bkKey').value, secret: $('#bkSecret').value, mode: $('#bkModeSel').value, ack: $('#bkAck').value.trim() });
        $('#bkKey').value = $('#bkSecret').value = $('#bkAck').value = '';
        toast(`<b>Alpaca connected</b> (${B.st.mode})`, 'g'); log(`Alpaca ${B.st.mode} account connected (${esc(B.st.key)})`); await refresh(true);
      } catch (e) { toast(`<b>Could not connect</b><br>${esc(e.message)}`, 'r'); }
      btn.disabled = false; btn.textContent = 'Connect';
    };
    $('#bkDisc').onclick = async () => { if (!confirm('Disconnect Alpaca? The saved keys are deleted from this Mac. Open orders stay open at Alpaca.')) return; B.st = await call('disconnect', {}); B.pos = B.ord = []; log('Alpaca disconnected'); render(); };
    $('#bkRefresh').onclick = () => refresh();
    $('#brokerCard').onclick = async ev => {
      const cx = ev.target.closest('[data-cancel]'), cl = ev.target.closest('[data-close]');
      try {
        if (cx) { if (!confirm('Cancel this order at Alpaca?')) return; await call('cancel/' + cx.dataset.cancel, {}); toast('Cancel sent.', 'a'); }
        if (cl) { const s = cl.dataset.close; let conf;
          if (live()) { conf = prompt(`REAL MONEY: sell all ${s} at market and cancel its stop/target orders?\nType ${s} to confirm.`); if (conf?.trim().toUpperCase() !== s) return; }
          else if (!confirm(`Sell all ${s} at market (paper) and cancel its stop/target orders?`)) return;
          await call('close/' + s, { confirm: conf?.trim().toUpperCase() }); toast(`Sell order sent for ${esc(s)}.`, 'a'); log(`ALPACA close ${esc(s)}`); }
      } catch (e) { toast(`<b>Alpaca</b><br>${esc(e.message)}`, 'r'); }
      if (cx || cl) setTimeout(() => refresh(true), 800);
    };
    $('#btnBroker').onclick = openConfirm;
    $('#mbNo').onclick = () => { $('#mBroker').classList.remove('on'); log('Alpaca order cancelled before sending'); };
    $('#mbType').oninput = () => { $('#mbYes').disabled = $('#mbType').value.trim().toUpperCase() !== S.plan?.sym; };
    $('#mbYes').onclick = send;
    refresh(true); B.timer = setInterval(() => { if (B.st?.connected && !document.hidden) refresh(true); }, 10000);
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', wire) : wire();
})();
