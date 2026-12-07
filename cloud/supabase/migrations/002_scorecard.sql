-- The scorecard: how each Autopilot trade ended, written down once so the record is kept for good.
-- Run after 001_cloud_autopilot.sql. Safe to run twice.

alter table public.ap_trades
  add column if not exists settled boolean not null default false,   -- true once the ending below is written
  add column if not exists filled_qty numeric,                        -- shares really bought (0 = the order ended without buying)
  add column if not exists buy_price numeric,                         -- the average price paid
  add column if not exists exit_price numeric,                        -- the average price sold at
  add column if not exists exit_t timestamptz,                        -- when the last share was sold (UTC)
  add column if not exists exit_how text,                             -- goal | stop | close (sold before the close or by hand) | none | gone
  add column if not exists pl numeric;                                -- gain or loss in dollars, before the estimate of trading costs
create index if not exists ap_trades_unsettled on public.ap_trades (t) where not settled;

-- Autopilot buys whose ending is not written down yet, oldest first
create or replace function public.ap_trades_open(n int default 25) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
  from (select tr.client_order_id, tr.day, tr.sym, tr.order_id from public.ap_trades tr where not tr.settled order by tr.t limit least(greatest(n, 1), 100)) x $$;

-- write the ending down, once
create or replace function public.ap_trade_settle(r jsonb) returns void language sql set search_path = '' as $$
  update public.ap_trades set settled = true, filled_qty = (r->>'filled_qty')::numeric, buy_price = (r->>'buy_price')::numeric, exit_price = (r->>'exit_price')::numeric,
    exit_t = (r->>'exit_t')::timestamptz, exit_how = r->>'exit_how', pl = (r->>'pl')::numeric
  where client_order_id = r->>'client_order_id' and not settled $$;

-- every finished trade, for the scorecard
create or replace function public.ap_trades_done() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
  from (select tr.client_order_id, tr.day, tr.sym, tr.filled_qty, tr.buy_price, tr.exit_price, tr.exit_t, tr.exit_how, tr.score
        from public.ap_trades tr where tr.settled and tr.filled_qty > 0 order by tr.exit_t desc limit 5000) x $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ap\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
