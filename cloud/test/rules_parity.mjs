// Checks that the cloud copy of the rules (rules.js) gives the same answers as the Mac app's Autopilot (autopilot.js).
//   node cloud/test/rules_parity.mjs
// It loads autopilot.js with a throwaway data folder, so nothing real is read or written.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import * as R from '../supabase/functions/autopilot/rules.js';

process.env.TWS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tws-parity-'));
const mac = createRequire(import.meta.url)('../../autopilot.js')._test;

let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pickOf = a => a[Math.floor(rnd() * a.length)];
const junk = () => pickOf([undefined, null, '', 'abc', -1, 0, rnd() * 10, rnd() * 1000, rnd() * 1e6, '12:30', '9:5', '25:99', NaN, Infinity, {}, []]);
const KEYS = ['budget', 'max_position_pct', 'max_order_usd', 'min_order_usd', 'max_loss_per_trade_usd', 'max_daily_loss_usd', 'max_trades_per_day', 'min_reward_risk', 'no_entries_before', 'no_entries_after', 'flat_by', 'blocked'];

let cleans = 0, looks = 0;
for (let i = 0; i < 5000; i++) {
  const c = pickOf([null, 'x', 5, {}]) ?? {}; if (typeof c === 'object') for (const k of KEYS) if (rnd() < .6) c[k] = junk();
  assert.deepEqual(R.clean(c), mac.clean(c)); cleans++;
}
for (let i = 0; i < 20000; i++) {
  const cfg = R.clean({ budget: rnd() * 20000, max_position_pct: rnd() * 100, max_order_usd: rnd() * 8000, min_order_usd: rnd() * 50, max_loss_per_trade_usd: 1 + rnd() * 200, max_daily_loss_usd: 1 + rnd() * 400, min_reward_risk: rnd() * 3 });
  const ideas = Array.from({ length: 1 + Math.floor(rnd() * 6) }, (_, k) => { const trigger = +(1 + rnd() * 900).toFixed(2), risk = +(trigger * (.002 + rnd() * .03)).toFixed(2);
    return { id: 'i' + k, sym: 'S' + k, name: 'S' + k, setupName: 't', score: 50 + Math.floor(rnd() * 50), trigger, stop: +(trigger - risk).toFixed(2), target: +(trigger + risk * (1 + rnd() * 2)).toFixed(2), risk }; });
  const q = Object.fromEntries(ideas.filter(() => rnd() < .9).map(x => [x.sym, +(x.trigger * (.97 + rnd() * .05)).toFixed(2)]));
  const x = { cfg, equity: 1000 + rnd() * 200000, usedRisk: rnd() * 300 };
  assert.deepEqual(JSON.parse(JSON.stringify(R.look(ideas, q, x))), JSON.parse(JSON.stringify(mac.look(ideas, q, x)))); looks++;
}
console.log(`same answers as the Mac app: ${cleans} sets of Rules, ${looks} looks`);
process.exit(0);
