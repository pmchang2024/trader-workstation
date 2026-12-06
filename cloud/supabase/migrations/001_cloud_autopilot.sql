-- Cloud Autopilot: where it keeps its state, and the schedule that wakes it every 30 seconds.
-- Nothing here is readable from a browser or phone: every table has row-level security on with no policies, and the
-- functions can only be run by the server role. The phone page talks to the Edge Function, which checks your login.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- one row: is Autopilot on, its Rules, and what it last saw
create table if not exists public.ap_state (
  id int primary key default 1 check (id = 1),
  mode text not null default 'off' check (mode in ('off', 'on', 'paused')),
  estop boolean not null default false,          -- the emergency stop: while true, Autopilot cannot be started
  cfg jsonb not null default '{}'::jsonb,        -- the Rules (limits and hours); empty means the defaults
  min_score int not null default 70,
  next_check timestamptz,                        -- "do not wake before this" (set while the market is closed)
  last_tick timestamptz,
  tick_lock timestamptz,                         -- set while a check is running, so two never overlap
  mem jsonb not null default '{}'::jsonb,        -- status line, what it is watching, what it has already announced
  updated_at timestamptz not null default now()
);
insert into public.ap_state (id) values (1) on conflict do nothing;

-- the activity list (times are UTC)
create table if not exists public.ap_events (
  id bigint generated always as identity primary key,
  t timestamptz not null default now(), kind text not null, body text not null, sym text, qty numeric
);
create index if not exists ap_events_t on public.ap_events (t desc);

-- a note for every Autopilot buy, keyed by the order's fixed name (twsauto-YYYYMMDD-SYMBOL)
create table if not exists public.ap_trades (
  client_order_id text primary key, day date not null, sym text not null, qty numeric not null,
  entry numeric, stop numeric, target numeric, max_loss numeric, score numeric, order_id text, t timestamptz not null default now()
);
create index if not exists ap_trades_day on public.ap_trades (day);

-- private settings: the schedule's own token, the function address, and the one user who may use the phone page
create table if not exists public.ap_private (
  id int primary key default 1 check (id = 1),
  cron_token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  fn_url text, owner_id uuid
);
insert into public.ap_private (id) values (1) on conflict do nothing;
-- After running this file, set the two blanks (see cloud/README.md):
--   update public.ap_private set fn_url = 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/autopilot' where id = 1;
--   update public.ap_private set owner_id = (select id from auth.users where email = 'YOUR-EMAIL') where id = 1;

alter table public.ap_state enable row level security;
alter table public.ap_events enable row level security;
alter table public.ap_trades enable row level security;
alter table public.ap_private enable row level security;
revoke all on public.ap_state, public.ap_events, public.ap_trades, public.ap_private from anon, authenticated;

-- ---------- what the Edge Function calls ----------
create or replace function public.ap_get_state() returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(s) from public.ap_state s where s.id = 1 $$;

create or replace function public.ap_claim() returns boolean language sql set search_path = '' as $$
  with u as (update public.ap_state set tick_lock = now() where id = 1 and (tick_lock is null or tick_lock < now() - interval '55 seconds') returning 1)
  select exists (select 1 from u) $$;

-- change only the fields that are sent; "mem" is merged key by key
create or replace function public.ap_patch(p jsonb) returns void language sql set search_path = '' as $$
  update public.ap_state set
    mode = coalesce(p->>'mode', mode),
    estop = coalesce((p->>'estop')::boolean, estop),
    cfg = case when jsonb_typeof(p->'cfg') = 'object' then p->'cfg' else cfg end,
    min_score = coalesce((p->>'min_score')::int, min_score),
    next_check = case when p ? 'next_check' then (p->>'next_check')::timestamptz else next_check end,
    last_tick = case when p ? 'last_tick' then (p->>'last_tick')::timestamptz else last_tick end,
    tick_lock = case when p ? 'tick_lock' then (p->>'tick_lock')::timestamptz else tick_lock end,
    mem = case when jsonb_typeof(p->'mem') = 'object' then mem || (p->'mem') else mem end,
    updated_at = now()
  where id = 1 $$;

create or replace function public.ap_event(k text, b text, s text default null, q numeric default null) returns void language sql set search_path = '' as $$
  insert into public.ap_events (kind, body, sym, qty) values (k, b, s, q) $$;

create or replace function public.ap_recent_events(n int default 40) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id desc), '[]'::jsonb)
  from (select id, t, kind, body, sym, qty from public.ap_events order by id desc limit least(greatest(n, 1), 200)) e $$;

create or replace function public.ap_trades_for(d date) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(tr)), '[]'::jsonb) from public.ap_trades tr where tr.day = d $$;   -- "tr", not "t": the table has a column called t

create or replace function public.ap_trade_save(r jsonb) returns void language sql set search_path = '' as $$
  insert into public.ap_trades (client_order_id, day, sym, qty, entry, stop, target, max_loss, score, order_id)
  values (r->>'client_order_id', (r->>'day')::date, r->>'sym', (r->>'qty')::numeric, (r->>'entry')::numeric, (r->>'stop')::numeric, (r->>'target')::numeric,
          (r->>'max_loss')::numeric, (r->>'score')::numeric, r->>'order_id')
  on conflict (client_order_id) do nothing $$;

create or replace function public.ap_owner() returns uuid language sql stable set search_path = '' as $$
  select owner_id from public.ap_private where id = 1 $$;

create or replace function public.ap_cron_token() returns text language sql stable set search_path = '' as $$
  select cron_token from public.ap_private where id = 1 $$;

-- ---------- the schedule ----------
-- Wakes the Edge Function, but only while Autopilot is on or paused and not asleep until the market opens.
create or replace function public.ap_fire() returns void language plpgsql set search_path = '' as $$
declare s public.ap_state%rowtype; pv public.ap_private%rowtype;
begin
  select * into s from public.ap_state where id = 1;
  select * into pv from public.ap_private where id = 1;
  if s.mode = 'off' or pv.fn_url is null then return; end if;
  if s.next_check is not null and now() < s.next_check then return; end if;
  perform net.http_post(url := pv.fn_url || '/tick', body := '{}'::jsonb, timeout_milliseconds := 30000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ap-cron', pv.cron_token));
end $$;

create or replace function public.ap_tidy() returns void language plpgsql set search_path = '' as $$
begin
  delete from public.ap_events where t < now() - interval '60 days';
  delete from cron.job_run_details where end_time < now() - interval '2 days';
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ap\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

select cron.schedule('ap-tick', '30 seconds', 'select public.ap_fire()');
select cron.schedule('ap-tidy', '17 7 * * *', 'select public.ap_tidy()');
