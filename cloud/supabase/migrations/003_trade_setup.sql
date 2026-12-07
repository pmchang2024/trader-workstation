-- Each Autopilot trade also keeps which kind of setup it came from, so results can be graded by setup later.
-- Run after 002_scorecard.sql. Safe to run twice. Trades made before this have no setup recorded.

alter table public.ap_trades
  add column if not exists setup text,        -- the setup's short key, the same one the research uses (for example breakout20)
  add column if not exists setup_name text,   -- its name in plain words (for example "New 20-day high")
  add column if not exists idea_id text;      -- the research idea it came from (symbol, setup and date)

create or replace function public.ap_trade_save(r jsonb) returns void language sql set search_path = '' as $$
  insert into public.ap_trades (client_order_id, day, sym, qty, entry, stop, target, max_loss, score, order_id, setup, setup_name, idea_id)
  values (r->>'client_order_id', (r->>'day')::date, r->>'sym', (r->>'qty')::numeric, (r->>'entry')::numeric, (r->>'stop')::numeric, (r->>'target')::numeric,
          (r->>'max_loss')::numeric, (r->>'score')::numeric, r->>'order_id', r->>'setup', r->>'setup_name', r->>'idea_id')
  on conflict (client_order_id) do nothing $$;

create or replace function public.ap_trades_done() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
  from (select tr.client_order_id, tr.day, tr.sym, tr.filled_qty, tr.buy_price, tr.exit_price, tr.exit_t, tr.exit_how, tr.score, tr.setup, tr.setup_name
        from public.ap_trades tr where tr.settled and tr.filled_qty > 0 order by tr.exit_t desc limit 5000) x $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ap\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
