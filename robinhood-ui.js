// Robinhood hand-off. Robinhood has no official stock-trading API, so this never logs in or places anything:
// it opens the stock's Robinhood page beside your research and gives you the order details to enter yourself.
(() => {
  const url = s => 'https://robinhood.com/stocks/' + encodeURIComponent(String(s).replace(/\./g, '-'));
  const openRH = s => window.open(s ? url(s) : 'https://robinhood.com/', 'robinhood');
  const copy = async t => {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {
      const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = 0; document.body.appendChild(a); a.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {}
      document.body.removeChild(a); return ok;
    }
  };
  const ticket = (p, z) => `ROBINHOOD · ${p.sym} · enter these yourself
  1) BUY   ${z.qty} shares of ${p.sym} · Market order
           (about $${nf(z.cost)} at the delayed price here)
  2) STOP  right after it fills: Sell ${z.qty} · Stop loss order
           stop price ${px(p.stop)} · good for day
  3) GOAL  sell at ${px(p.target)} (limit sell, or set a price alert there)
  max loss about $${nf(z.maxLoss)} if the stop fills at ${px(p.stop)}
  flat by ${S.cfg.flat_by} ET either way`;

  function sync() {
    const b = $('#btnRH'), ok = !!window.__rhOk; if (!b) return;
    b.disabled = !ok; b.classList.toggle('armed', ok);
    $('#rhOpen').textContent = `Open ${S.sym} in Robinhood ↗`;
  }
  const prev = window.onPlanRendered;
  window.onPlanRendered = ok => { prev?.(ok); window.__rhOk = ok; sync(); };

  function wire() {
    $('#rhOpen').onclick = () => { openRH(S.sym); log(`opened ${esc(S.sym)} in Robinhood`); };
    $('#rhHome').onclick = () => openRH();
    $('#btnRH').onclick = () => {
      const p = S.plan, z = S.size; if (!p || !z || !S.risk?.pass) return;
      $('#rhText').textContent = ticket(p, z); $('#rhTrack').disabled = false; $('#mRH').classList.add('on');
    };
    $('#rhNo').onclick = () => $('#mRH').classList.remove('on');
    $('#rhCopy').onclick = async () => { toast(await copy($('#rhText').textContent) ? 'Order details copied.' : 'Could not copy. Select the text instead.', 'a'); };
    $('#rhGo').onclick = async () => {
      const p = S.plan; if (!p) return; await copy($('#rhText').textContent); openRH(p.sym);
      toast(`<b>Robinhood opened for ${esc(p.sym)}</b><br>Order details are copied. You place the order there.`, 'g');
      log(`Robinhood hand-off: ${esc(p.sym)} (details copied; nothing was placed by this app)`);
    };
    $('#rhTrack').onclick = () => { $('#rhTrack').disabled = true; $('#mRH').classList.remove('on'); placePaper(); log('tracked the Robinhood trade on the board as a paper copy'); };
    new MutationObserver(sync).observe($('#planSym'), { childList: true, characterData: true, subtree: true }); sync();
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', wire) : wire();
})();
