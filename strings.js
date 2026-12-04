// Strings: pinned yarn between related things on the page, like an evidence board.
// Each string is simulated as a hanging rope (a chain of points with gravity), so it sags, swings when its ends move, sways a little, and can be plucked with the pointer.
// Usage: Strings.source(() => [{ id, a: Element, b: Element, kind: 'same' | 'with' | 'against' | 'hover', tag?: 'text' }])
(() => {
  const cv = document.createElement('canvas'); cv.id = 'strings'; cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:5'; document.body.appendChild(cv);
  const ctx = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const KIND = { same: { lo: '#5e0a10', mid: '#c21f2b', hi: '#f0616a', w: 2.6, pin: ['#ff6b73', '#8e0f18'] },      // red yarn: the same stock in another box
    with: { lo: '#5b4420', mid: '#b8935a', hi: '#e8cf9c', w: 2.1, pin: ['#f3dca6', '#8a6a2c'] },                    // twine: moves together
    against: { lo: '#0e2a4d', mid: '#2f6fb8', hi: '#8cbcf2', w: 2.1, pin: ['#9cc8ff', '#174a86'] },                 // blue thread: moves the opposite way
    hover: { lo: '#5a4a00', mid: '#d8b400', hi: '#ffe97a', w: 2.1, pin: ['#fff2a0', '#a08400'] } };                 // yellow: whatever the pointer is on
  const BRASS = ['#ffe9a8', '#a8720f'], G = 0.32, S = new Map(), mouse = { x: -999, y: -999, vx: 0, vy: 0 };
  let source = () => [], W = 0, H = 0, dpr = 1, lastSync = 0, painted = false;
  function size() { dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  addEventListener('resize', size); size();
  addEventListener('mousemove', e => { mouse.vx = e.clientX - mouse.x; mouse.vy = e.clientY - mouse.y; mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  document.addEventListener('mouseleave', () => { mouse.x = mouse.y = -999; });

  // Where the pin goes: in the gutter beside the element, on the side facing the other end. If the element is scrolled out of its box, the string runs off that box's edge.
  function anchor(el, tx, side) {
    if (!el || !el.isConnected) return null; const r = el.getBoundingClientRect(); if (!r.width && !r.height) return null;
    const body = el.closest('.body'), b = body && body.getBoundingClientRect();
    let x = tx > r.right ? r.right + 4 : r.left - 4, y = r.top + Math.min(r.height / 2, 9), off = false; if (side === 'below') { x = r.left + r.width / 2; y = r.bottom + 3; }
    if (b) { if (y < b.top + 3) { y = b.top + 3; off = true; } else if (y > b.bottom - 3) { y = b.bottom - 3; off = true; } }
    return { x, y, off };
  }
  const mid = el => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
  function ends(s) {                                                             // current pin positions; keeps the last ones while the page is redrawing its rows
    const l = s.link; if (l.a?.isConnected && l.b?.isConnected) { const A = anchor(l.a, mid(l.b), l.aSide), B = anchor(l.b, mid(l.a), l.bSide); if (A && B) { s.A = A; s.B = B; } }
    return s.A && s.B;
  }
  function make(l) {
    const s = { link: l, kind: l.kind, A: null, B: null, grow: 0, alpha: 0, dying: false, phase: Math.random() * 6.28, loose: 0.7 + Math.random() * 0.6, tagA: 0, P: [], fuzz: [] };
    if (!ends(s)) return null;
    const n = Math.max(8, Math.min(24, Math.round(Math.hypot(s.B.x - s.A.x, s.B.y - s.A.y) / 26)));
    for (let i = 0; i <= n; i++) s.P.push({ x: s.A.x, y: s.A.y, px: s.A.x, py: s.A.y });                             // starts bunched at the first pin, then is drawn out to the second
    for (let i = 0; i < 7; i++) s.fuzz.push({ i: 1 + Math.floor(Math.random() * (n - 1)), a: Math.random() * 6.28, l: 1.5 + Math.random() * 2.5 });
    return s;
  }
  function sync() {
    let links = []; try { links = source() || []; } catch (e) {}
    const seen = new Set();
    for (const l of links) { if (!l.a || !l.b) continue; seen.add(l.id); const s = S.get(l.id);
      if (s && !s.dying) { s.link = l; s.kind = l.kind; } else { const m = make(l); if (m) S.set(l.id, m); } }
    for (const [id, s] of S) if (!seen.has(id) && !s.dying) { s.dying = true; s.seg = s.segNow; }                    // let go of the far end; it drops and fades
  }
  function step(s, t) {
    const P = s.P, n = P.length - 1; ends(s); const A = s.A, B = s.B;
    if (s.grow < 1) s.grow = Math.min(1, s.grow + 0.05); const g = 1 - Math.pow(1 - s.grow, 3);
    s.alpha = s.dying ? Math.max(0, s.alpha - 0.035) : Math.min(1, s.alpha + 0.12);
    P[0].x = A.x; P[0].y = A.y; if (!s.dying) { P[n].x = A.x + (B.x - A.x) * g; P[n].y = A.y + (B.y - A.y) * g; }
    const calm = still.matches, last = s.dying ? n : n - 1; let move = 0;
    for (let i = 1; i <= last; i++) { const p = P[i]; let vx = (p.x - p.px) * 0.982, vy = (p.y - p.py) * 0.982; p.px = p.x; p.py = p.y;
      const dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy;
      if (d2 < 900 && d2 > 0.01) { const d = Math.sqrt(d2), f = (30 - d) / 30; vx += dx / d * f * 1.1 + mouse.vx * 0.1 * f; vy += dy / d * f * 1.1 + mouse.vy * 0.1 * f; }   // the pointer pushes and plucks it
      if (!calm) vx += Math.sin(t * 0.0011 + s.phase + i * 0.4) * 0.016;                                               // a light draught
      p.x += vx; p.y += vy + G; move = Math.max(move, Math.abs(vx) + Math.abs(vy)); }
    const span = Math.hypot(P[n].x - A.x, P[n].y - A.y), seg = s.dying ? s.seg : Math.max(1, (span + Math.min(span * 0.05, 14) * s.loose) / n); s.segNow = seg;   // a little longer than the gap, so it hangs
    for (let k = 0; k < 8; k++) for (let i = 0; i < n; i++) { const a = P[i], b = P[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.001, df = (d - seg) / d;
      const ma = i === 0 ? 0 : 0.5, mb = i + 1 === n && !s.dying ? 0 : 0.5, tot = ma + mb; if (!tot) continue;
      a.x += dx * df * ma / tot; a.y += dy * df * ma / tot; b.x -= dx * df * mb / tot; b.y -= dy * df * mb / tot; }
    return move;
  }
  function trace(P) { ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); for (let i = 1; i < P.length - 1; i++) ctx.quadraticCurveTo(P[i].x, P[i].y, (P[i].x + P[i + 1].x) / 2, (P[i].y + P[i + 1].y) / 2); ctx.lineTo(P.at(-1).x, P.at(-1).y); }
  function yarn(s) {
    const K = KIND[s.kind] || KIND.same, w = K.w * (s.link.w || 1), P = s.P, e = P.at(-1); ctx.globalAlpha = s.alpha; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
    trace(P); ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 5; ctx.shadowOffsetX = 2.5; ctx.shadowOffsetY = 4.5;      // the shadow it casts on the board
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = w + 2; ctx.stroke(); ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
    ctx.strokeStyle = K.lo; ctx.lineWidth = w; ctx.stroke(); ctx.strokeStyle = K.mid; ctx.lineWidth = w - 0.9; ctx.stroke();
    ctx.lineCap = 'butt'; ctx.setLineDash([w * 0.8, w * 1.25]); ctx.strokeStyle = K.hi; ctx.lineWidth = w * 0.5; ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'round';   // the twist of the plies
    ctx.save(); ctx.translate(-0.5, -0.7); trace(P); ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 0.6; ctx.stroke(); ctx.restore();                               // light catching the top edge
    ctx.strokeStyle = K.hi; ctx.lineWidth = 0.5; ctx.globalAlpha = s.alpha * 0.4; ctx.beginPath();                                                                             // stray fibres
    for (const f of s.fuzz) { const p = P[f.i]; ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(f.a) * f.l, p.y + Math.sin(f.a) * f.l); } ctx.stroke(); ctx.globalAlpha = s.alpha;
    if (!s.dying && s.grow >= 1 && !s.B.off) { ctx.strokeStyle = K.mid; ctx.lineWidth = w * 0.65; ctx.beginPath(); ctx.moveTo(e.x, e.y);                                     // the loose end past the knot
      ctx.quadraticCurveTo(e.x + 4, e.y + 3, e.x + 3 + (P.at(-2).x - P.at(-2).px) * 2, e.y + 10); ctx.stroke(); }
  }
  function pin(x, y, r, c, a) {
    ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x + 1.5, y + 2.2, r, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fill();
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r); g.addColorStop(0, '#fff'); g.addColorStop(0.24, c[0]); g.addColorStop(1, c[1]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 0.7; ctx.stroke();
  }
  function pins(s) {
    const K = KIND[s.kind] || KIND.same, P = s.P, e = P.at(-1), loop = (x, y) => { ctx.globalAlpha = s.alpha; ctx.strokeStyle = K.mid; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 7); ctx.stroke(); };
    if (!s.A.off) { loop(P[0].x, P[0].y); pin(P[0].x, P[0].y, s.link.hub ? 5.2 : 4, s.link.hub ? BRASS : K.pin, s.alpha); }
    if (!s.dying && s.grow >= 1 && !s.B.off) { loop(e.x, e.y); pin(e.x, e.y, 4, K.pin, s.alpha); }
  }
  function tag(s) {                                                             // a small paper label hanging from the middle of the string
    const text = s.link.tag; if (!text || s.dying || s.grow < 1) return; const m = s.P[s.P.length >> 1];
    s.tagA += (Math.max(-0.7, Math.min(0.7, (m.x - m.px) * -0.16)) - s.tagA) * 0.12;
    ctx.save(); ctx.globalAlpha = s.alpha; ctx.translate(m.x, m.y); ctx.rotate(s.tagA); ctx.font = '600 9px "JetBrains Mono", ui-monospace, Menlo, monospace';
    const w = ctx.measureText(text).width + 10, h = 13; ctx.strokeStyle = '#d8c9a0'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 7); ctx.stroke();
    ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 4; ctx.shadowOffsetX = 1.5; ctx.shadowOffsetY = 2.5; ctx.fillStyle = '#efe3c2';
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-w / 2, 7, w, h, 2); else ctx.rect(-w / 2, 7, w, h); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#3b2a0e'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(text, 0, 7 + h / 2 + 0.5); ctx.restore();
  }
  let lastT = 0, acc = 0, lastDraw = 0, calm = false;
  function advance(t) { let move = 0; for (const [id, s] of S) { move = Math.max(move, step(s, t)); if (s.dying && s.alpha <= 0) S.delete(id); } mouse.vx *= 0.7; mouse.vy *= 0.7; calm = move < 0.35; }
  function paint() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); painted = true; for (const s of S.values()) yarn(s); for (const s of S.values()) pins(s); for (const s of S.values()) tag(s); ctx.globalAlpha = 1; }
  function loop(t) {
    requestAnimationFrame(loop); if (document.hidden) { lastT = t; return; }
    if (t - lastSync > 180) { lastSync = t; sync(); }
    if (!S.size) { if (painted) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); painted = false; } lastT = t; return; }
    acc += Math.min(t - lastT, 100); lastT = t; let n = 0; while (acc >= 16.6 && n < 6) { advance(t); acc -= 16.6; n++; }      // the rope runs on the clock, so it behaves the same on any screen
    if (acc > 100) acc = 0; if (!n || (calm && t - lastDraw < 32)) return; lastDraw = t; paint();                                 // redraw half as often while nothing much is moving
  }
  requestAnimationFrame(loop);
  window.Strings = { source(fn) { source = fn; lastSync = 0; }, run(n = 120) { sync(); for (let i = 0; i < n; i++) advance(performance.now() + i * 16.6); paint(); }, list: () => [...S.entries()].map(([id, s]) => ({ id, kind: s.kind, tag: s.link.tag, dying: s.dying, a: s.A, b: s.B, sag: Math.max(...s.P.map(p => p.y)) - Math.max(s.A.y, s.B.y) })) };
})();
