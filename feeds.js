// The public news feeds the app reads, in one place. Used by the live newsroom (live.js), the news pages (/api/feeds) and the research run (research.js).
// All are free RSS feeds. [id, name, url, beat, seconds between reads]. Beat is only a label for where the source usually reports from;
// each headline is matched to markets by its own words.
const FEEDS = [
  // markets and business
  ['bbg-mkt', 'Bloomberg Markets', 'https://feeds.bloomberg.com/markets/news.rss', 'markets', 60],
  ['bbg-econ', 'Bloomberg Economics', 'https://feeds.bloomberg.com/economics/news.rss', 'economy', 90],
  ['bbg-tech', 'Bloomberg Technology', 'https://feeds.bloomberg.com/technology/news.rss', 'tech', 90],
  ['wsj-mkt', 'WSJ Markets', 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain', 'markets', 60],
  ['wsj-biz', 'WSJ Business', 'https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness', 'business', 120],
  ['ft-mkt', 'FT Markets', 'https://www.ft.com/markets?format=rss', 'markets', 60],
  ['ft', 'Financial Times', 'https://www.ft.com/rss/home', 'business', 90],
  ['g-reuters', 'Reuters', 'https://news.google.com/rss/search?q=site:reuters.com+markets+when:1d&hl=en-US&gl=US&ceid=US:en', 'markets', 90, 'google'],
  ['g-markets', 'Google News', 'https://news.google.com/rss/search?q=stock+market+when:1d&hl=en-US&gl=US&ceid=US:en', 'markets', 90, 'google'],
  ['cnbc-top', 'CNBC', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114', 'markets', 60],
  ['cnbc-econ', 'CNBC Economy', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'economy', 60],
  ['cnbc-fin', 'CNBC Finance', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664', 'markets', 60],
  ['cnbc-tech', 'CNBC Tech', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910', 'tech', 90],
  ['cnbc-world', 'CNBC World', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362', 'world', 60],
  ['mw-top', 'MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories', 'markets', 60],
  ['mw-pulse', 'MarketWatch Pulse', 'https://feeds.content.dowjones.io/public/rss/mw_marketpulse', 'markets', 60],
  ['mw-bul', 'MarketWatch Bulletins', 'https://feeds.content.dowjones.io/public/rss/mw_bulletins', 'markets', 60],
  ['bbc', 'BBC Business', 'https://feeds.bbci.co.uk/news/business/rss.xml', 'business', 120],
  ['nyt-biz', 'NYT Business', 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml', 'business', 120],
  ['nyt-econ', 'NYT Economy', 'https://rss.nytimes.com/services/xml/rss/nyt/Economy.xml', 'economy', 180],
  ['investing', 'Investing.com', 'https://www.investing.com/rss/news.rss', 'markets', 60],
  ['inv-stocks', 'Investing.com Stocks', 'https://www.investing.com/rss/news_25.rss', 'markets', 90],
  ['inv-econ', 'Investing.com Economy', 'https://www.investing.com/rss/news_14.rss', 'economy', 120],
  ['nasdaq', 'Nasdaq', 'https://www.nasdaq.com/feed/rssoutbound?category=Markets', 'markets', 90],
  ['nasdaq-stocks', 'Nasdaq Stocks', 'https://www.nasdaq.com/feed/rssoutbound?category=Stocks', 'markets', 90],
  ['nasdaq-earn', 'Nasdaq Earnings', 'https://www.nasdaq.com/feed/rssoutbound?category=Earnings', 'markets', 180],
  ['sa', 'Seeking Alpha', 'https://seekingalpha.com/market_currents.xml', 'markets', 60],
  ['benzinga', 'Benzinga', 'https://www.benzinga.com/feed', 'markets', 120],
  ['fortune', 'Fortune', 'https://fortune.com/feed/', 'business', 180],
  ['cbs', 'CBS MoneyWatch', 'https://www.cbsnews.com/latest/rss/moneywatch', 'business', 180],
  // crypto
  ['coindesk', 'CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/', 'crypto', 60],
  ['cointelegraph', 'Cointelegraph', 'https://cointelegraph.com/rss', 'crypto', 60],
  ['theblock', 'The Block', 'https://www.theblock.co/rss.xml', 'crypto', 90],
  ['decrypt', 'Decrypt', 'https://decrypt.co/feed', 'crypto', 180],
  ['inv-crypto', 'Investing.com Crypto', 'https://www.investing.com/rss/news_301.rss', 'crypto', 120],
  // oil, metals, crops
  ['oilprice', 'OilPrice', 'https://oilprice.com/rss/main', 'commodities', 90],
  ['cnbc-energy', 'CNBC Energy', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19836768', 'commodities', 90],
  ['inv-cmd', 'Investing.com Commodities', 'https://www.investing.com/rss/news_11.rss', 'commodities', 120],
  ['eia', 'US Energy Dept (EIA)', 'https://www.eia.gov/rss/todayinenergy.xml', 'commodities', 900],
  // currencies
  ['fxstreet', 'FXStreet', 'https://www.fxstreet.com/rss/news', 'currencies', 60],
  ['investinglive', 'investingLive', 'https://investinglive.com/feed/news', 'currencies', 60],
  ['inv-fx', 'Investing.com Forex', 'https://www.investing.com/rss/news_1.rss', 'currencies', 120],
  // the rest of the world
  ['cnbc-asia', 'CNBC Asia', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19832390', 'world', 120],
  ['cnbc-eu', 'CNBC Europe', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19794221', 'world', 180],
  ['scmp', 'South China Morning Post', 'https://www.scmp.com/rss/92/feed', 'world', 120],
  ['et', 'Economic Times (India)', 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms', 'world', 120],
  ['dw', 'DW Business', 'https://rss.dw.com/rdf/rss-en-bus', 'world', 300],
  // the people who set the rules
  ['fed', 'Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', 'official', 300],
  ['sec', 'SEC', 'https://www.sec.gov/news/pressreleases.rss', 'official', 300],
  ['ecb', 'European Central Bank', 'https://www.ecb.europa.eu/rss/press.html', 'official', 600],
  ['boe', 'Bank of England', 'https://www.bankofengland.co.uk/rss/news', 'official', 600],
  ['bls', 'US Labor Dept (BLS)', 'https://www.bls.gov/feed/bls_latest.rss', 'official', 600],
  ['bea', 'US Commerce Dept (BEA)', 'https://apps.bea.gov/rss/rss.xml', 'official', 600],
  ['cftc', 'CFTC', 'https://www.cftc.gov/RSS/RSSGP/rssgp.xml', 'official', 600],
].map(([id, name, url, beat, every, kind]) => ({ id, name, url, beat, every: every * 1000, kind }));

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = t => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => { try { return e[0] === '#' ? String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10)) : ENT[e.toLowerCase()] ?? m; } catch (x) { return m; } });
const strip = t => decode(decode(t).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// A date with no time zone is read as UTC (Investing.com sends those); a date in the future is pulled back to now.
function when(s) { s = strip(s); if (!s) return null; if (!/(Z|GMT|UTC|UT|[+-]\d\d:?\d\d|\b[ECMP][SD]T)\s*$/i.test(s)) s += ' UTC'; const t = Date.parse(s); return isFinite(t) ? Math.min(t, Date.now()) : null; }
function parse(xml, kind) {
  return xml.split(/<item[\s>]/).slice(1, 61).map(ch => {
    const g = tag => { const m = ch.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return m ? m[1] : ''; };
    let title = strip(g('title')).slice(0, 220), by = '';
    if (kind === 'google') { by = strip(g('source')); if (by && title.endsWith(' - ' + by)) title = title.slice(0, -by.length - 3); }   // Google News adds " - Publisher" to every title
    return { title, link: strip(g('link')), t: when(g('pubDate') || g('dc:date')), desc: kind === 'google' ? '' : strip(g('description')).slice(0, 300), by };
  }).filter(i => i.title && /^https?:\/\//.test(i.link));
}
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh) TraderWorkstation/1.0', Accept: 'application/rss+xml,application/xml,text/xml' };
async function read(url, kind, ms = 10000) { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error('HTTP ' + r.status); return parse(await r.text(), kind); }
const key = title => title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 70);   // the same story from two feeds counts once

module.exports = { FEEDS, parse, read, key, strip };
