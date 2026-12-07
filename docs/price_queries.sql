-- ChopPlan price survey: queries to run in the Supabase SQL editor, one at a time.
-- Days and weeks are Africa/Accra time (weeks start on Monday).


-- 1. Reports per day, per market: how many lines, from how many phones.
select
  (created_at at time zone 'Africa/Accra')::date as day,
  market_id,
  count(*) as reports,
  count(distinct device_id) as devices,
  count(*) filter (where flagged) as flagged
from public.price_reports
group by 1, 2
order by 1 desc, 2;


-- 2. What I still need prices for: every item at each real market that fewer than 3 different
--    phones have reported in the last 30 days (so the list still uses the estimate), most-needed
--    first (the items most recipes use).
with need as (
  select p.market_id, p.ingredient, p.price_status,
         coalesce(m.devices, 0) as devices, coalesce(m.reports, 0) as reports,
         (select count(*) from public.recipe_ingredients ri where ri.ingredient = p.ingredient) as used_in_recipes
  from public.prices p
  left join public.price_medians m on m.market_id = p.market_id and m.ingredient = p.ingredient
  where p.market_id <> 'other'
)
select market_id, ingredient, devices, 3 - devices as devices_still_needed, reports, price_status, used_in_recipes
from need
where devices < 3
order by market_id, used_in_recipes desc, devices desc, ingredient;


-- 3. Student medians next to the current price, with the change. "price_from_median" is what
--    the nightly job would write; "ready" says whether 3 phones agree yet.
select
  m.market_id,
  m.ingredient,
  m.reports,
  m.devices,
  m.devices >= 3 as ready,
  p.price as current_price,
  p.amount_per_price || ' ' || p.base_unit as current_price_is_for,
  round((m.median_price_per_base * p.amount_per_price)::numeric, 2) as price_from_median,
  round((100 * (m.median_price_per_base * p.amount_per_price - p.price) / nullif(p.price, 0))::numeric, 1) as change_pct,
  p.price_status,
  (m.last_report at time zone 'Africa/Accra')::date as last_report
from public.price_medians m
join public.prices p on p.market_id = m.market_id and p.ingredient = m.ingredient
order by abs(coalesce((m.median_price_per_base * p.amount_per_price - p.price) / nullif(p.price, 0), 0)) desc;


-- 4. Flagged reports to review: students confirmed a price far from what others paid. Compare
--    with the median; if one is right, set flagged = false and the next nightly run uses it.
select
  r.id,
  (r.created_at at time zone 'Africa/Accra')::timestamp(0) as reported_at,
  r.market_id,
  r.market_other,
  r.ingredient,
  r.quantity,
  r.unit_label,
  r.pieces_in_unit,
  r.price_ghs,
  round(r.price_per_base::numeric, 4) as price_per_base,
  round(m.median_price_per_base::numeric, 4) as median_per_base,
  round((r.price_per_base / nullif(m.median_price_per_base, 0))::numeric, 1) as times_the_median
from public.price_reports r
left join public.price_medians m on m.market_id = r.market_id and m.ingredient = r.ingredient
where r.flagged
order by r.created_at desc;
-- To accept one:   update public.price_reports set flagged = false where id = <id>;
-- To lock a price: update public.prices set price = <x>, small_unit_price = <y>, price_status = 'checked by Bright'
--                  where market_id = '<market>' and ingredient = '<ingredient>';


-- 5. Run the nightly update now (it also runs every night at 02:00), and see the job.
-- select public.apply_student_prices();   -- returns how many prices changed
-- select * from cron.job where jobname = 'chopplan-student-prices';
-- select * from cron.job_run_details order by start_time desc limit 5;
