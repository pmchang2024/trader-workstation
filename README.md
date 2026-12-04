# Trader Workstation

A local trading workstation: live charts, a trade plan with risk checks, a paper account, Market Pulse news, a Quant Lab with 3D charts, research agents, and an optional Alpaca connection.

## Run it
- `node serve.js`, then open http://localhost:8781
- Mac app: `./desktop/build.sh`, then open `dist/Trader Workstation.app`

## Home (agents at work)
`/terminal` is the home screen (the Mac app opens on it): a dark mission-control page built around a live graph of the research agents. Orange hubs are the agents in the order they run; the dots around them are real things (your stocks, today's headlines, every remembered idea: green made money, pink lost, grey never bought). A pulse on a line is a real event: prices were checked (every 15 s), news was read (every 2 min), or an agent finished a step. Press RUN THE AGENTS to watch a run step by step; the pipeline checklist and live log show the same thing in words. Ideas are watched against live prices and the log says when one crosses its buy level. Type a ticker and press Enter; `HELP` lists the commands. It is read-only: trades are planned and placed in the Workstation.

## Research agents
`node research.js --out ideas.json` studies the stocks in `targets.json` and writes trade ideas (a buy level, a stop, a goal and the reasons). The workflow in `.github/workflows/research.yml` runs it on weekdays and saves `ideas.json` here. It only reads public market data and never places orders.

## Memory
The agents keep a record (`memory.js`) and use it. On every run they (1) replay the same setup rules over the past year of daily prices to see what each idea would have done, (2) check what really happened to the ideas they gave you before, using 5-minute prices, and (3) nudge each new idea's score up or down by a few points from that record. Real ideas count three times as much as replayed ones, small samples are pulled toward zero, and the change is capped. The record lives in `memory.json` in the app's data folder (or `--memory file` on the command line). It describes the past and does not promise the future.

## Notes
- Data comes from free, unofficial Yahoo Finance endpoints and can be delayed.
- Broker keys are never stored in this folder.
- Not financial advice. Simulations, backtests and ideas describe the past, not the future.
- Trading tools adapted from the MIT-licensed [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) by Jake Schincariol.
