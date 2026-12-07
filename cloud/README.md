# Autopilot in the cloud

Runs Autopilot around the clock with the Mac off, and lets you watch and control it from your phone.
Educational, not financial advice. **Practice money only**: the cloud code can only reach Alpaca's paper address.

## What runs where

| Part | Where | What it does |
|---|---|---|
| The engine | Supabase Edge Function `autopilot` (`supabase/functions/autopilot/`) | One check: read the account, apply the Rules, maybe place one order |
| The schedule | Supabase database (`pg_cron` + `pg_net`) | Wakes the engine every 30 seconds while Autopilot is on or paused; lets it sleep while the market is closed |
| The state | Supabase database tables `ap_state`, `ap_events`, `ap_trades`, `ap_private` | On/paused/off, the Rules, the activity list, a note for every buy |
| The login | Supabase Auth | One user: you |
| The broker keys | Supabase Edge Function secrets | Read only by the engine. Never sent to the phone |
| The ideas | `ideas.json` in this repo, written by `.github/workflows/research.yml` | The research run on GitHub's schedule (weekdays, before the open and after the close) |
| The phone page | `docs/` (a static page, served over HTTPS, for example by GitHub Pages) | Sign in, status, positions, activity, Rules, start / pause / stop / emergency stop |

Everything above fits in the free plans (Supabase Free, GitHub Free). No card is needed.

The rules are the Mac app's rules, copied word for word into `rules.js`; `test/rules_parity.mjs` proves both give the same answers.

## Deploy

1. **Make a Supabase project** (free plan) at supabase.com.
2. **Create the tables and the schedule.** In the dashboard open SQL Editor, paste `supabase/migrations/001_cloud_autopilot.sql`, and run it. Then do the same with `supabase/migrations/002_scorecard.sql` (the scorecard's record of how each trade ended). Then `supabase/migrations/003_trade_setup.sql` (the kind of setup behind each trade).
3. **Tell the schedule where the engine lives** (use your own project's address):
   ```sql
   update public.ap_private set fn_url = 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/autopilot' where id = 1;
   ```
4. **Deploy the engine.** From this `cloud/` folder, with the Supabase CLI:
   ```bash
   supabase functions deploy autopilot --no-verify-jwt --project-ref YOUR-PROJECT-REF
   ```
   (`--no-verify-jwt` because the function does its own checks: the schedule's token on one door, your login on the other.)
5. **Add the secrets** in the dashboard under Edge Functions, Secrets (see the table below). Use the keys from Alpaca's **Paper Trading** page.
6. **Make your login.** Dashboard, Authentication, Users, Add user (your email and a strong password). Then make that user the owner:
   ```sql
   update public.ap_private set owner_id = (select id from auth.users where email = 'YOUR-EMAIL') where id = 1;
   ```
   Then turn off new sign-ups: Authentication, Sign In / Providers, "Allow new users to sign up" off. (Even with sign-ups on, only the owner can use Autopilot.)
7. **Point the phone page at your project.** Put the project address and its publishable key in `docs/config.js`. Both are public by design.
8. **Publish the phone page.** On GitHub: repository Settings, Pages, Deploy from a branch, `main`, folder `/docs`. The page appears at `https://YOUR-NAME.github.io/trader-workstation/`.
9. **Turn on the research schedule.** `.github/workflows/research.yml` must be in the repository on GitHub (Actions tab shows it). It rewrites `ideas.json` on weekdays.
10. **On the phone:** open the page, sign in, then Share, Add to Home Screen. Set your Rules, then press Start.

## Environment variables (Edge Function secrets)

| Name | Needed | What it is |
|---|---|---|
| `ALPACA_KEY` | yes | The key ID from Alpaca's **Paper Trading** page |
| `ALPACA_SECRET` | yes | The secret that goes with it |
| `IDEAS_URL` | no | Where to read ideas from. Default: this repo's `ideas.json` on GitHub |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | set by Supabase | How the engine reaches its own database. You do not set these |

The phone page has no secrets. `docs/config.js` holds the project address and the publishable key, which can only reach the login.

## How it stays safe

- **Practice account only.** `host.js` has Alpaca's paper address written in, with no setting that changes it. A live key would simply be refused by Alpaca.
- **Nothing loads without the login.** The page's shell (the sign-in form) is public; every number comes from the engine, which checks your login with Supabase and then checks that you are the one owner. The database tables and functions are locked to the server.
- **Restart safe.** Every buy has a fixed name, `twsauto-YYYYMMDD-SYMBOL`, so Alpaca itself refuses a second copy. Alpaca's order list is the record of what was bought today; if the server stops between placing an order and writing it down, the next check finds the order at Alpaca and writes the note then. On/paused/off lives in the database, so a restart picks up where it left off.
- **Hard limits:** no order over half the account, a position no bigger than half the budget, one order per check, one buy per stock per day.
- **Trades a day:** the cloud has no fixed number unless you type one into the Rules (0 means no limit; the Mac app keeps its cap of 5). What decides the count is the ideas found and your loss limits: with the starting Rules ($50 at risk a trade, $150 a day) about three to five trades fit. A backstop of 100 orders a day is there only to catch a fault.
- **Pause** stops new buys; open trades keep their stop and goal and are still sold before the close. **Stop** turns Autopilot off; open trades keep their stop and goal at Alpaca. **Emergency stop** turns it off, cancels every open order and sells everything in the practice account (including anything you bought there yourself), and Autopilot cannot start again until you clear it.

## Good to know

- Run **one** Autopilot at a time: the cloud one or the Mac one, not both on the same practice account.
- The cloud checks every 30 seconds (the Mac app checks every 20).
- Prices come from Alpaca's free feed (one exchange, IEX), so the last price can trail the wider market a little. A price older than 15 minutes counts as no price.
- Ideas older than 30 hours count as stale, and Autopilot waits for the next research run.
- **Scorecard:** the phone page shows what Autopilot's finished practice trades add up to. Each trade's ending (sold at its goal, at its stop, or before the close) is read from Alpaca and written into the database once, so the record is kept even if the practice account is reset. Every Autopilot-tagged trade in the practice account is counted, including ones the Mac app's Autopilot made (those have no idea score). Three things keep it honest: an estimate of trading costs is taken off every trade (0.05% of each buy and each sell, because the practice account charges nothing and fills at ideal prices), the total is shown next to the same money simply held in SPY since the first trade (daily prices from Alpaca's free feed, adjusted for dividends), and it says "too early to judge" until 30 trades have finished. Results are also grouped by idea score, which is the first input for teaching the research which scores to trust. Each buy is also saved with the kind of setup that set it off (for example "New 20-day high" or "Dip in an uptrend") and the idea it came from, and the scorecard shows a row per setup, so over time it shows which kinds of setup earn their keep. Trades made before this was added, and trades found at the broker without a note, have no setup and are shown as "not recorded". It measures only; it does not change any score or Rule by itself.
- **Money limits that follow the balance:** tick "Size the money limits to my account balance" in the Rules and the dollar limits are worked out from the account at the start of each day instead of typed in: a share of the account at risk on one trade (1% to start, 5% at most), a share at which buying stops for the day (5% to start, 20% at most), and how much of the account it may use (100% to start). The Mac app does not have this.
- Autopilot trades in the regular session only (9:30 a.m. to 4:00 p.m. New York time, from Alpaca's own clock). Its buys are market orders with a stop and a goal attached, and Alpaca accepts only plain limit orders before the open, after the close and overnight, so those hours would mean trading with no stop at the broker.
- The cloud Rules start from the defaults. Set them on the phone; they are separate from the Mac app's Rules.
- Supabase may pause a free project that looks unused for about a week. If the phone page cannot reach the server, open the Supabase dashboard and restore the project.

## Try it on this Mac (no network, no keys)

```bash
node cloud/test/engine.test.mjs
```
```bash
node cloud/test/rules_parity.mjs
```
```bash
node cloud/test/scorecard.test.mjs
```
```bash
node cloud/test/phone-preview.mjs
```

The first runs the engine against a pretend broker (restart in the middle of a buy, emergency stop mid-check, every limit). The second compares the cloud rules with the Mac app's. The third checks the scorecard's sums with made-up trades. The fourth serves the phone page at http://localhost:8795 with a pretend login and a pretend account.
