-- Bought meals, estimated-price status, student units and shelf life.
-- Safe to run on a database made with the first migration, and safe to run twice.

alter table public.recipes
  add column if not exists get_it        text not null default 'cook',
  add column if not exists price_outside numeric null;

alter table public.prices
  add column if not exists price_status      text,
  add column if not exists small_unit        text,
  add column if not exists small_unit_amount numeric,
  add column if not exists small_unit_price  numeric null,
  add column if not exists keeps_days        int null;

alter table public.recipes drop constraint if exists recipes_get_it_check;
alter table public.recipes add constraint recipes_get_it_check check (get_it in ('cook', 'buy'));
alter table public.recipes drop constraint if exists recipes_price_outside_check;
alter table public.recipes add constraint recipes_price_outside_check check (price_outside is null or price_outside >= 0);

alter table public.prices drop constraint if exists prices_small_unit_amount_check;
alter table public.prices add constraint prices_small_unit_amount_check check (small_unit_amount is null or small_unit_amount > 0);
alter table public.prices drop constraint if exists prices_small_unit_price_check;
alter table public.prices add constraint prices_small_unit_price_check check (small_unit_price is null or small_unit_price >= 0);
alter table public.prices drop constraint if exists prices_keeps_days_check;
alter table public.prices add constraint prices_keeps_days_check check (keeps_days is null or keeps_days >= 0);
