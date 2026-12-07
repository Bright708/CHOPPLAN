-- ChopPlan price survey: queries to run in the Supabase SQL editor, one at a time.
-- Days and weeks are Africa/Accra time (weeks start on Monday). Prices are per buying unit
-- (a heap, a cup, an egg); price_per_piece is per cooking unit (a tomato, a cup of rice).


-- 1. Reports per day, per market: how many lines, from how many phones.
select
  (created_at at time zone 'Africa/Accra')::date as day,
  coalesce(market_id, 'other: ' || market_other) as market,
  count(*) as reports,
  count(distinct device_id) as devices,
  count(*) filter (where flagged) as flagged
from public.price_reports
group by 1, 2
order by 1 desc, 2;


-- 2. What I still need: every item at each market that fewer than 3 different phones have
--    reported in the last 30 days (so the list still uses the estimate), most-used first.
with need as (
  select p.market_id, p.ingredient, p.status,
         coalesce(m.devices, 0) as devices, coalesce(m.reports, 0) as reports,
         (select count(*) from public.recipe_ingredients ri where ri.ingredient = p.ingredient) as used_in_recipes
  from public.prices p
  left join public.price_medians m on m.market_id = p.market_id and m.ingredient = p.ingredient
)
select market_id, ingredient, devices, 3 - devices as devices_still_needed, reports, status, used_in_recipes
from need
where devices < 3
order by market_id, used_in_recipes desc, devices desc, ingredient;


-- 3. Student medians next to the current prices, with the change. "new_price" and
--    "new_heap_size" are what the nightly job writes; "ready" says whether 3 phones agree yet.
select
  m.market_id,
  m.ingredient,
  m.reports,
  m.devices,
  m.devices >= 3 as ready,
  p.price_per_buy_unit as current_price,
  coalesce(p.per_buy_unit, i.per_buy_unit) as current_heap_size,
  i.buy_one as price_is_for_one,
  round((case when m.is_heap then m.median_heap_price else m.median_price_per_piece end)::numeric, 2) as new_price,
  case when m.is_heap then greatest(1, round(m.median_count::numeric)) end as new_heap_size,
  round((100 * ((case when m.is_heap then m.median_heap_price else m.median_price_per_piece end) - p.price_per_buy_unit)
    / nullif(p.price_per_buy_unit, 0))::numeric, 1) as change_pct,
  p.status,
  (m.last_report at time zone 'Africa/Accra')::date as last_report
from public.price_medians m
join public.prices p on p.market_id = m.market_id and p.ingredient = m.ingredient
join public.ingredients i on i.name = m.ingredient
order by abs(coalesce(((case when m.is_heap then m.median_heap_price else m.median_price_per_piece end) - p.price_per_buy_unit)
  / nullif(p.price_per_buy_unit, 0), 0)) desc;


-- 4. Flagged reports to review: students confirmed a price far from what others paid. Compare
--    with the median; if one is right, set flagged = false and the next nightly run uses it.
select
  r.id,
  (r.created_at at time zone 'Africa/Accra')::timestamp(0) as reported_at,
  coalesce(r.market_id, 'other: ' || r.market_other) as market,
  r.ingredient,
  r.is_heap,
  r.count,
  r.total_ghs,
  round(r.price_per_piece::numeric, 2) as price_per_piece,
  round(m.median_price_per_piece::numeric, 2) as median_per_piece,
  round((r.price_per_piece / nullif(m.median_price_per_piece, 0))::numeric, 1) as times_the_median
from public.price_reports r
left join public.price_medians m on m.market_id = r.market_id and m.ingredient = r.ingredient
where r.flagged
order by r.created_at desc;
-- To accept one:   update public.price_reports set flagged = false where id = <id>;
-- To lock a price: add it to data/checked_prices.csv and run `npm run seed`, or
--   update public.prices set price_per_buy_unit = <GH¢ for one>, per_buy_unit = <pieces>,
--     status = 'checked by Bright', source = 'Checked by Bright', checked_on = current_date
--   where market_id = '<market>' and ingredient = '<ingredient>';


-- 5. Run the nightly update now (it also runs every night at 02:00), and see the job.
-- select public.apply_student_prices();   -- returns how many prices changed
-- select * from cron.job where jobname = 'chopplan-student-prices';
-- select * from cron.job_run_details order by start_time desc limit 5;
