// One menu for the whole app, plus the look switch (Tron or Classic).
// Loaded in the <head> of every page so the look is set before anything is drawn; the menu itself is built once the page is ready.
// It only moves between this app's own pages and reads whether Autopilot is on. It places no orders and changes no settings but the look.
(() => {
  if (window.NAV) return;
  const KEY = 'tws.look', root = document.documentElement;
  const look = () => { try { return JSON.parse(localStorage.getItem(KEY)) === 'classic' ? 'classic' : 'tron'; } catch (e) { return 'tron'; } };
  root.classList.toggle('tron', look() === 'tron');
  // A theme colour by name (the --tokens at the top of tron.css), or the page's own colour when the look does not set one.
  const tok = (name, fallback) => getComputedStyle(root).getPropertyValue('--' + name).trim() || fallback;

  const ICON = {
    agents: '<circle cx="5" cy="6" r="2.2"/><circle cx="19" cy="6" r="2.2"/><circle cx="12" cy="18" r="2.2"/><path d="M7.2 6h9.6M6.2 7.9l4.7 8.2M17.8 7.9l-4.7 8.2"/>',
    trading: '<path d="M2 12h4l3-7 4 14 3-9 2 2h4"/>',
    plan: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    book: '<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>',
    pulse: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    quant: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  };
  // [path, icon, name, what it is in plain words]
  const PAGES = [
    ['/terminal', 'agents', 'AGENTS', 'Home. The research agents hunt for trade ideas.'],
    ['/trading', 'trading', 'LIVE TRADING', 'Watch Autopilot buy and sell as it happens.'],
    ['/', 'plan', 'PLAN A TRADE', 'The Workstation: chart, entry, stop, goal and size.'],
    ['/book', 'book', 'TRADE BOOK', 'Every trade, and what each one gained or lost.'],
    ['/pulse', 'pulse', 'MARKET PULSE', 'What the whole market is doing today.'],
    ['/quant', 'quant', 'QUANT LAB', 'The math on one stock, drawn in 3D.'],
  ];
  const here = PAGES.find(p => p[0] === location.pathname) || PAGES[2];
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  let box, btn, menu, auto = false;

  const rows = () => [...menu.querySelectorAll('a')];
  const isOpen = () => !!box && box.classList.contains('open');
  function paint() {
    if (!box) return;
    box.classList.toggle('auto', auto);
    const tag = menu.querySelector('[data-auto]'); if (tag) tag.textContent = auto ? '● AUTOPILOT ON' : '';
    for (const b of menu.querySelectorAll('[data-look]')) b.classList.toggle('on', b.dataset.look === look());
  }
  function setLook(v) {
    v = v === 'classic' ? 'classic' : 'tron';
    if (v === look()) return;
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {}
    location.reload();   // charts pick their colours when they are made, so the page is drawn again in the new look
  }
  // Read-only: is Autopilot on? Shown as a green dot on the menu button so it is visible from every page.
  function ping() {
    if (document.hidden) return;
    fetch('/api/auto/status', { headers: { 'X-TWS': '1' } }).then(r => r.ok ? r.json() : null).then(j => { auto = !!(j && j.on); paint(); }).catch(() => {});
  }
  function open() {
    if (!box || isOpen()) return;
    box.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); ping();
    const cur = menu.querySelector('a.here') || rows()[0]; setTimeout(() => cur && cur.focus({ preventScroll: true }), 30);
  }
  function close(back) {
    if (!isOpen()) return;
    box.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus({ preventScroll: true });
  }
  const toggle = () => (isOpen() ? close(true) : open());

  function build() {
    if (box) return;
    box = document.createElement('div'); box.id = 'nav';
    box.innerHTML = `<button id="navBtn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="navMenu"
        data-tip="The menu. Click it to jump to any page of the app: Agents, Live Trading, Plan a Trade, Trade Book, Market Pulse or Quant Lab. The green dot means Autopilot is on.">
        <span class="bars"><i></i><i></i><i></i></span><span class="lab">MENU</span><b>${here[2]}</b><span class="dot" title="Autopilot is on"></span><span class="chev">▾</span></button>
      <div id="navMenu" role="menu" aria-label="Pages">
        <div class="navhd">GO TO<span>click a page, or press 1 to 6</span></div>
        ${PAGES.map((p, i) => `<a role="menuitem" href="${p[0]}"${p === here ? ' class="here" aria-current="page"' : ''} data-tip="${p[2]}: ${p[3]}"><kbd>${i + 1}</kbd>${svg(p[1])}<span><b>${p[2]}</b><small>${p[3]}</small></span><em>${p === here ? 'YOU ARE HERE' : ''}${p[0] === '/trading' ? '<u data-auto></u>' : ''}</em></a>`).join('')}
        <div class="navft" data-tip="The look of the whole app. Tron is the glowing grid. Classic is the look from before. It changes colours only, nothing about your trades."><span>LOOK</span><button type="button" data-look="tron">TRON</button><button type="button" data-look="classic">CLASSIC</button><span class="esc">ESC closes</span></div>
      </div>`;
    btn = box.querySelector('#navBtn'); menu = box.querySelector('#navMenu');
    const host = document.querySelector('.hdr, .top');
    if (host) host.insertBefore(box, host.firstChild); else { box.classList.add('float'); document.body.appendChild(box); }
    if (!document.getElementById('tronfloor')) { const f = document.createElement('div'); f.id = 'tronfloor'; f.setAttribute('aria-hidden', 'true'); f.innerHTML = '<i></i>'; document.body.appendChild(f); }

    btn.addEventListener('click', e => { e.stopPropagation(); toggle(); });
    menu.addEventListener('click', e => {
      const l = e.target.closest('[data-look]'); if (l) return setLook(l.dataset.look);
      const a = e.target.closest('a'); if (a && a.classList.contains('here')) { e.preventDefault(); close(true); }
    });
    document.addEventListener('click', e => { if (isOpen() && !box.contains(e.target)) close(); });
    // While the menu is open it owns the keys, so a page's own shortcuts do not fire underneath it.
    document.addEventListener('keydown', e => {
      if (!isOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
      const list = rows(), at = list.indexOf(document.activeElement);
      if (e.key === 'Escape') close(true);
      else if (e.key === 'ArrowDown') list[(at + 1) % list.length].focus();
      else if (e.key === 'ArrowUp') list[(at - 1 + list.length) % list.length].focus();
      else if (e.key === 'Home') list[0].focus();
      else if (e.key === 'End') list[list.length - 1].focus();
      else if (/^[1-6]$/.test(e.key) && !e.target.closest('input, textarea, select')) { const p = PAGES[e.key - 1]; if (p === here) close(true); else location.href = p[0]; }
      else if (e.key === 'Tab') return void setTimeout(() => { if (!box.contains(document.activeElement)) close(); }, 0);
      else return;
      e.preventDefault(); e.stopPropagation();
    }, true);
    paint(); ping(); setInterval(ping, 60000);
  }
  window.NAV = { open, close, toggle, look, setLook, tok, pages: PAGES.map(p => ({ path: p[0], name: p[2], what: p[3] })) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
