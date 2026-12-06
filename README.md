# Trader Workstation

A local trading workstation: live charts, a trade plan with risk checks, a paper account, Market Pulse news, a Quant Lab with 3D charts, research agents, and an optional Alpaca connection.

## Run it
- `node serve.js`, then open http://localhost:8781
- Mac app: `./desktop/build.sh`, then open `dist/Trader Workstation.app`

## Home (agents at work)
`/terminal` is the home screen (the Mac app opens on it): a dark mission-control page built around a live graph of the agents. The blue hubs along the top are the market desks (see below); orange hubs are the research agents in the order they run; the dots around them are real things (your stocks, today's headlines, remembered ideas, up to 900 of them: green made money, pink lost, grey never bought). A pulse on a line is a real event: a desk pulled prices (one desk every 4 s), a new headline was filed under a market, or an agent finished a step. Press RUN THE AGENTS to watch a run step by step; the pipeline checklist and live log show the same thing in words. Ideas are watched against live prices and the log says when one crosses its buy level. Type a ticker and press Enter; `HELP` lists the commands. Trades are planned and placed in the Workstation; the one switch here is Autopilot.

All four pages (Agents, Workstation, Market Pulse, Quant Lab) share one look, `theme.css`: near-black navy, monospace, an orange accent and numbered panels with corner brackets.

## Market desks and newsroom (always on)
While a page is open, the server runs a live room (`live.js`) that needs no button:

- **Eight market desks**, one per market: US stocks, sectors, interest rates, commodities, crypto, currencies, world markets and the biggest companies (73 prices in all). Every 4 seconds the next desk pulls fresh prices, says what moved most, and counts the headlines about its market. Each desk comes round every 32 seconds. Click a row to put that market on screen.
- **A newsroom** that reads 54 free public news feeds in turn (`feeds.js`): Bloomberg, WSJ, FT, Reuters (through Google News), CNBC, BBC, NYT, MarketWatch, Investing.com, Nasdaq, Seeking Alpha, crypto, oil, currency and Asia desks, plus the Fed, SEC, ECB, Bank of England and US statistics offices. The busiest feeds are re-read every minute, slow ones every 5 to 15 minutes. A new headline shows in the live log within seconds of being read, tagged with its source and the markets it is about. Market Pulse and the research run read the same list.

Everything here is free and needs no account. Free prices are not all equally fresh: crypto and currencies are live, futures run about 10 minutes late, overseas indexes 15 to 20 minutes late, and US stocks update during regular market hours only. Each desk shows how long ago it checked and says when its market is closed. The live room pauses about 90 seconds after the last page closes. It is a read-only view for learning, not financial advice.

The ten research agents (pick stocks, read headlines, measure charts, and so on) still run as one pass when you press RUN THE AGENTS and at the morning brief.

## The menu and the look
Every page has the same **MENU** button at the top left (`nav.js`). It drops down a list of the six pages with a line on what each one is for, marks the page you are on, and shows a green dot while Autopilot is on. With the menu open, press 1 to 6 to jump, the arrow keys to move, Esc to close. On the Agents page you can also type `MENU`.

The bottom of the menu switches the look between **Tron** (black, glowing cyan lines on a moving grid, orange for the main buttons; `tron.css`) and **Classic** (the look from before). The switch changes colours only and is remembered on this Mac.

The Tron look is a theme, not a set of per-page patches. Its colours are tokens at the top of section 2 of `tron.css` (background, glass panel, text, cyan and orange accents, gain green and loss red, chart grid and axis colours). Pages read them through CSS variables; the charts (Lightweight Charts, Plotly and the hand-drawn ones) read the same tokens through `NAV.tok()`, so switching the look redraws the page. Panels are see-through glass with faint scan lines; pop-ups are frosted. The moving parts (grid floor, the light on the header, the band of light on key panels) only change `transform` and `opacity`, so they do not compete with price updates, and they stop when the Mac is set to reduce motion. It changes how things look only: no trading logic, data or layout.

## The market clock
`session.js` works out which part of the trading day it is in New York, and every page's status label uses it: overnight session (9:00 p.m. to 4:00 a.m.), pre-market (4:00 to 9:30 a.m.), market open (9:30 a.m. to 4:00 p.m.), after hours (4:00 to 8:00 p.m.), nightly pause (8:00 to 9:00 p.m.), or closed. The overnight session is new: Nasdaq and NYSE Arca were scheduled to start it on Sunday, Dec 6, 2026 (checked that day; the sources were written before launch, so re-check before relying on it). The clock only names the session. It changes no trading rule: "market open" still means the regular session, Autopilot still buys only inside its own window, and the free prices here do not update overnight. Holidays and half days come from a fixed list for 2026 and 2027.

## Trade Book
`/book` (TRADE BOOK in the menu, or type `BOOK` on the Agents page) shows every trade and what it gained or lost:

- **The scoreboard**: what the account is worth, the gain or loss overall and today, trades still open, trades finished, and how many of those won.
- **Gain and loss over time**: a line that steps each time a trade is sold. The dashed end is right now, with trades still held counted at their current price.
- **Open trades**: shares, price paid, price now, gain or loss, where the price sits between the stop and the goal, and what the trade makes or loses if either one is hit.
- **Closed trades**: bought at, sold at, gain or loss, how it ended (goal reached, stop hit, or sold at the market price), how long it was held, and whether you or Autopilot placed it.
- **Activity**: every buy and sell, money added, and orders that never filled, newest first.

For the Alpaca account the numbers come from Alpaca's own record of fills (`ledger.js`, route `/api/broker/book`): shares are matched first in, first out, and the total is the account value minus the money put in. The paper trades kept in the Workstation show as a second account when there are any. The page only reads; it cannot place, change or cancel an order. Alpaca's practice account has pretend money, simulated fills and no fees, so real results would be a little lower. Educational, not financial advice.

## Live Trading
`/trading` (LIVE TRADING in the menu, or type `LIVE` on the Agents page) shows the agents trading as it happens:

- **The agents at work**: five agents in a row, in the order the work moves. The Scout finds ideas, the Watcher checks prices (the ring is the countdown to its next look), the Buyer buys, the Minder holds with a stop and a goal, the Closer sells before the close. A glowing circle is an agent at work; a dot running along a line is work handed on.
- **Waiting to buy**: one lane per idea. The dot is the price now and the tall green mark is the buy level. Autopilot buys only when the dot climbs past the mark into the green zone; past the green zone the price has run too far and it does not chase.
- **In a trade now**: each open trade with its price between the stop and the goal, and the trades finished today.
- **Live tape**: every look at the prices, every idea that gets close, every buy and every sell, newest first.

Everything on it is real: `autopilot.js` records what it saw at each look (`/api/auto/status`), and the trades come from Alpaca's own record. With Autopilot off the agents still look at prices, so the page shows what would be bought, but nothing is. The page has one switch, the Autopilot button, which asks first and works on the practice account only. Free prices can be late. Educational, not financial advice.

## Autopilot (practice account only)
`autopilot.js` runs inside the local server, so there is one Autopilot no matter which page is open. Turn it on or off from the Agents page (the AUTOPILOT button, the box in the Ideas panel, or the `AUTO` command) or from the Workstation; it asks first. When on, it buys the agents' ideas on the Alpaca **paper** account when a price climbs above its buy level, with the stop and goal attached, inside the limits in your Rules, and sells its own positions before the close. It is always off when the app starts, stops when the app quits, and refuses to start on a live account.

## Autopilot in the cloud (phone control)
Autopilot can also run with the Mac off. `cloud/` holds a copy of the same rules that runs on Supabase's free plan every 30 seconds, keeps its state in a hosted database, and trades the Alpaca **paper** account only. `docs/` is a phone page (installable to the home screen) behind a login: status, positions, recent activity, Rules, and Start, Pause, Stop and an Emergency Stop. The broker keys live only in the server's secrets. Run one Autopilot at a time, the cloud one or the Mac one.

Deploy, in short (full steps in [cloud/README.md](cloud/README.md)):
1. Make a free Supabase project and run `cloud/supabase/migrations/001_cloud_autopilot.sql` in its SQL Editor.
2. Set the engine's address: `update public.ap_private set fn_url = 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/autopilot' where id = 1;`
3. From `cloud/`: `supabase functions deploy autopilot --no-verify-jwt --project-ref YOUR-PROJECT-REF`
4. Add the secrets (Edge Functions, Secrets): `ALPACA_KEY` and `ALPACA_SECRET` from Alpaca's Paper Trading page. Optional: `IDEAS_URL`.
5. Add your one user (Authentication, Users), make it the owner (`update public.ap_private set owner_id = ...`), and turn off new sign-ups.
6. Put the project address and publishable key in `docs/config.js`, and serve `docs/` with GitHub Pages (`main`, `/docs`).
7. Keep `.github/workflows/research.yml` on GitHub so `ideas.json` is refreshed on weekdays.

Tests that need no network or keys: `node cloud/test/engine.test.mjs`, `node cloud/test/rules_parity.mjs`, and `node cloud/test/phone-preview.mjs` (the phone page with a pretend account at http://localhost:8795).

## Desk helper
`helper.js` adds Sterling, a small Wall Street character on every page. He waits a moment before he shows up, and he does not chase a moving pointer: rest it somewhere and, after about a second, he walks over and says what it is in plain words; click his head to ask a question (what a word means, how a stock is doing, today's ideas, whether Autopilot is on). His answers come from notes built into the file and from this app's own data. No AI service is called and nothing costs money. He explains and never says what to buy or sell. The HELPER switch in the bottom-left corner turns him on or off (it is remembered); his chat box can also mute his comments. The waits and walking speed are the constants `APPEAR`, `WALK` and `SPEED` in `helper.js`.

## Research agents
`node research.js --out ideas.json` studies the stocks in `targets.json` and writes trade ideas (a buy level, a stop, a goal and the reasons). With `scan_wide` on (the default, and a checkbox in Targets) it studies your own list plus a built-in list of about 115 of the most-traded US stocks, so there are more ideas to choose from; the rules for what counts as an idea do not change. More ideas means more trades, not better ones: replayed over the past year, about half of the ideas made money either way, before costs. The workflow in `.github/workflows/research.yml` runs it on weekdays and saves `ideas.json` here. It only reads public market data and never places orders.

## Memory
The agents keep a record (`memory.js`) and use it. On every run they (1) replay the same setup rules over the past year of daily prices to see what each idea would have done, (2) check what really happened to the ideas they gave you before, using 5-minute prices, and (3) nudge each new idea's score up or down by a few points from that record. Real ideas count three times as much as replayed ones, small samples are pulled toward zero, and the change is capped. The record lives in `memory.json` in the app's data folder (or `--memory file` on the command line). It describes the past and does not promise the future.

## Notes
- Data comes from free, unofficial Yahoo Finance endpoints and can be delayed.
- Broker keys are never stored in this folder.
- Not financial advice. Simulations, backtests and ideas describe the past, not the future.
- Trading tools adapted from the MIT-licensed [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) by Jake Schincariol.
