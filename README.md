# Trader Workstation

A local trading workstation: live charts, a trade plan with risk checks, a paper account, Market Pulse news, a Quant Lab with 3D charts, research agents, and an optional Alpaca connection.

## Run it
- `node serve.js`, then open http://localhost:8781
- Mac app: `./desktop/build.sh`, then open `dist/Trader Workstation.app`

## Research agents
`node research.js --out ideas.json` studies the stocks in `targets.json` and writes trade ideas (a buy level, a stop, a goal and the reasons). The workflow in `.github/workflows/research.yml` runs it on weekdays and saves `ideas.json` here. It only reads public market data and never places orders.

## Notes
- Data comes from free, unofficial Yahoo Finance endpoints and can be delayed.
- Broker keys are never stored in this folder.
- Not financial advice. Simulations, backtests and ideas describe the past, not the future.
- Trading tools adapted from the MIT-licensed [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) by Jake Schincariol.
