-- The price survey (#/prices): students report what they paid. Safe to run twice.
-- Run after 20261208000000_markets.sql, then `npm run seed` to fill price_units.

-- "Other" markets: reports are stored, never used for prices, and never offered as a market
-- to plan for (the app hides this row).
insert into public.markets (id, name, short_name, sort, fresh_trip_days)
values ('other', 'Other market', 'other market', 99, '{6,3}')
on conflict (id) do nothing;

-- The ways each ingredient is sold, for the survey's unit dropdown. A loose unit (a heap, an
-- olonka) has no fixed amount: the survey asks how many pieces_of are in it, and its amount is
-- that count times the piece's amount.
create table if not exists public.price_units (
  ingredient          text not null,
  unit_label          text not null,
  amount_in_base_unit numeric check (amount_in_base_unit is null or amount_in_base_unit > 0),
  pieces_of           text,
  sort                int not null default 0,
  primary key (ingredient, unit_label),
  check ((amount_in_base_unit is null) <> (pieces_of is null))
);
alter table public.price_units enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.price_units from anon, authenticated;
grant select on public.price_units to anon, authenticated;
drop policy if exists "Anyone can read price units" on public.price_units;
create policy "Anyone can read price units" on public.price_units for select to anon, authenticated using (true);

-- The reports. The public can add them and never read them back.
create table if not exists public.price_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  device_id uuid,                              -- same anonymous id as the events table
  market_id text not null references public.markets(id),
  market_other text check (char_length(market_other) <= 40),
  bought_when text not null check (bought_when in ('today','this_week')),
  ingredient text not null,
  unit_label text not null,
  quantity numeric not null check (quantity > 0 and quantity <= 100),
  pieces_in_unit numeric check (pieces_in_unit > 0 and pieces_in_unit <= 200),
  price_ghs numeric not null check (price_ghs > 0 and price_ghs <= 500),
  price_per_base numeric not null check (price_per_base > 0),   -- computed in the app, recomputed in the view
  flagged boolean not null default false
);
alter table public.price_reports enable row level security;
revoke all on public.price_reports from anon, authenticated;
grant insert (device_id, market_id, market_other, bought_when, ingredient, unit_label, quantity, pieces_in_unit, price_ghs, price_per_base, flagged)
  on public.price_reports to anon, authenticated;
drop policy if exists "anyone can add a report" on public.price_reports;
create policy "anyone can add a report" on public.price_reports for insert to anon, authenticated with check (true);

create index if not exists price_reports_device_created_idx on public.price_reports (device_id, created_at);
create index if not exists price_reports_market_ingredient_idx on public.price_reports (market_id, ingredient, created_at);

-- Abuse limit: at most 40 rows per device per day (Accra calendar day). Counts only that
-- device's rows. Runs as the table owner because the public cannot read price_reports. Rows
-- earlier in the same insert are counted too, so one big request cannot get past it.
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
