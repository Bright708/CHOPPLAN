-- Markets: students pick where they shop, and plans use that market's prices.
-- Safe to run twice.

create table if not exists public.markets (
  id         text primary key,
  name       text not null,           -- "Night market"
  short_name text not null,           -- "night market", used inside sentences
  sort       int  not null default 0,
  -- Trip days for students without a fridge, as ISO weekdays (1 = Monday ... 7 = Sunday). The
  -- first trip also buys the dry food for the whole week; each trip covers fresh food until the
  -- next one.
  fresh_trip_days int[] not null default '{6,3}'
    check (cardinality(fresh_trip_days) between 1 and 7 and fresh_trip_days <@ '{1,2,3,4,5,6,7}'::int[])
);

insert into public.markets (id, name, short_name, sort, fresh_trip_days) values
  ('night_market', 'Night market', 'night market', 1, '{6,2,4}'),  -- Saturday, Tuesday, Thursday evenings
  ('madina',       'Madina market', 'Madina',      2, '{6,3}')     -- Saturday, Wednesday
on conflict (id) do update set
  name = excluded.name, short_name = excluded.short_name, sort = excluded.sort, fresh_trip_days = excluded.fresh_trip_days;

alter table public.markets enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.markets from anon, authenticated;
grant select on public.markets to anon, authenticated;
drop policy if exists "Anyone can read markets" on public.markets;
create policy "Anyone can read markets" on public.markets for select to anon, authenticated using (true);

-- Prices per market. Today's rows are Madina's.
alter table public.prices add column if not exists market_id text not null default 'madina';
alter table public.prices drop constraint if exists prices_market_id_fkey;
alter table public.prices add constraint prices_market_id_fkey foreign key (market_id) references public.markets (id);

-- One row per (ingredient, market). recipe_ingredients pointed at prices(ingredient), which is no
-- longer unique, so that link goes; the seed script's data check (missing-price-row) still makes
-- sure every recipe ingredient has a Madina price row.
alter table public.recipe_ingredients drop constraint if exists recipe_ingredients_ingredient_fkey;
alter table public.prices drop constraint if exists prices_pkey;
alter table public.prices add constraint prices_pkey primary key (ingredient, market_id);
create index if not exists prices_market_idx on public.prices (market_id);

-- The night market starts as a copy of Madina, marked as estimates. The price survey replaces
-- them with student prices (see the price_medians migration). No markup is guessed.
insert into public.prices (
  ingredient, market_id, base_unit, amount_per_price, price, sold_as, date_checked, source,
  price_status, small_unit, small_unit_amount, small_unit_price, keeps_days
)
select
  ingredient, 'night_market', base_unit, amount_per_price, price, sold_as, null, 'Copied from Madina',
  'estimate (copied from Madina)', small_unit, small_unit_amount, small_unit_price, keeps_days
from public.prices
where market_id = 'madina'
on conflict (ingredient, market_id) do nothing;
