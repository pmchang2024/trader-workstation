# Trader Workstation

A local trading workstation: live charts, a trade plan with risk checks, a paper account, Market Pulse news, a Quant Lab with 3D charts, research agents, and an optional Alpaca connection.

## Run it
- `node serve.js`, then open http://localhost:8781
- Mac app: `./desktop/build.sh`, then open `dist/Trader Workstation.app`

## Terminal
`/terminal` is the home screen (the Mac app opens on it): one dense page with a command box, markets, the stock on screen, ideas, the morning brief, a news wire, positions and automation status. Everything refreshes by itself. Type a ticker and press Enter; `HELP` lists the commands. It is read-only: trades are planned and placed in the Workstation.

Strings connect related things like an evidence board (`strings.js`, a small rope simulation): red = the same stock in another box, tan = stocks that move together, blue = moves the opposite way, yellow = whatever the pointer is on. "Moves together" uses 3 months of daily moves, takes the lower of the straight-line and rank correlation, needs to clear a significance bar, and fades the tag when the link is mostly the overall market. It describes the past; it is not a cause or a forecast.

## Research agents
`node research.js --out ideas.json` studies the stocks in `targets.json` and writes trade ideas (a buy level, a stop, a goal and the reasons). The workflow in `.github/workflows/research.yml` runs it on weekdays and saves `ideas.json` here. It only reads public market data and never places orders.

## Memory
The agents keep a record (`memory.js`) and use it. On every run they (1) replay the same setup rules over the past year of daily prices to see what each idea would have done, (2) check what really happened to the ideas they gave you before, using 5-minute prices, and (3) nudge each new idea's score up or down by a few points from that record. Real ideas count three times as much as replayed ones, small samples are pulled toward zero, and the change is capped. The record lives in `memory.json` in the app's data folder (or `--memory file` on the command line). It describes the past and does not promise the future.

## Notes
- Data comes from free, unofficial Yahoo Finance endpoints and can be delayed.
- Broker keys are never stored in this folder.
- Not financial advice. Simulations, backtests and ideas describe the past, not the future.
- Trading tools adapted from the MIT-licensed [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) by Jake Schincariol.
