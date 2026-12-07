-- Selling units: no more grams, kilograms, millilitres or litres. Safe to run twice.
--
-- Every ingredient has a cooking unit (recipes: a tomato, a cup of rice) and a buying unit (the
-- market list and prices: a heap of tomatoes, a cup of rice). per_buy_unit is how many cooking
-- units one buying unit holds (5 tomatoes in a heap; 1 when the two units are the same).
--
-- Run after 20261210000000_student_prices.sql, then straight away `npm run seed` (it refills
-- ingredients, prices and recipe_ingredients), then deploy the app that reads these columns.
-- Between this migration and the seed, the app has no prices to plan with.

-- 1. The old student-price job worked in grams: stop it. 20261213000000_student_prices_v2.sql
--    brings it back for selling units.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'chopplan-student-prices';
  end if;
end;
$$;
drop function if exists public.apply_student_prices();
drop view if exists public.price_medians;
drop table if exists public.price_units;

-- 2. The ingredient list: units, heap size, how long it keeps, and its stall.
create table if not exists public.ingredients (
  name         text primary key,
  cook_one     text not null,   -- "tomato", "cup of rice"
  cook_many    text not null,   -- "tomatoes", "cups of rice"
  buy_one      text not null,   -- "heap of tomatoes", "cup of rice"
  buy_many     text not null,   -- "heaps of tomatoes", "cups of rice"
  per_buy_unit numeric not null default 1 check (per_buy_unit > 0),
  keeps_days   int null check (keeps_days is null or keeps_days >= 0),
  stall        text not null default 'Grains stall'
);
alter table public.ingredients enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.ingredients from anon, authenticated;
grant select on public.ingredients to anon, authenticated;
drop policy if exists "Anyone can read ingredients" on public.ingredients;
create policy "Anyone can read ingredients" on public.ingredients for select to anon, authenticated using (true);

-- 3. Prices per market, per buying unit. The old rows were per kg or litre and cannot be
--    converted here: they are cleared, and `npm run seed` writes the new ones.
delete from public.recipe_ingredients;
delete from public.prices;

alter table public.prices
  drop column if exists base_unit,
  drop column if exists amount_per_price,
  drop column if exists price,
  drop column if exists sold_as,
  drop column if exists date_checked,
  drop column if exists price_status,
  drop column if exists small_unit,
  drop column if exists small_unit_amount,
  drop column if exists small_unit_price,
  drop column if exists keeps_days;
alter table public.prices
  add column if not exists price_per_buy_unit numeric null check (price_per_buy_unit is null or price_per_buy_unit >= 0),
  -- heap sizes differ between markets: this market's, or null for the ingredient's own
  add column if not exists per_buy_unit numeric null check (per_buy_unit is null or per_buy_unit > 0),
  -- 'estimate', 'missing' (no price yet: the app uses Madina's), 'students', 'checked by Bright'
  add column if not exists status text not null default 'missing',
  add column if not exists source text,
  add column if not exists checked_on date null;
alter table public.prices alter column market_id drop default;

alter table public.prices drop constraint if exists prices_ingredient_fkey;
alter table public.prices
  add constraint prices_ingredient_fkey foreign key (ingredient) references public.ingredients (name) on update cascade;

-- 4. Recipe amounts, in the ingredient's cooking unit (jollof: 1.25 tomatoes, 0.5 cup of rice).
alter table public.recipe_ingredients
  drop column if exists qty_per_serving,
  drop column if exists unit;
alter table public.recipe_ingredients
  add column if not exists amount numeric not null check (amount > 0);
alter table public.recipe_ingredients drop constraint if exists recipe_ingredients_ingredient_fkey;
alter table public.recipe_ingredients
  add constraint recipe_ingredients_ingredient_fkey foreign key (ingredient) references public.ingredients (name) on update cascade;

-- 5. Market names as they read in a sentence ("Prices added at the night market this week").
update public.markets set short_name = 'the night market' where id = 'night_market';
update public.markets set short_name = 'Madina' where id = 'madina';

-- Check: every table the app reads, with the anon role's rights (all should be SELECT only).
-- select table_name, privilege_type from information_schema.role_table_grants
-- where grantee = 'anon' and table_schema = 'public' order by 1, 2;
