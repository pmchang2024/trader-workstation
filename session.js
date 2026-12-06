// The US stock market's day by the New York clock: which session it is right now.
// Labels only. Nothing here places, blocks or allows a trade: Autopilot and the trade rules keep their own checks,
// and "is the market open" still means the regular 9:30 to 4:00 session everywhere else in the app.
//
// Dated facts, checked 2026-12-06 (re-check before relying on them):
// - Nasdaq and NYSE Arca add an overnight session, 9:00 p.m. to 4:00 a.m. ET, scheduled to start Sunday, Dec 6, 2026.
//   The trading week then runs Sunday 9 p.m. to Friday 8 p.m., with a pause from 8 to 9 p.m. each night.
//   Every source found was written before launch, so this follows the published schedule, not a confirmed live market.
// - On half days the regular session ends at 1:00 p.m. and after-hours trading at 5:00 p.m.
// - The holiday lists below are fixed lists for 2026 and 2027, the same ones the Workstation uses. They are not an exchange calendar.
(root => {
  const TZ = 'America/New_York';
  const HOL = new Set(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
    '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
  const EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);
  const OVERNIGHT_FROM = { date: '2026-12-06', min: 21 * 60 };   // the first overnight session
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const noon = date => Date.parse(date + 'T12:00:00Z');
  const wdOf = date => WD[new Date(noon(date)).getUTCDay()];
  const dayAfter = date => new Date(noon(date) + 864e5).toISOString().slice(0, 10);
  const trades = date => { const w = wdOf(date); return w !== 'Sat' && w !== 'Sun' && !HOL.has(date); };
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

  const TEXT = {
    regular: ['MARKET OPEN', 'The regular session, 9:30 in the morning to 4:00 in the afternoon New York time. This is when most trading happens and when Autopilot is allowed to buy.'],
    pre: ['PRE-MARKET', 'Pre-market, 4:00 to 9:30 in the morning New York time. Stocks can trade, but few people are trading and prices can jump. The regular session opens at 9:30.'],
    post: ['AFTER HOURS', 'After hours, 4:00 to 8:00 in the evening New York time. Stocks can still trade, but thinly. Autopilot is done for the day.'],
    overnight: ['OVERNIGHT SESSION', 'The overnight session, 9:00 at night to 4:00 in the morning New York time. It is new: Nasdaq and NYSE Arca were scheduled to start it on Sunday, Dec 6, 2026. You need a broker that offers it, market orders are not accepted, and the free prices in this app do not update overnight. Autopilot does not trade in it.'],
    pause: ['NIGHTLY PAUSE', 'The one-hour pause, 8:00 to 9:00 in the evening New York time, between after hours and the overnight session. Nothing trades.'],
    closed: ['CLOSED', 'The stock market is closed. The trading week runs from Sunday 9:00 at night to Friday 8:00 in the evening New York time, and stops for market holidays.'],
  };

  // date: 'YYYY-MM-DD' in New York; min: minutes after midnight in New York.
  function at(date, min) {
    const day = trades(date), close = EARLY.has(date) ? 780 : 960, postEnd = EARLY.has(date) ? 1020 : 1200;
    const started = date > OVERNIGHT_FROM.date || (date === OVERNIGHT_FROM.date && min >= OVERNIGHT_FROM.min);
    const tonight = started && trades(dayAfter(date));   // a night session belongs to the trading day it runs into
    const key = day && min >= 570 && min < close ? 'regular'
      : day && min >= 240 && min < 570 ? 'pre'
      : day && min >= close && min < postEnd ? 'post'
      : started && day && min < 240 ? 'overnight'
      : tonight && min >= 1260 ? 'overnight'
      : tonight && day && min >= 1200 && min < 1260 ? 'pause'
      : 'closed';
    const why = key !== 'closed' ? '' : HOL.has(date) ? 'holiday' : !day ? 'weekend' : '';
    return { key, label: TEXT[key][0], tip: TEXT[key][1], why, date, min };
  }
  function now(d = new Date()) {
    const p = {}; for (const x of fmt.formatToParts(d)) p[x.type] = x.value;
    return at(`${p.year}-${p.month}-${p.day}`, (+p.hour % 24) * 60 + +p.minute);
  }
  const HOURS = 'New York time: overnight 9:00 p.m. to 4:00 a.m., pre-market 4:00 to 9:30 a.m., regular 9:30 a.m. to 4:00 p.m., after hours 4:00 to 8:00 p.m., pause 8:00 to 9:00 p.m.';
  const api = { at, now, HOURS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MarketClock = api;
})(typeof window !== 'undefined' ? window : globalThis);
