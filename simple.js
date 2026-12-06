// Simple view: plain words for the jargon, plus a "what this means right now" line on every box.
// Loaded after app.js (workstation) or pulse.js (Market Pulse). Turn on with the 🙂 Simple button; it is remembered.
(() => {
  const PAGE = document.getElementById('leanCard') ? 'ws' : 'pulse';
  const KEY = 'tws.simple';
  const on = () => document.body.classList.contains('simple');
  const $ = s => document.querySelector(s);
  const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const m = n => n == null || !isFinite(n) ? '—' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sm = n => (n >= 0 ? '+' : '−') + m(Math.abs(n));

  // ---------- plain words: exact on-screen text → [simple text, what it means] ----------
  const WORDS = {
    // box titles
    'Watchlist': ['My stocks', 'Stocks you are keeping an eye on.'],
    'Scanner': ['Stock finder', 'Looks through many stocks for ones setting up a move.'],
    'Movers': ['Biggest movers today', 'Stocks going up or down the most today.'],
    'Paper account': ['Practice money', 'Fake money for practicing. Nothing here is real.'],
    'Alerts': ['Reminders', 'A ping when a price or a time you pick is reached.'],
    'Why': ['What the chart shows', 'Each sign below is one clue about the direction.'],
    'Levels to watch': ['Prices to watch', 'Prices where the stock often stops, bounces or speeds up.'],
    'Latest 30 windows': ['Last 30 fifteen-minute chunks', 'Green went up in that 15 minutes, red went down.'],
    // buttons
    'ORB': ['Early breakouts', 'Opening-range breakout: the price climbs above its high from the first 15 minutes of the day.'],
    'Daily': ['Longer setups', 'Setups on the daily chart: new 20-day highs, pauses after a run, big drops.'],
    'Gainers': ['Up most', 'Stocks up the most today.'], 'Losers': ['Down most', 'Stocks down the most today.'], 'Active': ['Busiest', 'Stocks with the most shares traded today.'],
    'Flatten all': ['Sell everything', 'Closes every open practice trade at the current price.'],
    'EMA 9': ['Fast avg', 'EMA 9: the average of the last 9 bars, weighted toward the newest. Shows the very short-term direction.'],
    'SMA 20': ['20 avg', 'SMA 20: the plain average of the last 20 bars.'],
    'SMA 50': ['50 avg', 'SMA 50: the average of the last 50 bars. A medium-term trend line.'],
    'SMA 200': ['200 avg', 'SMA 200: the average of the last 200 bars. The big long-term trend line.'],
    'VWAP': ['Avg price paid', 'VWAP: the average price everyone paid today, weighted by how many shares traded. Above it, buyers are winning the day.'],
    'BB 20': ['Normal range', 'Bollinger bands: a band around the 20 average showing the usual up-and-down range. Outside it is unusual.'],
    'RSI 14': ['Speed meter (RSI)', 'RSI: how fast and hard the price has moved, from 0 to 100. Over 70 = ran up a lot (may cool off). Under 30 = dropped a lot (may bounce).'],
    'MACD 12 26 9': ['Push meter (MACD)', 'MACD: compares a fast and a slow average. Line above its signal line = the push is up.'],
    'Journal': ['Trade history', 'Every practice trade you closed.'],
    '15M Recorder': ['15-min tracker', 'Logs whether each 15-minute chunk of the day went up or down.'],
    'Time Machine detail': ['Practice-run results', 'Full results of the practice runs from step 3.'],
    'Log': ['Activity', 'Everything the app did, in order.'],
    'Run the Time Machine': ['Run 10,000 practice runs', 'Replays your plan on many past days to see how often it hit the profit or the loss price first.'],
    'Review & place paper order': ['Review & place fake order', 'Opens a final check. Nothing happens until you say yes. It is practice money.'],
    // symbol facts
    'Prev close': ["Yesterday's close", 'The last price yesterday.'],
    'Open': ["Today's first price", 'The first price when the market opened today.'],
    'Day range': ["Today's low → high", 'The lowest and highest prices today.'],
    '52w range': ['1-year low → high', 'The lowest and highest prices in the last year.'],
    'Volume': ['Shares traded', 'How many shares changed hands today. "×avg" compares it to a normal day.'],
    'ATR 14 (daily)': ['Usual daily swing', 'ATR: how much the price usually moves in a day.'],
    'RSI 14 (daily)': ['Speed meter (0–100)', 'RSI: over 70 = ran up a lot, under 30 = dropped a lot, in between = normal.'],
    'vs SMA 20': ['vs 1-month average', 'Is the price above or below its average of the last 20 trading days?'],
    'vs SMA 50': ['vs 2½-month average', 'Is the price above or below its average of the last 50 trading days?'],
    'vs SMA 200': ['vs 10-month average', 'Is the price above or below its average of the last 200 trading days? Above usually means a long-term uptrend.'],
    'From 52w high': ['Below 1-year high', 'How far the price is under its highest price of the year.'],
    'Opening range': ['First 15 min range', 'The low and high of the first 15 minutes of the day.'],
    'overbought': ['ran up a lot', 'RSI over 70.'], 'oversold': ['dropped a lot', 'RSI under 30.'], 'neutral': ['normal', 'RSI between 30 and 70.'],
    'above': ['above ✓', ''], 'below': ['below ✗', ''],
    // gauge
    'Bearish': ['⬇ Down', 'Bearish means leaning down.'], 'Mixed': ['No clear way', 'Signs disagree.'], 'Bullish': ['Up ⬆', 'Bullish means leaning up.'],
    // tables
    'Symbol': ['Stock', ''], 'In': ['Bought', 'Time you bought.'], 'Qty': ['Shares', ''], 'Entry': ['Buy price', ''],
    'Stop': ['Sell if wrong', 'Stop-loss: the price where you sell to keep a loss small.'],
    'Target': ['Sell for profit', 'Take-profit: the price where you sell to lock in the gain.'],
    'Out': ['Sold', 'Time you sold.'], 'Exit': ['Sell price', ''], 'P&L': ['Made / lost', 'Profit and loss in dollars.'],
    'R': ['× risk', 'R: profit or loss measured in units of what you risked. +2R = made twice what you risked.'],
    'Status': ['Now', ''], 'Date': ['Day', ''], 'Exit reason': ['Why sold', ''], 'Setup': ['Buy reason', ''],
    // account
    'Equity': ['Total worth', 'Cash plus the value of stocks you hold.'], 'Cash': ['Cash', ''], 'Total P&L': ['Made / lost overall', ''],
    'In positions': ['In stocks now', ''], 'Unrealized': ['Open gain/loss', 'Gain or loss on trades you have not sold yet.'],
    'Open risk': ['Could lose at stops', 'What you would lose if every open trade hit its sell-if-wrong price.'],
    // summary chips (today's board + journal)
    'Trades': ['Trades', ''], 'Win rate': ['Wins', 'Share of trades that made money.'], 'Net P&L': ['Made / lost', ''], 'Closed trades': ['Finished trades', ''],
    // plan selects
    'Opening range (15 min)': ['Breaks above the first-15-min high', ''], 'Close above a level': ['Closes above a price I pick', ''], 'Enter at current price': ['Buy now', ''],
    'Opening‑range midpoint': ['Middle of first 15 min', ''], 'Opening‑range low': ['Low of first 15 min', ''], 'ATR multiple': ['A few usual swings below', ''],
    'Percent below': ['A % below my buy', ''], 'My price': ['A price I pick', ''],
    'Setup': ['Buy when it…', ''], 'Stop rule': ['Sell-if-wrong spot', ''], 'Stop value': ['Number for it', ''], 'Target (R)': ['Profit goal (× risk)', 'R: 2 means aim to make twice what you risk.'], 'Entry price': ['Buy price', ''],
    // strip
    'S&P 500': ['Top 500 US companies', 'The main US stock market score.'], 'Nasdaq 100': ['Big tech stocks', ''], 'Dow': ['Dow (30 giants)', ''], 'Russell 2000': ['Smaller companies', ''],
    'VIX': ['Fear gauge', 'VIX: how jumpy the market is. Higher = more fear.'], '10Y yield': ['10-yr interest rate', 'The rate the US pays to borrow for 10 years. Rising rates can weigh on stocks.'],
    'Crude oil': ['Oil', ''],
    // pulse page
    'Sectors today': ['Industries today', 'How each part of the market is doing: tech, banks, energy and more.'],
    'What the news is about': ['Hot news topics', ''], 'Most-mentioned tickers': ['Stocks in the news most', ''],
    'Keyword alerts': ['Word alerts', 'A ping when a new headline has a word you pick.'], 'Your watchlist news': ['News on my stocks', ''],
    'Fed & regulators': ['Government money news', 'The Federal Reserve sets interest rates; the SEC polices the stock market.'],
    'Sources': ['Where the news comes from', ''], 'Up': ['Up most', ''], 'Down': ['Down most', ''],
  };
  const CTX = { 'Open': ['Still open', 'Trades you bought and have not sold yet.'], 'Realized': ['Locked in', 'Profit or loss from trades you already sold.'], 'Open gain/loss': ['Open gain/loss', ''] };
  // whole headers (text before a " · " or an <i>)
  const HEADS = {
    'Chart lean': 'Which way is it leaning', "Today's trades": "Today's buys & sells", 'Trade plan': 'Plan a practice trade', 'News': 'News',
    '1 · Entry timer': '1 · When to buy', '2 · Exit planner': '2 · When to sell', '3 · Time Machine': '3 · Practice runs',
    '4 · Size it': '4 · How many shares', '5 · Risk check': '5 · Safety check', '6 · Paper ticket': '6 · Fake order',
    'Live headlines': 'Latest headlines', 'Rules & account': 'My rules & practice money',
  };

  const swapped = new Map(); // text node → original text
  function swapNode(n) {
    const raw = n.nodeValue, t = raw.trim(); if (!t) return;
    const w = (n.parentElement?.closest('.sumrow') && CTX[t]) || WORDS[t]; let to = w?.[0], tip = w?.[1];
    if (!to) { const k = Object.keys(HEADS).find(h => t === h || t.startsWith(h + ' ·') || t === h + ' ·' || t.startsWith(h + ' ')); if (k && (t === k || /^[ ·&a-z]*$/i.test(t.slice(k.length)) && t.slice(k.length).trim().startsWith('·'))) to = raw.replace(k, HEADS[k]); else if (k && t === k) to = HEADS[k]; }
    if (!to || to === raw.trim()) return;
    swapped.set(n, raw); n.nodeValue = raw.replace(t, to.trim() === to ? to : to);
    if (tip && n.parentElement && !n.parentElement.title) { n.parentElement.title = tip; n.parentElement.dataset.simpleTip = '1'; }
  }
  const ZONES = '.lbl, th, .step h3, .paneL, #tfs button, #inds button, .toolbar button, .tabs button, #kv span, #kv .dim, #acct span, .sumrow span, .gauge-scale span, .frm label, .frm option, #btnTM, #btnPlace, #btnFlatten, .card .ph button, .strip .lbl, .kv span';
  function applyWords(root = document) {
    if (!on()) return;
    root.querySelectorAll?.(ZONES).forEach(el => { if (el.closest('.say')) return; for (const n of el.childNodes) if (n.nodeType === 3 && !swapped.has(n)) swapNode(n); });
  }
  function restoreWords() {
    for (const [n, raw] of swapped) if (n.isConnected) { n.nodeValue = raw; const p = n.parentElement; if (p?.dataset.simpleTip) { p.removeAttribute('title'); delete p.dataset.simpleTip; } }
    swapped.clear();
  }

  // ---------- "what this box is" + "right now" lines ----------
  const BOX = PAGE === 'ws' ? [
    ['#wl', 'Your stocks. Green = up today, red = down today. Click one to look at it.'],
    ['#scanOut', 'Finds stocks setting up a move. "Early breakouts" = stocks that climbed above their first-15-minute high today. "Longer setups" = patterns on the daily chart.'],
    ['#movers', 'The stocks moving the most today. Big moves can be news-driven and risky.'],
    ['#kv', null, 'sym'],
    ['#chartWrap', null, 'chart'],
    ['#leanCard', null, 'lean'],
    ['#ideas', 'Helpers that study your stocks and suggest trades: a price to buy above, a price to sell if wrong, and a profit goal, with the reasons. The number is a score out of 100. The helpers remember how past ideas turned out and raise or lower the score to match (🧠). They are ideas, not promises.'],
    ['#board', null, 'board'],
    ['#tabs', 'Your trade history, a 15-minute up/down tracker, the full practice-run results, and an activity log.'],
    ['#acct', null, 'acct'],
    ['#ticket', null, 'plan'],
    ['#alForm', 'Pick a price or a time, and the app pings you once when it happens.'],
    ['#news', null, 'news'],
  ] : [
    ['#heat', 'Each tile is one industry. Green = up today, red = down. Shows which parts of the market are strong or weak.'],
    ['#topics', 'What most headlines are about right now. Click a topic to see only those stories.'],
    ['#trend', 'The stocks named in the most headlines. Click one to open it in the workstation.'],
    ['#movers', 'The stocks moving the most today.'],
    ['#feed', 'Every new headline from 11 news sites, newest first. Headlines can be wrong or hype: check before acting.'],
    ['#kws', 'Type a word (like a company or "rate cut"). When a new headline has it, the app pings you.'],
    ['#wnews', 'Headlines about the stocks on your list.'],
    ['#official', 'Official news from the Federal Reserve (sets interest rates) and the SEC (polices the market). Rate news can move the whole market.'],
  ];
  const says = [];
  function mount() {
    for (const [sel, text, live] of BOX) {
      const anchor = $(sel); const card = anchor && (anchor.classList.contains('card') ? anchor : anchor.closest('.card'));
      if (!card || card.querySelector(':scope > .say')) continue;
      const d = document.createElement('div'); d.className = 'say';
      d.innerHTML = `<div class="say-now"></div>${text ? `<div class="say-what">${text}</div>` : ''}`;
      const ph = card.querySelector(':scope > .ph, :scope > .symh'); ph ? ph.after(d) : card.prepend(d);
      says.push({ d, live });
    }
    if (PAGE === 'ws') document.querySelectorAll('.step').forEach((st, i) => {
      if (st.querySelector('.say')) return; const d = document.createElement('div'); d.className = 'say say-step';
      st.querySelector('h3').after(d); says.push({ d, live: 'step' + (i + 1) });
    });
  }

  // plain lean helpers
  const leanPlain = s => s >= 40 ? ['Most signs point UP', 'up'] : s >= 15 ? 'Leaning UP a little'.split('|').concat('up') : s > -15 ? ['No clear direction', 'am'] : s > -40 ? ['Leaning DOWN a little', 'dn'] : ['Most signs point DOWN', 'dn'];
  const SIG = {
    'Price vs EMA 9': ['price is above its very recent average', 'price is below its very recent average'],
    'EMA 9 vs SMA 20': ['the short-term average is on top', 'the short-term average has slipped under'],
    'SMA 20 slope': ['the 20 average is pointing up', 'the 20 average is pointing down'],
    'Price vs SMA 50': ['price is above the 50 average', 'price is below the 50 average'],
    'SMA 50 vs 200': ['the bigger trend lines point up', 'the bigger trend lines point down'],
    'RSI 14': ['buying speed is strong', 'selling speed is strong'],
    'MACD': ['the push meter says up', 'the push meter says down'],
    'MACD momentum': ['the push is getting stronger', 'the push is fading'],
    'VWAP': ['price is above what people paid on average today', 'price is below what people paid on average today'],
    'Highs & lows': ['it keeps making higher highs and higher lows', 'it keeps making lower highs and lower lows'],
    'Volume': ['more shares trade on the up moves', 'more shares trade on the down moves'],
    'Bollinger': ['price is in the top of its normal range', 'price is in the bottom of its normal range'],
  };
  const tfWord = { '1D': 'each bar = 1 minute today', '5D': 'each bar = 5 minutes, last 5 days', '1M': 'each bar = 30 minutes, last month', '3M': 'each bar = 1 hour, last 3 months', '1Y': 'each bar = 1 day, last year', '5Y': 'each bar = 1 week, last 5 years' };

  function liveLine(k) {
    if (PAGE !== 'ws' || typeof S === 'undefined') return '';
    const sym = S.sym, q = (S.q || {})[sym] || {}, ch = q.price != null && q.prev ? (q.price - q.prev) / q.prev * 100 : null;
    switch (k) {
      case 'sym': {
        if (q.price == null) return `Loading ${e(sym)}…`;
        let s = `<b>${e(sym)}</b> is <b>${m(q.price)}</b>, <b class="${ch >= 0 ? 'up' : 'dn'}">${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(2)}%</b> since yesterday.`;
        const d = S.daily || [], c = d.map(b => b.c);
        if (c.length > 200) { const a = c.slice(-200).reduce((x, y) => x + y, 0) / 200; s += q.price >= a ? ' Long-term trend: <span class="up">up</span> (above its 10-month average).' : ' Long-term trend: <span class="dn">down</span> (below its 10-month average).'; }
        if (d.length) { const hi = Math.max(...d.map(b => b.h)), lo = Math.min(...d.map(b => b.l)); const off = (q.price - hi) / hi * 100; if (off > -3) s += ' It is near its <b>highest price of the year</b>.'; else if ((q.price - lo) / lo * 100 < 3) s += ' It is near its <b>lowest price of the year</b>.'; }
        return s;
      }
      case 'chart': return `Each candle shows one slice of time (${tfWord[S.tf] || ''}). <span class="up">Green</span> = ended higher than it started, <span class="dn">red</span> = ended lower. The colored lines are averages: price above them usually means an uptrend. Bottom panels: speed meter and push meter.`;
      case 'lean': {
        if (typeof leanOf !== 'function') return '';
        const L = leanOf(S.tfBars, !['1Y', '5Y'].includes(S.tf)); if (!L) return 'Not enough of the chart yet to tell.';
        const [w, c] = leanPlain(L.score); const sig = [...L.sig].filter(x => Math.abs(x.v) > .15).sort((a, b) => Math.abs(b.v * b.w) - Math.abs(a.v * a.w)).slice(0, 3);
        const why = sig.map(x => SIG[x.name]?.[x.v > 0 ? 0 : 1]).filter(Boolean);
        const sure = L.agree / L.n >= .7 ? 'Most signs agree.' : L.agree / L.n >= .5 ? 'Some signs disagree.' : 'The signs are split, so it is a weak read.';
        let s = `<span class="say-big ${c}">${w}</span> on this chart. ${sure}${why.length ? ' Mainly because ' + why.join(', ') + '.' : ''}`;
        if (L.rsi > 70) s += ' ⚠ It ran up fast; moves like this often pause.'; else if (L.rsi < 30) s += ' ⚠ It dropped fast; moves like this often bounce.';
        return s + ' <span class="dim">This describes now, not the future.</span>';
      }
      case 'board': {
        const d = typeof ny === 'function' ? ny().date : null, T = (S.trades || []).filter(t => t.date === d);
        if (!T.length) return 'No practice trades today yet. Buys and sells you make show up here.';
        const op = T.filter(t => t.status === 'open'), cl = T.filter(t => t.status === 'closed'), pl = cl.reduce((a, t) => a + (t.pnl || 0), 0);
        return `Today: <b>${T.length}</b> trade${T.length > 1 ? 's' : ''}, <b>${op.length}</b> still open. Finished trades <b class="${pl >= 0 ? 'up' : 'dn'}">${pl >= 0 ? 'made' : 'lost'} ${m(Math.abs(pl))}</b>.`;
      }
      case 'acct': {
        const open = (S.trades || []).filter(t => t.status === 'open'), mv = open.reduce((a, t) => a + t.qty * ((S.q[t.sym] || {}).price ?? t.entry), 0);
        const eq = S.cash + mv, start = S.cfg?.budget ?? 5000, r = eq - start;
        return `You have <b>${m(eq)}</b> in practice money (${m(S.cash)} cash${open.length ? `, ${m(mv)} in ${open.length} stock${open.length > 1 ? 's' : ''}` : ''}). Overall you are <b class="${r >= 0 ? 'up' : 'dn'}">${r >= 0 ? 'up' : 'down'} ${m(Math.abs(r))}</b>. None of this is real money.`;
      }
      case 'plan': return `Six steps to plan one practice trade on <b>${e(sym)}</b>: when to buy, when to sell, test it on past days, how many shares, a safety check, then a fake order. Only buys (no betting on drops).`;
      case 'news': return `Latest headlines about <b>${e(sym)}</b>. Headlines can be wrong, old or hype. Use them as hints, not facts.`;
      case 'step1': {
        const o = S.orb, set = $('#eSetup')?.value;
        if (set === 'now') return `You chose to buy at the current price (${m(q.price)}). No signal check.`;
        if (!o) return 'Waiting for today’s data…';
        const lvl = set === 'level' ? 'the price you picked' : 'its first-15-minute high';
        if (o.status === 'triggered') return `<span class="say-big up">Buy signal: YES</span> ${e(sym)} closed above ${lvl} (${m(o.level)}) at ${m(o.trig.price)}. A signal, not an order.`;
        if (o.status === 'waiting') return `<span class="say-big am">Not yet</span> Waiting for a 5-minute candle to <b>close</b> above ${lvl} (${m(o.level)}). Now ${m(o.last?.c)}.`;
        if (o.status === 'expired') return `<span class="say-big dim">No buy signal</span> It never closed above ${lvl} (${m(o.level)}) in time. Skip it today.`;
        if (o.status === 'forming') return 'The first 15 minutes are still happening. The buy line is set when they finish.';
        return e(o.msg || 'Pick a price to watch.');
      }
      case 'step2': {
        const p = S.plan; if (!p) return '—'; if (p.error) return `<span class="am">${e(p.error)}</span>`;
        return `Buy at <b>${m(p.entry)}</b>. If it drops to <b class="dn">${m(p.stop)}</b>, sell to keep the loss small (−${m(p.risk)} a share). If it climbs to <b class="up">${m(p.target)}</b>, sell for the profit (+${m(p.target - p.entry)} a share, ${p.R}× what you risk). Sell by ${e(S.cfg.flat_by)} either way.`;
      }
      case 'step3': {
        const t = S.tm; if (!t) return 'Press the button to test this plan on 60 days of past prices, 10,000 times.';
        const f = x => (x / t.N * 100).toFixed(0) + '%', need = Math.round(100 / (1 + t.p.R)), hits = t.tgt + t.stp, share = hits ? Math.round(t.tgt / hits * 100) : 0;
        return `In practice runs on past days, price hit your <span class="up">profit price first ${f(t.tgt)}</span> of the time and your <span class="dn">sell-if-wrong price first ${f(t.stp)}</span> (${f(t.nei)} hit neither). To break even this plan needs to win ${need}% of those; it won ${share}%. ${share >= need + 5 ? '<b class="up">Past days favor it.</b>' : share <= need - 5 ? '<b class="dn">Past days did not favor it.</b>' : '<b class="am">About a coin flip.</b>'} Past days don’t promise the future.`;
      }
      case 'step4': {
        const z = S.size; if (!z) return '—'; if (!z.lim) return `<span class="dn">${e(z.refuse)}</span>`;
        const why = { 'max loss': 'your max loss per trade', 'position cap': 'the most you put in one stock', 'max order': 'your biggest order size', 'cash': 'the cash you have' }[z.dec] || z.dec;
        return `You can buy <b>${z.qty} share${z.qty === 1 ? '' : 's'}</b> (about ${m(z.cost)}). Worst case at the sell-if-wrong price: lose about <b class="dn">${m(z.maxLoss)}</b>. The number is limited by ${why}.${z.refuse ? ` <span class="dn">But: ${e(z.refuse)}</span>` : ''}`;
      }
      case 'step5': {
        const r = S.risk; if (!r) return S.size?.refuse ? 'Skipped: step 4 already stopped this trade (see the red note above).' : 'Finish steps 1–4 first.';
        if (r.pass) return '<span class="say-big up">✅ Safe to place</span> All your rules are OK.';
        const P = { format: 'order setup', size: 'order size', position: 'too much in one stock', cash: 'not enough cash left', stop: 'needs a sell-if-wrong price', loss: 'could lose more than your limit', 'reward:risk': 'profit too small for the risk', 'daily loss': 'daily loss limit', trades: 'too many trades today', window: 'outside your trading hours', duplicate: 'already traded this stock today' };
        return `<span class="say-big dn">⛔ Blocked</span> ${r.ch.filter(x => !x.ok).map(x => P[x.name] || x.name).join(', ')}.`;
      }
      case 'step6': return $('#btnPlace')?.disabled ? 'No fake order yet. Finish the steps above first.' : 'Ready. Clicking shows one last check, and nothing happens until you say yes. Practice money only.';
    }
    return '';
  }
  function refresh() {
    if (!on()) return;
    for (const { d, live } of says) if (live) { const h = liveLine(live); const n = d.querySelector('.say-now') || d; if (n.dataset.h !== h) { n.innerHTML = h; n.dataset.h = h; } }
  }

  // ---------- word list ----------
  function glossary() {
    let g = $('#glossary'); if (g) { g.classList.toggle('on'); return; }
    g = document.createElement('div'); g.id = 'glossary'; g.className = 'on';
    const list = [['Bullish / bearish', 'Leaning up / leaning down.'], ['Long', 'You buy hoping the price goes up. This app only does longs.'],
      ['Stop (stop-loss)', 'A price below where you bought. If the stock falls to it, you sell to keep the loss small.'], ['Target (take-profit)', 'A price above where you bought where you sell to lock in the gain.'],
      ['R', 'What you risk on a trade. +2R = made twice what you risked; −1R = lost what you planned to risk.'], ['Reward : risk', 'How much you could make compared to how much you could lose.'],
      ['Opening range', 'The low and high of the first 15 minutes of the day (9:30–9:45 ET).'], ['Breakout', 'Price climbs above a level it had trouble getting past.'],
      ['Candle', 'One bar on the chart: where price started, its high and low, and where it ended for that slice of time.'],
      ['Moving average (SMA / EMA)', 'The average price over the last N bars, drawn as a line. Price above it usually means an uptrend.'],
      ['VWAP', 'The average price everyone paid today. Above it, buyers are winning the day.'], ['RSI', 'Speed meter, 0–100. Over 70 ran up a lot; under 30 dropped a lot.'],
      ['MACD', 'Push meter from two averages. Above its signal line = push is up.'], ['Bollinger bands', 'The normal up-and-down range around the average.'],
      ['ATR', 'How much the price usually moves in a day (or a bar).'], ['Volume', 'How many shares were traded.'], ['Gap', 'Today opened well above or below yesterday’s close.'],
      ['Overbought / oversold', 'Moved up / down a lot, fast. Often pauses or bounces.'], ['Paper trade', 'A practice trade with fake money.'], ['Flatten', 'Sell everything you hold.'],
      ['P&L', 'Profit and loss.'], ['Delayed', 'Free prices can be 15+ minutes behind. Check your broker before real trades.'],
      ['ETF', 'One fund that holds many stocks, like a basket.'], ['Sector', 'A group of companies in the same business (tech, banks, energy…).'],
      ['VIX', 'Fear gauge. Higher = the market expects big swings.'], ['10-year yield', 'The interest rate on 10-year US government loans. Rising rates can weigh on stocks.'],
      ['Fed', 'The Federal Reserve. It sets interest rates.'], ['SEC', 'The government agency that polices the stock market.']];
    g.innerHTML = `<div class="ph"><span class="lbl" style="color:#fff">Trading words, in plain English</span><button id="gClose">✕</button></div>` +
      list.map(([a, b]) => `<div class="gl"><b>${a}</b><span>${b}</span></div>`).join('');
    document.body.appendChild(g); g.querySelector('#gClose').onclick = () => g.classList.remove('on');
  }

  // ---------- toggle ----------
  function set(v) {
    document.body.classList.toggle('simple', v); localStorage.setItem(KEY, v ? '1' : '0');
    const b = $('#btnSimple'); if (b) { b.classList.toggle('on', v); b.textContent = v ? 'Simple: on' : 'Simple view'; }
    if (v) { mount(); applyWords(); refresh(); } else restoreWords();
  }
  function init() {
    const top = $('.top'); if (!top) return;
    const b = document.createElement('button'); b.id = 'btnSimple'; b.title = 'Plain words and a one-line summary on every box';
    const w = document.createElement('button'); w.id = 'btnWords'; w.textContent = 'Words'; w.title = 'What the trading words mean';
    const before = top.querySelector(':scope > #refresh, :scope > #btnSettings'); top.insertBefore(b, before); top.insertBefore(w, before);   // null = at the end
    b.onclick = () => set(!on()); w.onclick = glossary;
    let pend = false;
    new MutationObserver(() => { if (!on() || pend) return; pend = true; requestAnimationFrame(() => { pend = false; applyWords(); }); }).observe(document.body, { childList: true, subtree: true });
    setInterval(refresh, 1500);
    document.addEventListener('change', () => setTimeout(refresh, 50)); document.addEventListener('click', () => setTimeout(refresh, 200));
    set(localStorage.getItem(KEY) === '1');
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', init) : init();
})();
