// The cloud side of the engine: where it gets its database, its broker, its prices and its ideas.
// Keys come from server secrets (env) and never leave this file; nothing here is sent to the phone.
const PAPER = 'https://paper-api.alpaca.markets';        // the practice account's address. There is deliberately no way to point this at a live account.
const DATA = 'https://data.alpaca.markets';
const IDEAS = 'https://raw.githubusercontent.com/pmchang2024/trader-workstation/main/ideas.json';   // written by the research schedule on GitHub

export function makeHost(env) {
  const base = String(env.SUPABASE_URL || '').replace(/\/$/, ''), svc = env.SUPABASE_SERVICE_ROLE_KEY || '';
  const key = (env.ALPACA_KEY || '').trim(), secret = (env.ALPACA_SECRET || '').trim(), ideasUrl = (env.IDEAS_URL || IDEAS).trim();

  async function rpc(fn, args = {}) {
    const r = await fetch(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const t = await r.text(); if (!r.ok) throw new Error(`database (${fn}): HTTP ${r.status} ${t.slice(0, 160)}`);
    return t ? JSON.parse(t) : null;
  }
  async function alpacaAt(root, method, p, body) {
    const r = await fetch(root + p, { method, signal: AbortSignal.timeout(9000),
      headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret, 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
    if (!r.ok) { const e = new Error(data?.message || `Alpaca HTTP ${r.status}`); e.status = r.status; throw e; }
    return data;
  }
  // Last trade for each symbol from Alpaca's free feed (IEX). A print older than 15 minutes is treated as no price, so a stale number never triggers a buy.
  async function prices(syms) {
    const j = await alpacaAt(DATA, 'GET', `/v2/stocks/snapshots?symbols=${syms.map(encodeURIComponent).join(',')}&feed=iex`), m = j?.snapshots || j || {}, out = {}, now = Date.now();
    for (const [k, d] of Object.entries(m)) { const t = d?.latestTrade, p = +t?.p; if (p > 0 && now - Date.parse(t.t) < 15 * 60000) out[k] = p; }
    return out;
  }
  // Daily prices of the market fund since a day, adjusted for splits and dividends, from the same free feed: that day's opening price and the latest close.
  async function market(sym, day) {
    const j = await alpacaAt(DATA, 'GET', `/v2/stocks/${encodeURIComponent(sym)}/bars?timeframe=1Day&start=${encodeURIComponent(day)}&adjustment=all&feed=iex&limit=1000&sort=asc`), b = j?.bars || [];
    return b.length ? { start: +b[0].o, last: +b.at(-1).c, from: b[0].t, to: b.at(-1).t } : null;
  }
  let cache = { at: 0, data: null };
  async function ideas() {
    if (Date.now() - cache.at < 4 * 60000) return cache.data;
    let data = null;
    try { const r = await fetch(ideasUrl, { signal: AbortSignal.timeout(8000) }); if (r.ok) { const j = await r.json(); if (Array.isArray(j.ideas) && typeof j.at === 'number') data = { at: j.at, ideas: j.ideas }; } } catch { /* no ideas this time */ }
    cache = { at: Date.now(), data }; return data;
  }
  // Who is asking: the login token is checked with Supabase Auth, then the user must be the one owner written in the database.
  async function owner(token) {
    if (!token) return null;
    const r = await fetch(`${base}/auth/v1/user`, { headers: { apikey: svc, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!r || !r.ok) return null;
    const u = await r.json().catch(() => null), own = await rpc('ap_owner');
    return u && u.id && own && u.id === own ? u : null;
  }
  return {
    keys: !!(key && secret), now: () => new Date(), sleep: ms => new Promise(ok => setTimeout(ok, ms)),
    alpaca: (method, p, body) => alpacaAt(PAPER, method, p, body), prices, market, ideas, owner, cronToken: () => rpc('ap_cron_token'),
    db: { state: () => rpc('ap_get_state'), claim: () => rpc('ap_claim'), patch: p => rpc('ap_patch', { p }), events: n => rpc('ap_recent_events', { n }),
      event: (kind, body, x = {}) => rpc('ap_event', { k: kind, b: String(body).slice(0, 500), s: x.sym || null, q: x.qty ?? null }),
      trades: d => rpc('ap_trades_for', { d }), saveTrade: r => rpc('ap_trade_save', { r }),
      openTrades: n => rpc('ap_trades_open', { n }), settleTrade: r => rpc('ap_trade_settle', { r }), doneTrades: () => rpc('ap_trades_done') },
  };
}
