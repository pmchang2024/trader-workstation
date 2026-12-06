// Sterling, the desk helper: a little Wall Street guy who follows the pointer, says in plain words what you are pointing at,
// and answers questions in a small chat box. Everything he says comes from the built-in notes below plus this app's own data.
// No outside AI service is used. He explains; he never tells you what to buy or sell.
(() => {
  if (window.__sterling || matchMedia('(pointer: coarse)').matches) return; window.__sterling = true;
  const LS = { get(k, d) { try { const v = localStorage.getItem('tws.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('tws.' + k, JSON.stringify(v)); } catch (e) {} } };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const PAGE = location.pathname === '/terminal' ? 'agents' : location.pathname === '/pulse' ? 'pulse' : location.pathname === '/quant' ? 'quant' : location.pathname === '/book' ? 'book' : location.pathname === '/trading' ? 'trading' : 'work';
  const api = (u, own) => fetch(u, own ? { headers: { 'X-TWS': '1' } } : undefined).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const money = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ---------- what he says when you point at something: [selector, words]. First match wins, most specific first. ----------
  const POINT = [
    // every page
    ['#clock', 'New York time. The stock market runs on it: open 9:30 in the morning, closed 4:00 in the afternoon.'],
    ['#mkt', 'Which part of the trading day it is. The regular session is 9:30 to 4:00 New York time. Around it come pre-market, after hours, and a new overnight session from 9:00 at night to 4:00 in the morning. Outside the regular session few people trade, and the free prices here mostly sit still.'],
    ['.foot', 'The fine print, and it matters: prices are free and can be late, and none of this is financial advice.'],
    // Agents (home)
    ['#kRun', 'Press this and the ten agents go to work: pick stocks, read the news, measure charts, look for setups, check their memory, and hand you ideas.'],
    ['#kAuto, #auBtn', 'The Autopilot switch. On, it buys ideas by itself, but only on the Alpaca practice account with pretend money. It asks before it starts.'],
    ['#auBox', 'Autopilot. It watches the ideas and buys on the practice account when a price climbs above its buy level, with the stop and goal attached. Pretend money only.'],
    ['#auMin', 'Autopilot only touches ideas with at least this score. Higher means pickier.'],
    ['#cmd', 'The command box. Type a ticker like AAPL and press Enter. Type HELP for the rest.'],
    ['#glist [data-hub], #steps [data-hub]', el => { const h = window.HUB_INFO && window.HUB_INFO(el.dataset.hub); return h ? `${h.label}: ${h.what}.${h.note ? ' Last time: ' + h.note + '.' : ''}` : 'One of the agents. Click it to see what it does.'; }],
    ['#dkNews', 'The newsroom. It reads more than 50 free news sources one after another, all day, and files each new headline under the markets it is about. Free prices are not all equally fresh: crypto and currencies are live, futures run about 10 minutes late.'],
    ['#desks', 'The market desks. Eight small agents, one per market: US stocks, sectors, interest rates, commodities, crypto, currencies, world markets and the biggest companies. Each one pulls fresh prices in turn and says what moved most.'],
    ['#gwrap', 'The agent graph. The blue hubs along the top are the market desks, each watching one market. Orange hubs are the research agents, in the order they work. The dots are real things: your stocks, headlines, remembered ideas. A moving dot on a line means something just happened.'],
    ['#steps, #pBar', 'The checklist of the last run. Each line is one agent, what it found, and how long it took.'],
    ['#log', 'The live log. Everything the agents and the price watcher do gets a line here, newest on top.'],
    ['#ideas .idea', el => `${el.dataset.sym}: an idea the agents kept. It is only a buy if the price climbs ABOVE the buy level. The stop is where you get out if you are wrong; the goal is where you take the win. Type its number to plan the trade.`],
    ['#ideas, #idNote', 'The ideas that passed your targets. The bar is the score, 0 to 100: how well the setup, the chart and the news line up.'],
    ['#acct', 'Your account and what you hold right now.'],
    ['#mem .gauge', 'How often past ideas made money when sold the same day. Near half is normal. The edge, if there is one, comes from wins being bigger than losses.'],
    ['#mem', 'The agents\' memory: how each kind of idea did in the past. They nudge new scores up or down from this record. The past does not promise the future.'],
    ['#bars [data-sym]', el => `${el.dataset.sym} today. A bar going up is a gain since yesterday\'s close, a bar going down is a loss. Click to look closer.`],
    ['#bars', 'Today\'s move for the market and your stocks, as bars. Up is a gain, down is a loss.'],
    ['#brLine', 'The morning brief: whether the news leans good or bad, how the overall market chart looks, and what people are talking about.'],
    ['#news, #nwT', 'The news wire, freshest first. Headlines that name the stock on screen turn orange.'],
    ['#sKv', 'The quick facts: yesterday\'s close, today\'s range, the 1-year range, and how busy trading is compared with normal.'],
    ['#sRead', 'The plain-English read: is the longer chart rising, falling or sideways, what the news says, and whether the agents have an idea on it.'],
    ['.stats', 'The scoreboard: how many agents are on, how many market prices they are watching, how many news sources are answering, stocks studied, headlines on file, ideas kept, ideas remembered, and your account value.'],
    ['#status', 'The status line: market open or closed, the mood of the news, whether Autopilot is on, and which broker is connected.'],
    ['#bPlan', 'Opens the Workstation with this stock, where a trade gets planned: entry, stop, goal, size, and a risk check.'],
    ['#bQ', 'Opens the Quant Lab: the math on a stock, like how wild it swings and where it could go.'],
    // Workstation
    ['#wl, #wlAdd', 'Your watchlist: the stocks you keep an eye on. Green is up today, pink is down. Click one to load it.'],
    ['[data-scan], #scanOut, #scanInfo', 'The scanner hunts for stocks setting up a move: ones breaking above their first 15 minutes of the day, new 20-day highs, pauses after a run, big drops.'],
    ['[data-mv], #movers', 'The movers: stocks up the most, down the most, or traded the most today. Big movers are exciting and also where people get hurt.'],
    ['.symh', 'The stock on screen: its name, the last price, and how far it has moved since yesterday\'s close.'],
    ['#kv', 'The stock\'s numbers for today: open, high, low, shares traded, and where the price sits against its averages.'],
    ['#tfs', 'How much time each candle covers. 5m means every candle is five minutes of trading.'],
    ['#inds', 'Lines you can draw on the chart. Averages smooth the price; VWAP is the average price paid today, weighted by shares.'],
    ['#rsi', 'The speed meter (RSI), 0 to 100. Over 70 means it ran up fast and may pause; under 30 means it dropped fast and may bounce.'],
    ['#macd', 'MACD compares a fast average with a slow one. Rising above zero means the push is upward; falling below means downward.'],
    ['#chartWrap', 'The price chart. Each candle is a slice of time: green closed higher than it opened, pink closed lower. The thin wicks are the highs and lows. Click the chart to set a level.'],
    ['#leanCard .gauge, #leanLabel', 'The chart lean: does the chart tilt up or down right now? It adds up trend, speed and volume. It is a reading of the past, not a forecast.'],
    ['#leanCard', 'Chart lean: a summary of what the chart is doing on several time frames, why, and the price levels worth watching.'],
    ['#idTargets', 'Your targets: which stocks the agents study, which setups they look for, and how picky they are. Tick the big-stock list in there and they study about 115 more stocks, so there are more ideas.'],
    ['#idRun', 'Runs the research agents now. They come back with ideas, or with nothing, which is normal on most days.'],
    ['#idBrief', 'The morning brief: today\'s headlines sorted by topic, and the stocks in the news checked against their charts.'],
    ['#idMemory', 'The agents\' memory table: how each kind of idea did in the past, in multiples of the amount risked. +1.00 means it made as much as was risked.'],
    ['#ideas details.idea', 'An idea from the agents. "Load into plan" fills in the trade plan on the right with its buy level, stop and goal.'],
    ['#autoBox', 'Autopilot. On, it buys the ideas above on your Alpaca practice account, inside your limits. Pretend money only. You can also switch it from the Agents page.'],
    ['#sumrow', 'Today at a glance: trades taken, money made or lost, and how much of your daily loss limit is used.'],
    ['#timeline', 'Today\'s trades laid out on the clock, from the opening bell to the close.'],
    ['#btnFlatten', 'Sells everything in the practice account at once. The panic button.'],
    ['#p-journal, #equity, [data-tab="journal"]', 'The journal: every practice trade and a line showing your account over time. Reading your own mistakes is the cheapest lesson there is.'],
    ['#p-recorder, #torus, [data-tab="recorder"]', 'The 15-minute recorder: it notes what each 15-minute window of the day did, so you can see which hours tend to trend.'],
    ['#p-tm, [data-tab="tm"], #btnTM, #tmMsg', 'The Time Machine: it finds past days that looked like today and shows what happened next. History rhymes; it does not repeat on command.'],
    ['#brokerCard', 'The broker box. Connect an Alpaca account here. Paper means pretend money; live means real money, and real orders always ask you to confirm.'],
    ['#rhCard, #btnRH', 'Robinhood hand-off: the app copies the order details and opens Robinhood, and you place the order yourself. Nothing is sent for you.'],
    ['#acctRules, #btnSettings', 'Your rules: account size, the most you will lose on one trade and in one day, how many trades a day, and the hours you allow. The plan is checked against them.'],
    ['#e1s, #entryMsg, #eSetup, #eLevel', 'Step 1, the entry: the price that has to trade before you buy. No trigger, no trade.'],
    ['#xStop, #xStopV, #xR, #xEntry, #exitMsg', 'Step 2, the exits: the stop is where you admit you were wrong; the goal is where you take the win. Decide both before you buy.'],
    ['#sizeMsg', 'Step 4, the size: how many shares, so that if the stop is hit you lose only the amount you allowed. Shares = money you will risk ÷ (entry − stop).'],
    ['#riskVerdict, #riskOut', 'Step 5, the risk check: the plan tested against your rules. A red line here means the trade breaks a rule you set while calm.'],
    ['#ticket, #btnPlace', 'Step 6, the ticket: the order written out. Placing it here uses the practice account, so it is pretend money.'],
    ['#btnBroker', 'Sends this plan to Alpaca as a real order with the stop and goal attached. On a live account you must type the ticker to confirm.'],
    ['#alForm, #alerts', 'Alerts: tell the app a price, and it rings when the stock gets there.'],
    ['#strip .card', 'The big picture: the main market measures. If these are all falling, most stocks are swimming against the tide.'],
    // Market Pulse
    ['#heat', 'The sectors today. Each box is a slice of the market, like tech or banks. Green boxes are up, pink are down.'],
    ['#topics', 'What the news is about right now, counted by topic.'],
    ['#trend', 'The tickers named most often in the headlines. Lots of mentions means attention, not direction.'],
    ['#feed .item', 'A headline. The small tags show the source, the stocks it names, and whether the wording sounds good or bad.'],
    ['#feed', 'Live headlines from public news feeds, freshest on top.'],
    ['#kwForm, #kws', 'Keyword alerts: add a word, and headlines with it get flagged.'],
    ['#wnews', 'News for the stocks on your watchlist.'],
    ['#official', 'Straight from the Federal Reserve and the SEC, the people who set the rules and the interest rates.'],
    ['#sources', 'Where the headlines come from, and whether each feed answered.'],
    ['#breadth', 'Breadth: how many sectors are up versus down. A rally with few stocks rising is a weak one.'],
    // Quant Lab
    ['#rKv div', el => { const n = el.querySelector('span')?.textContent || '', e = el.querySelector('em')?.textContent || ''; return `${n}: ${e}.`; }],
    ['#mcPlot', 'Thousands of possible futures. The app replays the stock\'s real past daily moves in random order, many times. The hill shows where prices tended to land. It spreads out because the future gets foggier.'],
    ['#volPlot', 'How jumpy the stock has been. Peaks are stormy stretches, valleys are calm ones. Wilder stock, smaller position.'],
    ['#stPlot', 'A simple rule tested on the past: own the stock when its fast average is above its slow one. Height is the score. A wide flat hill is believable; one lonely spike is luck.'],
    ['#pfPlot, #pfTable', 'Every dot is one way to split money across your stocks. Left to right is risk, front to back is return. Past results only.'],
    ['#coPlot', 'Do your stocks move together? +1 means always, 0 means unrelated. Stocks that move together do not protect each other in a drop.'],
    ['#ctl', 'Pick the stock, how much history to use, and the basket for the mix charts, then run the numbers.'],
    // generic fall-backs
    ['.strip .card', 'A market measure and how much it has moved today.'],
    ['[data-sym]', el => `${el.dataset.sym}. Click to look at it.`],
  ];
  function explain(el) {
    const t = el.closest('[data-tip]'); if (t && t.dataset.tip) return t.dataset.tip;
    for (const [sel, say] of POINT) { const m = el.closest(sel); if (m) return typeof say === 'function' ? say(m) : say; }
    const tt = el.closest('[title]'); if (tt && tt.title.length > 12) return tt.title;
    const card = el.closest('.card, .pn, .step');                                  // nothing more exact: say what the whole box is for
    if (card) { const w = card.querySelector(':scope > .say .say-what'), l = card.querySelector(':scope > .ph .lbl, :scope > .ph > b, :scope > h3'), name = l ? l.textContent.replace(/\s+/g, ' ').trim() : '';
      if (w && w.textContent.trim()) return (name ? name + ': ' : '') + w.textContent.trim();
      if (l && l.title) return name + ': ' + l.title;
      const sub = card.querySelector(':scope > .ph > span:not(.rt)'); if (name && sub && sub.textContent.trim()) return name + ' ' + sub.textContent.trim() + '.'; }
    return null;
  }

  // ---------- what he knows: plain answers, matched by the words in the question ----------
  const KB = [
    [['stop', 'stop loss', 'stop-loss'], 'A stop is the price where you get out because you were wrong. You pick it before you buy. If the stock falls to it, you sell and take the small loss, so it never becomes a big one.'],
    [['goal', 'target', 'take profit'], 'The goal is the price where you take the win. In this app it is usually set at twice the distance to the stop, so one win pays for two losses.'],
    [['buy level', 'trigger', 'buy above', 'entry'], 'The buy level is a price the stock has to climb ABOVE before it counts as a buy. It proves buyers are showing up. Below it, the idea is only an idea.'],
    [['score'], 'The score, 0 to 100, says how well an idea lines up: the setup, the trend, volume, the news, and how ideas like it did before. It is a ranking, not a promise. The memory panel shows how ideas at each score level actually did.'],
    [['setup', 'setups'], 'A setup is a chart pattern the agents look for. Four here: a new 20-day high, a dip in an uptrend, a strong trend leader, and an oversold bounce.'],
    [['20-day high', 'new high', 'breakout'], 'A breakout is a price pushing above a level it could not pass before, like its highest price in 20 days. Some keep running; plenty fall right back. That is why the stop sits underneath.'],
    [['dip', 'pullback'], 'A pullback is a small drop inside a bigger rise. The idea is to buy the dip while the larger trend is still up.'],
    [['oversold', 'bounce'], 'Oversold means a stock dropped fast and far. Sometimes it snaps back for a day or two. Sometimes it just keeps dropping.'],
    [['risk', 'r multiple', 'times the risk', 'x the risk'], 'Risk is what you lose if the stop is hit: (buy price − stop) × shares. Results here are counted in multiples of it. +2 means you made twice what you risked; −1 means the stop was hit.'],
    [['size', 'how many shares', 'position'], 'Position size: decide the dollars you will risk, then divide by the gap between your buy price and your stop. Risk $50 with a $1 gap and you buy 50 shares.'],
    [['paper', 'practice', 'pretend'], 'Paper trading is practice with pretend money on real prices. The Alpaca paper account starts with $100,000 of it. Nothing you do there costs a cent.'],
    [['real money', 'live'], 'Real orders only go through Alpaca after you confirm, and a live order makes you type the ticker. Autopilot cannot trade real money at all.'],
    [['menu', 'switch page', 'other page', 'change page', 'navigate', 'tron', 'the look', 'classic look', 'theme'], 'The MENU button sits at the top left of every page. Click it and the six pages drop down: Agents, Live Trading, Plan a Trade, Trade Book, Market Pulse and Quant Lab, each with a line on what it is for. With it open you can press 1 to 6. A green dot on the button means Autopilot is on. The bottom of the menu switches the look between Tron and Classic; that changes colours only.'],
    [['live trading', 'live view', 'trading floor', 'watch the agents', 'watch them trade', 'buy level', 'buy zone', 'the dot', 'chase'], 'Live Trading shows the agents working as it happens. Each idea is a lane, and the dot is its price. The tall green mark is the buy level: Autopilot buys only when the price climbs past it. If the price jumps too far past, it lets that one go instead of chasing. Open it from the LIVE TRADING button, or type LIVE on the Agents page.'],
    [['trade book', 'tradebook', 'my trades', 'gain', 'profit', 'how am i doing', 'win rate', 'open trade', 'closed trade'], 'The Trade Book lists every trade and what it gained or lost. A closed trade was bought and sold, so its number is final. An open trade is one you still hold: its gain or loss keeps moving with the price until it is sold. Total gain or loss is the two added together. Open it from the TRADE BOOK button.'],
    [['autopilot', 'auto pilot', 'automatic'], 'Autopilot buys the agents\' ideas by itself on the Alpaca practice account when a price climbs above its buy level, with the stop and goal attached. It follows your limits, sells everything before the close, and runs while the app is open.'],
    [['desk', 'desks', 'all markets', 'every market'], 'The market desks are eight agents that never stop while the app is open. Each watches one market: US stocks, sectors, interest rates, commodities, crypto, currencies, world markets and the biggest companies. Every 4 seconds the next desk pulls fresh prices and reports the biggest move and how many headlines are about its market.'],
    [['newsroom', 'news source', 'sources', 'headline', 'headlines'], 'The newsroom reads more than 50 free news feeds in turn: Bloomberg, WSJ, FT, Reuters (through Google News), CNBC, BBC, NYT, crypto, oil, currency and Asia desks, plus central banks and regulators. The busiest are re-read every minute. A new headline shows in the live log within a few seconds of being read.'],
    [['delay', 'delayed', 'real time', 'realtime', 'how fresh', 'up to date'], 'Free prices are not all equally fresh. Crypto and currencies are live. Futures and overseas indexes run 10 to 20 minutes late. US stocks update during market hours, a little late. Each desk shows how many seconds ago it last checked.'],
    [['agent', 'agents', 'pipeline'], 'There are two kinds. Eight market desks watch every market all the time. Ten research agents run in order when you press RUN: pick stocks, read headlines, measure charts, find setups, read each stock\'s news, plan trades, recall the past, score and rank, write to memory, and compare news with charts.'],
    [['memory', 'remember', 'record'], 'The memory is a record of past ideas and what happened to each. Every run replays the past year and checks earlier real ideas, then nudges new scores a little, up or down.'],
    [['brief', 'morning'], 'The morning brief runs once each trading morning while the app is open, at 8:00 New York time unless you changed it in your targets. It reads the overnight headlines and checks the stocks in the news against their charts.'],
    [['watchlist', 'my stocks'], 'Your watchlist is the list of stocks you follow. The agents study those plus the ones in your targets.'],
    [['volume', 'shares traded'], 'Volume is how many shares changed hands. A move on heavy volume has more people behind it than one on a quiet day.'],
    [['rsi', 'speed'], 'The speed meter (RSI) runs 0 to 100. Above 70, the stock rose fast and may rest. Below 30, it fell fast and may bounce. It tells you about speed, not direction.'],
    [['moving average', 'average', 'sma', 'ema'], 'A moving average is the average price over the last so-many days, redrawn every day. Price above a rising average usually means an uptrend.'],
    [['vwap'], 'VWAP is the average price paid today, counting every share. Big funds judge their own buying against it. Above it, buyers are in control today.'],
    [['macd'], 'MACD is the gap between a fast average and a slow one. When it rises, the push is upward and getting stronger.'],
    [['candle', 'candlestick', 'wick'], 'A candle shows one slice of time. The thick part runs from the open to the close; the thin wicks reach the high and the low. Green closed up, pink closed down.'],
    [['gap'], 'A gap is a jump between yesterday\'s close and today\'s open, usually on news. A stop cannot protect you inside a gap: you get out at the next price there is.'],
    [['volatility', 'jumpy', 'swing'], 'Volatility is how much a price swings. Wilder stock, bigger wins and bigger losses, so smaller positions make sense.'],
    [['sharpe'], 'Sharpe is return compared with the swings it took to get it. Above 1 is good. A number from a backtest runs optimistic.'],
    [['beta'], 'Beta is how much a stock moves when the market moves. 1.5 means it tends to swing one and a half times as much as the S&P 500.'],
    [['alpha'], 'Alpha is the return left over after the market\'s own move is taken out. Positive means it did better than its risk explains.'],
    [['drawdown', 'worst drop'], 'A drawdown is the fall from a high to the low after it. A 50% drop needs a 100% gain to get back.'],
    [['var', 'bad day'], 'VaR 95% is the loss you should expect to beat on 19 days out of 20. On the 20th day it is worse, sometimes much worse.'],
    [['correlation', 'move together'], 'Correlation is how much two stocks move together. +1 is lockstep, 0 is unrelated. Owning five tech stocks is mostly one bet.'],
    [['monte carlo', 'simulation'], 'A Monte Carlo run shuffles a stock\'s real past daily moves into thousands of possible futures. It shows a range, not a forecast.'],
    [['backtest'], 'A backtest runs a rule over past prices. They flatter: no costs, hindsight in the settings, and only the stocks that survived. Trust wide, boring results over one great number.'],
    [['bracket'], 'A bracket order is a buy with a stop and a goal attached. When one of the two fills, the other is cancelled.'],
    [['market order'], 'A market order fills right now at the best price available. Fast, but in a quick market the price can slip.'],
    [['limit order', 'limit'], 'A limit order fills only at your price or better. You control the price, but it may never fill.'],
    [['spread', 'bid', 'ask'], 'The spread is the gap between what buyers bid and what sellers ask. You pay it every time you trade.'],
    [['slippage', 'cost', 'commission', 'fee'], 'Slippage is the difference between the price you expected and the one you got. With the spread, it is the quiet cost that turns a small edge into none.'],
    [['short'], 'Shorting is selling borrowed shares, hoping to buy them back cheaper. Losses have no ceiling. This app only buys.'],
    [['day trad', 'day trade'], 'A day trade is bought and sold the same day. Studies of real accounts are blunt: in Brazil, 97% of people who day traded for 300 days or more lost money. Practice first.'],
    [['pdt', 'pattern day', '25,000', '25000', 'margin'], 'The old $25,000 day-trader rule was replaced in 2026 by a new margin standard, and brokers may phase it in until late 2027. Check what your own broker applies.'],
    [['settle', 'settlement', 't+1'], 'US stock trades settle the next business day (T+1). In a cash account, money from a sale is fully yours again after that.'],
    [['etf', 'spy', 'qqq'], 'An ETF is a basket of stocks that trades like one stock. SPY holds the S&P 500; QQQ holds the Nasdaq 100.'],
    [['vix', 'fear'], 'The VIX is the fear gauge: how big a swing traders expect in the S&P 500 over the next month. Under 15 is calm, over 30 is nervous.'],
    [['10-yr', 'interest', 'rate', 'yield'], 'The 10-year rate is what the US government pays to borrow for ten years. When it jumps, stocks, growth names most of all, tend to feel it.'],
    [['alpaca'], 'Alpaca is the broker this app talks to through its official connection. It has a free practice account, which is what Autopilot uses.'],
    [['robinhood'], 'Robinhood has no official connection for stock orders, so the app only hands off: it copies the details and opens Robinhood, and you place the order.'],
    [['bull', 'bear'], 'A bull market is rising; a bear market is falling. A bull thinks up, a bear thinks down.'],
    [['ticker', 'symbol'], 'A ticker is a stock\'s short code, like AAPL for Apple.'],
    [['flat', 'flat-by', 'close out'], 'Flat means holding nothing. Flat-by is the time by which everything is sold, so no trade is carried overnight.'],
    [['quant'], 'The Quant Lab does the math on a stock: its risk numbers, thousands of simulated futures, how jumpy it has been, a simple rule tested on the past, and the best mix of your stocks.'],
    [['pulse'], 'Market Pulse is the news desk: sectors, live headlines, the most-mentioned tickers, and your own keyword alerts.'],
    [['make money', 'profitable', 'lose', 'win'], 'Most day traders lose money, and the studies are not close. The ones who last keep losses small, risk a little on each trade, and can show their edge on paper before using real money.'],
  ];
  const STOP = new Set('a an the my your this that it its is are was you we they i me he she them us on in at of to for and or not no yes do does did can will so if up down out now today all any some more most much many good bad new old big best work works go going get got make made doing done be been here there what why how when where who which thing things one two day days week money stock stocks trade trades trading market markets price prices app page help'.split(' '));
  const KBWORDS = new Set(KB.flatMap(([k]) => k.flatMap(x => x.split(/[^a-z0-9]+/))).filter(w => w && !['spy', 'qqq', 'vix'].includes(w)));
  const TOUR = {
    agents: 'This is the Agents page, the home screen. The big picture is the agents at work: market desks along the top, the research line below. Under it: the eight market desks with live prices, the checklist of the last run, the live log, the ideas with Autopilot, the memory record, today\'s moves, and the news wire. Press RUN THE AGENTS to watch a run.',
    work: 'This is the Workstation, where a trade gets planned. Left: your watchlist and scanners. Middle: the chart, the ideas inbox and today\'s trades. Right: the broker and the six-step plan, from entry to ticket.',
    pulse: 'This is Market Pulse, the news desk: which sectors are up, what the headlines are about, which tickers get named most, and your keyword alerts.',
    trading: 'This is Live Trading. Across the top, five agents in a row: the Scout finds ideas, the Watcher checks prices, the Buyer buys, the Minder holds with a stop and a goal, the Closer sells before the close. Below, every idea with a dot for its price: when the dot climbs past the green mark, the Buyer buys. Then the trades that are on, and a tape of everything as it happens. Practice money only.',
    book: 'This is the Trade Book. Top right: what the account is worth and the gain or loss, overall and today. The big chart is your gain or loss over time. Then the trades you still hold, the trades you have finished, and a list of everything that happened. It only reads: nothing here can place an order.',
    quant: 'This is the Quant Lab: the math. A risk report up top, then 3D charts of possible futures, how jumpy the stock has been, a simple rule tested on the past, and the best mix of your stocks.',
  };
  const CHIPS = ['What is a stop?', 'What does the score mean?', 'How does Autopilot work?', 'How is SPY?', 'What are today\'s ideas?', 'What is on this page?'];
  const nyNow = () => { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date())) p[x.type] = x.value; return { wd: p.weekday, min: (+p.hour % 24) * 60 + +p.minute }; };

  async function answer(q) {
    const t = q.toLowerCase().trim(), has = (...w) => w.some(x => t.includes(x));
    if (!t) return 'Ask me what a word means, or how a stock is doing.';
    if (has('should i', 'what to buy', 'what should', 'will it go', 'going to go', 'tell me what to', 'is it a good')) return 'I cannot tell you what to buy or sell, and nobody on any street can see tomorrow. I can tell you what a thing on the screen means. Try the idea on the practice account first.';
    if (has('this page', 'where am i', 'what can you', 'help', 'what is on', "what's on", 'tour')) return TOUR[PAGE] + ' Hold your pointer on anything and I will tell you what it is.';
    if (has('who are you', 'your name', 'are you ai', 'are you a bot', 'are you real')) return 'Sterling. Thirty years on the floor, now I live next to your pointer. I am not an AI model: my answers come from notes built into this app and from its own data.';
    if (/^how (are|r) (you|u)|how's it going|what's up/.test(t)) return 'Still standing, which on this street counts as a good day. What do you want explained?';
    const hi = /^(hi|hey|hello|yo|sup)\b/.test(t); if (hi) return 'Morning, kid. Point at anything and I will tell you what it is. Or ask me a word: stop, score, Autopilot.';
    if (has('market') && has('open', 'closed', 'close', 'hours', 'when')) { const n = nyNow(), wk = !['Sat', 'Sun'].includes(n.wd), open = wk && n.min >= 570 && n.min < 960;
      const mc = window.MarketClock ? MarketClock.now() : null, part = mc && mc.key !== 'regular' && mc.key !== 'closed' ? ` Right now it is the ${mc.label.toLowerCase()}.` : '';
      return `Regular hours are 9:30 in the morning to 4:00 in the afternoon, New York time, Monday to Friday, shut on market holidays. Right now by the clock the regular session ${open ? 'should be open' : 'is closed'}${open ? ', unless today is a holiday' : ''}.${part} Around it: pre-market from 4:00 in the morning, after hours until 8:00 in the evening, and a new overnight session from 9:00 at night to 4:00 in the morning that Nasdaq and NYSE Arca were scheduled to start on Sunday, Dec 6, 2026. Autopilot only buys in the regular session.`; }
    if (has('idea')) { try { const j = await api('/api/agents/ideas', true), dis = new Set(LS.get('ideas.dismissed', [])), L = (j.result?.ideas || []).filter(i => !dis.has(i.id));
        if (!j.result) return 'The agents have not run yet. Press RUN THE AGENTS on the Agents page.';
        return L.length ? `The agents kept ${L.length}: ` + L.slice(0, 4).map(i => `${i.sym} (score ${i.score}, a buy only above ${money(i.trigger)}, stop ${money(i.stop)})`).join('; ') + '. Ideas, not orders.' : 'No idea passed your targets on the last run. That is a normal day.'; }
      catch (e) { return 'I cannot reach the agents right now. Is the app running?'; } }
    if (has('autopilot', 'auto pilot') && has(' on', 'status', 'doing', 'running', 'now', 'today', 'trade')) { try { const a = await api('/api/auto/status', true);
        return a.on ? `Autopilot is ON, practice account. Right now: ${a.state || 'starting'}. Trades today: ${a.today.length ? a.today.map(x => `${x.sym} ×${x.qty}`).join(', ') : 'none'}.` : `Autopilot is off. Trades today: ${a.today.length ? a.today.map(x => x.sym).join(', ') : 'none'}. Turn it on from the Agents page or the Workstation; it asks first.`; }
      catch (e) { return 'I cannot reach Autopilot right now. Is the app running?'; } }
    // a price: "how is NVDA", "price of AAPL", or just the ticker. Ordinary words ("how is the score worked out") go to the notes instead.
    const quote = async s => { try { const j = await api(`/api/spark?symbols=${encodeURIComponent(s)}&range=1d&interval=5m`), d = j[s], c = (d?.close || []).filter(x => x != null), p = c.at(-1), prev = d?.chartPreviousClose ?? d?.previousClose;
        if (p > 0 && prev > 0) { const ch = (p - prev) / prev * 100; return `${s} is at $${money(p)}, ${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(2)}% from yesterday's close. Free prices can run a little late. Where it goes next, I cannot tell you.`; } } catch (e) {} return null; };
    const word = w => STOP.has(w) || KBWORDS.has(w);
    if (has('market') && /how|doing|today/.test(t)) { const r = await quote('SPY'); if (r) return 'I measure the market by SPY, the basket of the 500 biggest US companies. ' + r; }
    const bare = /^\$?([A-Za-z]{1,5})\??$/.exec(q.trim()), asked = /(?:how(?:'s| is| are| did)|price of|quote (?:for|on))\s+\$?([a-z.]{1,6})\b/.exec(t);
    if (asked && !word(asked[1])) { const r = await quote(asked[1].toUpperCase()); if (r) return r; }
    if (bare && (bare[1] === bare[1].toUpperCase() || !word(bare[1].toLowerCase()))) { const r = await quote(bare[1].toUpperCase()); if (r) return r; if (bare[1] === bare[1].toUpperCase()) return `I could not get a price for ${bare[1]}.`; }
    let best = null, bs = 0; for (const [keys, text] of KB) { let sc = 0; for (const k of keys) if (new RegExp('(^|[^a-z])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(t)) sc = Math.max(sc, k.length); if (sc > bs) { bs = sc; best = text; } }
    if (best) return best;
    const what = /what(?:'s| is)\s+\$?([a-z.]{1,6})\b/.exec(t); if (what && !word(what[1])) { const r = await quote(what[1].toUpperCase()); if (r) return r; }
    return 'That one is not in my notes. I know the trading words (stop, score, breakout, volume, Sharpe), the parts of this app (agents, memory, Autopilot), and I can look up a price: ask "how is AAPL".';
  }

  // ---------- the little guy ----------
  const css = document.createElement('style'); css.textContent = `
#wsg{position:fixed;left:0;top:0;z-index:85;pointer-events:none;font:11px/1.45 'JetBrains Mono',ui-monospace,Menlo,monospace;will-change:transform}
#wsg .guy{width:46px;height:54px;display:block;filter:drop-shadow(0 4px 8px rgba(0,0,0,.6));transform-origin:50% 90%;transition:transform .12s}
#wsg .hit{position:absolute;left:8px;top:4px;width:30px;height:32px;border-radius:50%;pointer-events:none;cursor:pointer}
#wsg.park .hit{pointer-events:auto}#wsg.park .guy{transform:scale(1.08)}
#wsg .bub{position:absolute;left:52px;top:-6px;width:max-content;max-width:250px;background:#0a0e17;border:1px solid #ff7a3d;color:#d5deea;padding:6px 9px;opacity:0;transform:translateY(4px);transition:opacity .18s,transform .18s}
#wsg .bub.on{opacity:1;transform:none}#wsg .bub b{color:#ffd23f;font-weight:600}
#wsg.left .bub{left:auto;right:52px}#wsg.low .bub{top:auto;bottom:10px}
#wsgChat{position:fixed;z-index:86;width:310px;max-width:calc(100vw - 20px);background:#0a0e17;border:1px solid #ff7a3d;box-shadow:0 16px 50px rgba(0,0,0,.7);display:none;flex-direction:column;font:11px/1.5 'JetBrains Mono',ui-monospace,Menlo,monospace;color:#d5deea}
#wsgChat.on{display:flex}
#wsgChat .h{display:flex;align-items:center;gap:8px;padding:6px 9px;border-bottom:1px solid #1c2535;font-size:10px;letter-spacing:.1em}
#wsgChat .h b{background:#ff7a3d;color:#120803;padding:0 6px;font-weight:800}#wsgChat .h span{color:#5f6d84;letter-spacing:.04em}
#wsgChat .h button{margin-left:auto}#wsgChat .h button+button{margin-left:0}
#wsgChat button{font:inherit;font-size:10px;background:transparent;border:1px solid #3a4a66;color:#93a1b6;padding:2px 7px;cursor:pointer;border-radius:0;text-transform:none;letter-spacing:0}
#wsgChat button:hover{color:#fff;border-color:#93a1b6}
#wsgChat .log{height:230px;overflow:auto;padding:8px 9px;display:flex;flex-direction:column;gap:7px}
#wsgChat .log div{max-width:92%;padding:5px 8px;border:1px solid #1c2535}
#wsgChat .log .me{align-self:flex-end;border-color:#3a4a66;color:#ffd23f}
#wsgChat .log .him{align-self:flex-start;background:rgba(255,122,61,.06);border-color:rgba(255,122,61,.4)}
#wsgChat .chips{display:flex;flex-wrap:wrap;gap:4px;padding:0 9px 7px}
#wsgChat form{display:flex;gap:6px;padding:7px 9px;border-top:1px solid #1c2535}
#wsgChat input{flex:1;min-width:0;font:inherit;background:rgba(0,0,0,.35);border:1px solid #3a4a66;color:#fff;padding:5px 7px;outline:none;border-radius:0}
#wsgChat input:focus{border-color:#ff7a3d}
#wsgChat .fine{padding:0 9px 7px;font-size:9px;color:#5f6d84}
#wsg{opacity:0;transition:opacity .5s}#wsg.in{opacity:1}
#wsgBack{position:fixed;left:10px;bottom:10px;z-index:84;opacity:.75;font:600 10px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.08em;background:#0a0e17;border:1px solid #3a4a66;color:#93a1b6;padding:4px 8px;cursor:pointer;border-radius:0}
#wsgBack:hover{color:#fff;border-color:#ff7a3d;opacity:1}#wsgBack.on{color:#ff7a3d;border-color:rgba(255,122,61,.6)}`;
  document.head.appendChild(css);
  const el = document.createElement('div'); el.id = 'wsg';
  el.innerHTML = `<svg class="guy" viewBox="0 0 46 54" aria-hidden="true">
    <path d="M4 54C4 41 12 35 23 35s19 6 19 19z" fill="#1b2740" stroke="#3a4a66"/>
    <path d="M11 54V42M16 54V38M30 54V38M35 54V42" stroke="#2c3b5c" stroke-width=".8"/>
    <path d="M17 36l6 11 6-11z" fill="#f4f6fa"/><path d="M17 36l6 11-8-2zM29 36l-6 11 8-2z" fill="#121a2c"/>
    <path d="M21.6 38h2.8l1.5 10-2.9 4-2.9-4z" fill="#ff7a3d"/><path d="M31 44l4-1v3l-4 1z" fill="#ff7a3d"/>
    <circle cx="23" cy="21" r="12" fill="#f0c49a"/><path d="M11.2 20C10 10 18 5.5 25 6.5c7 .6 11 5.5 10 12.5-3-4.6-8.6-6.4-15.4-5.6-4 .6-6.4 2.8-8.4 6.600z" fill="#1f1610"/>
    <path d="M15.5 18.6l5-1.200M25.500 17.400l5 1.200" stroke="#1f1610" stroke-width="1.300" stroke-linecap="round"/>
    <circle cx="18.500" cy="22" r="2.600" fill="#fff"/><circle cx="27.500" cy="22" r="2.600" fill="#fff"/><circle class="pu" cx="18.500" cy="22" r="1.300" fill="#10151f"/><circle class="pu" cx="27.500" cy="22" r="1.300" fill="#10151f"/>
    <path class="mo" d="M19 28q4.500 3.200 9-.6" stroke="#7a3b2a" stroke-width="1.400" fill="none" stroke-linecap="round"/></svg><div class="hit" title="Sterling, your desk helper. Click to ask him something."></div><div class="bub"></div>`;
  const chat = document.createElement('div'); chat.id = 'wsgChat';
  chat.innerHTML = `<div class="h"><b>STERLING</b><span>desk helper</span><button id="wsgMute"></button><button id="wsgHide" title="Turn the helper off. The HELPER switch in the bottom-left corner turns him back on.">turn off</button><button id="wsgX">✕</button></div>
    <div class="log"></div><div class="chips">${CHIPS.map(c => `<button type="button" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <form><input placeholder="Ask what something means…" autocomplete="off" maxlength="160"><button>ask</button></form>
    <div class="fine">Built-in notes, not an AI service. Explains things; not financial advice.</div>`;
  const back = document.createElement('button'); back.id = 'wsgBack'; back.title = 'Turn Sterling, the desk helper, on or off';
  document.body.append(el, chat, back);
  const bub = el.querySelector('.bub'), guy = el.querySelector('.guy'), pups = el.querySelectorAll('.pu'), logEl = chat.querySelector('.log'), input = chat.querySelector('input');

  const APPEAR = 1500, WALK = 900, NEAR = 120, SPEED = 650;                       // ms he waits before showing up on a page · ms the pointer must rest before he walks over · px that counts as already beside it · px a second he walks
  const G = { showAt: Date.now() + APPEAR, x: innerWidth - 120, y: innerHeight - 140, mx: innerWidth - 160, my: innerHeight - 180, tx: 0, ty: 0, still: 0, park: false, open: false, off: LS.get('helper.off', false), mute: LS.get('helper.mute', false), cur: null, key: '', dwell: 0, shown: 0, last: 0, lastSay: Date.now(), lastMove: Date.now() };
  G.tx = G.x; G.ty = G.y;
  function say(text, ms = 7000) { bub.innerHTML = esc(text); bub.classList.add('on'); G.shown = Date.now() + ms; G.lastSay = Date.now(); }
  const hush = () => { bub.classList.remove('on'); G.shown = 0; };
  function show() { el.style.display = G.off ? 'none' : 'block'; back.textContent = G.off ? '◇ HELPER: OFF' : '◆ HELPER: ON'; back.classList.toggle('on', !G.off); chat.querySelector('#wsgMute').textContent = G.mute ? 'comments: off' : 'comments: on'; if (G.off) { chat.classList.remove('on'); G.open = false; } }
  function place() { const w = 310, h = chat.offsetHeight || 380, x = Math.max(8, Math.min(innerWidth - w - 8, G.x + 56 + w > innerWidth ? G.x - w - 8 : G.x + 56)), y = Math.max(8, Math.min(innerHeight - h - 8, G.y - h + 60)); chat.style.left = x + 'px'; chat.style.top = y + 'px'; }
  function openChat(on) { G.open = on; chat.classList.toggle('on', on); if (on) { hush(); G.x = Math.max(8, Math.min(innerWidth - 60, G.x)); G.y = Math.max(8, Math.min(innerHeight - 64, G.y)); place(); if (!logEl.children.length) line('him', 'Sterling. Ask me what a word means, how a stock is doing, or what is on this page.'); input.focus(); } }
  function line(who, text) { const d = document.createElement('div'); d.className = who; d.textContent = text; logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight; return d; }
  async function ask(q) { q = q.trim().slice(0, 160); if (!q) return; line('me', q); const d = line('him', '…'); let a; try { a = await answer(q); } catch (e) { a = 'Something went wrong on my end. Try again.'; } d.textContent = a; logEl.scrollTop = logEl.scrollHeight; }

  document.addEventListener('mousemove', e => { if (!isFinite(e.clientX) || !isFinite(e.clientY)) return; G.mx = e.clientX; G.my = e.clientY; G.lastMove = Date.now(); G.cur = e.target; }, { passive: true });
  document.addEventListener('mouseleave', () => { G.cur = null; });
  el.querySelector('.hit').addEventListener('click', e => { e.stopPropagation(); openChat(!G.open); });
  chat.addEventListener('click', e => { e.stopPropagation(); const c = e.target.closest('[data-q]'); if (c) ask(c.dataset.q); });
  chat.querySelector('form').addEventListener('submit', e => { e.preventDefault(); ask(input.value); input.value = ''; });
  chat.querySelector('#wsgX').onclick = () => openChat(false);
  chat.querySelector('#wsgMute').onclick = () => { G.mute = !G.mute; LS.set('helper.mute', G.mute); if (G.mute) hush(); show(); };
  function turn(on) { G.off = !on; LS.set('helper.off', G.off); hush(); el.classList.remove('in'); if (on) { G.showAt = Date.now() + 300; G.x = G.tx = innerWidth - 120; G.y = G.ty = innerHeight - 140; G.lastMove = Date.now(); G.hello = Date.now() + 900; } show(); }
  chat.querySelector('#wsgHide').onclick = () => turn(false);
  back.onclick = () => turn(G.off);
  chat.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') openChat(false); });

  const TIPS = ['Decide the stop before the buy. Everything else is decoration.', 'No trigger, no trade. An idea under its buy level is only an idea.', 'Small losses are the rent you pay to stay in the game.',
    'Rest the pointer somewhere and I walk over. Click my head to ask me something.', 'A quiet day with no ideas is a normal day. Nobody pays you for being busy.', 'Practice account first. The market will still be here when you are ready.'];
  function step(now) {
    if (G.off) return; const dt = Math.max(1, Math.min(250, now - G.last || 16)); G.last = Math.max(now, G.last || 0);   // the two clocks that drive him can arrive a hair out of order; time never runs backwards here
    if (Date.now() < G.showAt) return; el.classList.add('in');                    // he gives the page a moment before he shows up
    if (G.hello && Date.now() > G.hello) { G.hello = 0; if (!G.mute) say('Back on the floor. Point at anything.', 4000); }
    const cx = G.x + 23, cy = G.y + 22, d = Math.hypot(G.mx - cx, G.my - cy), idle = Date.now() - G.lastMove;
    if (!G.open) {
      // He does not chase a moving pointer. Once it has rested somewhere away from him for a moment, he walks over and stands beside it, where you can click him.
      if (idle > WALK && d > NEAR) { const tx = Math.max(4, Math.min(innerWidth - 52, G.mx + 22)), ty = Math.max(4, Math.min(innerHeight - 60, G.my + 18)); if (Math.hypot(tx - G.tx, ty - G.ty) > 3) { G.tx = tx; G.ty = ty; hush(); } }
      let vx = (G.tx - G.x) * (1 - Math.pow(.004, dt / 1000)), vy = (G.ty - G.y) * (1 - Math.pow(.004, dt / 1000)); const v = Math.hypot(vx, vy), cap = SPEED * dt / 1000; if (v > cap && v > 0) { vx *= cap / v; vy *= cap / v; }
      G.x += vx; G.y += vy; G.park = Math.hypot(G.tx - G.x, G.ty - G.y) < 3;
    }
    el.classList.toggle('park', G.park || G.open); el.classList.toggle('left', G.x > innerWidth - 320); el.classList.toggle('low', G.y < 30 ? false : G.y > innerHeight - 120);
    el.style.transform = `translate(${G.x.toFixed(1)}px,${G.y.toFixed(1)}px)`;
    const a = Math.atan2(G.my - cy, G.mx - cx), r = Math.min(1.2, d / 40); pups.forEach((p, i) => { p.setAttribute('cx', (i ? 27.5 : 18.5) + Math.cos(a) * r); p.setAttribute('cy', 22 + Math.sin(a) * r); });
    guy.style.transform = G.park || G.open ? '' : `translateY(${(Math.abs(Math.sin(now / 95)) * -3).toFixed(1)}px) rotate(${Math.max(-9, Math.min(9, (G.tx - G.x) * .06)).toFixed(1)}deg)`;   // a little bounce in his step
    // comments: say what the pointer rests on
    if (G.cur && !G.cur.isConnected) G.cur = document.elementFromPoint(G.mx, G.my);       // the list under a resting pointer was redrawn
    if (!G.mute && !G.open && G.cur && !el.contains(G.cur) && !chat.contains(G.cur)) {
      const text = explain(G.cur), key = text || '';
      if (key !== G.key) { G.key = key; G.dwell = Date.now(); if (!text && G.shown) G.shown = Math.min(G.shown, Date.now() + 500); }
      else if (text && G.dwell && Date.now() - G.dwell > 420 && G.park && d < NEAR + 60) { G.dwell = 0; say(text, Math.max(5000, text.length * 55)); }
    }
    if (G.shown && Date.now() > G.shown) hush();
    if (!G.mute && !G.open && !G.shown && Date.now() - G.lastSay > 95000 && !document.hidden) say(TIPS[Math.floor(Math.random() * TIPS.length)], 6000);
  }
  const raf = now => { requestAnimationFrame(raf); if (!document.hidden) step(now); }; requestAnimationFrame(raf);
  setInterval(() => { const now = performance.now(); if (!document.hidden && now - G.last > 120) step(now); }, 60);       // keeps him moving where the screen clock is slowed down
  addEventListener('resize', () => { if (G.open) place(); });
  show();
  if (!G.off && !G.mute && !sessionStorage.getItem('wsg.hi.' + PAGE)) { sessionStorage.setItem('wsg.hi.' + PAGE, '1'); setTimeout(() => say({ agents: 'Sterling here. Rest the pointer on anything and I will walk over and tell you what it is. Click my head to ask a question.', work: 'This is where a trade gets planned. Point at a box and I will explain it.', pulse: 'The news desk. Point at something and I will tell you what you are looking at.', quant: 'The math room. Point at a chart and I will put it in plain words.', book: 'Your trade book. Every trade, and what each one made or lost. Point at anything and I will explain it.', trading: 'The trading floor, live. Watch the dots: when one climbs past its green mark, the Buyer buys. Point at anything and I will explain it.' }[PAGE], 7000), APPEAR + 900); }
  window.__sterlingOn = () => !G.off && !G.mute;                                  // pages with their own hover notes hide them while he is talking
  window.__sterlingTest = { answer, explain, G, say, openChat, turn };
})();
