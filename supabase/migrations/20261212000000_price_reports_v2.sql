-- The price survey in selling units (#/prices). Safe to run twice, but the first run deletes the
-- reports made with the old gram-based survey (they cannot be converted).
-- Run after 20261211000000_selling_units.sql.

-- 1. Out with the gram-based reports and the views on them (20261213000000 brings the views back).
drop view if exists public.price_survey_counts;
drop view if exists public.price_medians;
do $$
begin
  -- the old table had price_per_base; the new one has price_per_piece
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'price_reports' and column_name = 'price_per_base') then
    drop table public.price_reports;
  end if;
end;
$$;

-- "Other" markets are now a null market_id with a name, not a markets row.
delete from public.markets where id = 'other';

-- 2. The reports. The public can add them and never read them back.
create table if not exists public.price_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  device_id uuid,
  market_id text references public.markets(id),       -- null when "Other"
  market_other text check (char_length(market_other) <= 40),
  bought_when text not null check (bought_when in ('today','this_week')),
  ingredient text not null references public.ingredients(name),
  is_heap boolean not null default false,
  count numeric not null check (count > 0 and count <= 100),        -- pieces in the heap, or how many units bought
  total_ghs numeric not null check (total_ghs > 0 and total_ghs <= 500),
  price_per_piece numeric generated always as (total_ghs / count) stored,
  flagged boolean not null default false
);
alter table public.price_reports enable row level security;
revoke all on public.price_reports from anon, authenticated;
grant insert (device_id, market_id, market_other, bought_when, ingredient, is_heap, count, total_ghs, flagged)
  on public.price_reports to anon, authenticated;
drop policy if exists "anyone can add a report" on public.price_reports;
create policy "anyone can add a report" on public.price_reports for insert to anon, authenticated with check (true);

create index if not exists price_reports_device_created_idx on public.price_reports (device_id, created_at);
create index if not exists price_reports_market_ingredient_idx on public.price_reports (market_id, ingredient, created_at);

-- 3. Abuse limit: at most 40 rows per device per day (Accra calendar day). Runs as the table
--    owner because the public cannot read price_reports. Rows earlier in the same insert are
--    counted too, so one big request cannot get past it. The app also allows one survey per
--    device per market per day.
create or replace function public.price_reports_daily_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  day_start timestamptz := (date_trunc('day', now() at time zone 'Africa/Accra')) at time zone 'Africa/Accra';
begin
  if new.device_id is not null and (
    select count(*) from public.price_reports r
    where r.device_id = new.device_id and r.created_at >= day_start
  ) >= 40 then
    raise exception 'Too many price reports from this device today' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.price_reports_daily_limit() from public, anon, authenticated;

drop trigger if exists price_reports_daily_limit on public.price_reports;
create trigger price_reports_daily_limit
  before insert on public.price_reports
  for each row execute function public.price_reports_daily_limit();
