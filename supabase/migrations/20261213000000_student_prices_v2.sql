-- Turning price reports into prices, in selling units. Safe to run twice.
-- Run after 20261212000000_price_reports_v2.sql. Needs pg_cron (Database -> Extensions), which
-- 20261210000000_student_prices.sql already turned on.

-- 1. Medians per market and ingredient, from the last 30 days, leaving out flagged reports and
--    "Other" markets (market_id null). For heap items, also the median pieces in the heap and
--    the median heap price. Private: no grant to the public; runs with the reader's rights.
--    src/lib/studentPrices.js does the same in JavaScript for the tests; keep the two in step.
drop view if exists public.price_medians;
create view public.price_medians with (security_invoker = true) as
select
  r.market_id,
  r.ingredient,
  (i.buy_one <> i.cook_one) as is_heap,
  percentile_cont(0.5) within group (order by r.price_per_piece) as median_price_per_piece,
  case when i.buy_one <> i.cook_one then percentile_cont(0.5) within group (order by r.count) end as median_count,
  case when i.buy_one <> i.cook_one then percentile_cont(0.5) within group (order by r.total_ghs) end as median_heap_price,
  count(*) as reports,
  count(distinct r.device_id) as devices,
  max(r.created_at) as last_report
from public.price_reports r
join public.ingredients i on i.name = r.ingredient
where r.created_at >= now() - interval '30 days'
  and not r.flagged
  and r.market_id is not null
group by r.market_id, r.ingredient, i.buy_one, i.cook_one;

revoke all on public.price_medians from anon, authenticated;

-- 2. Each night: write the medians that at least 3 different devices agree on into prices.
--      heap items:  price_per_buy_unit = median heap price, per_buy_unit = median pieces (whole)
--      the rest:    price_per_buy_unit = median price per piece
--    status 'students', source 'N reports', checked_on = the last report's day. Below 3 devices
--    the row keeps its estimate. Never touches a row marked 'checked by Bright'.
drop function if exists public.apply_student_prices();
create function public.apply_student_prices()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  update public.prices p
  set
    price_per_buy_unit = round((case when m.is_heap then m.median_heap_price else m.median_price_per_piece end)::numeric, 2),
    per_buy_unit       = case when m.is_heap then greatest(1, round(m.median_count::numeric)) else p.per_buy_unit end,
    status             = 'students',
    source             = m.reports || ' reports',
    checked_on         = (m.last_report at time zone 'Africa/Accra')::date
  from public.price_medians m
  where m.market_id = p.market_id
    and m.ingredient = p.ingredient
    and m.devices >= 3
    and lower(p.status) <> 'checked by bright';
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke all on function public.apply_student_prices() from public, anon, authenticated;

create extension if not exists pg_cron;
-- 02:00 Accra time (GMT, no daylight saving) every night. Re-running replaces the job.
select cron.unschedule(jobid) from cron.job where jobname = 'chopplan-student-prices';
select cron.schedule('chopplan-student-prices', '0 2 * * *', $job$select public.apply_student_prices()$job$);

-- 3. The only thing the public can read about reports: how many each market got this week
--    (Monday to Sunday, Accra time), for the survey's thank-you screen. It counts rows the public
--    cannot read, so it runs with the owner's rights; it shows nothing but these two columns.
drop view if exists public.price_survey_counts;
create view public.price_survey_counts as
select
  m.id as market_id,
  count(r.id)::int as reports_this_week
from public.markets m
left join public.price_reports r
  on r.market_id = m.id
 and r.created_at >= (date_trunc('week', now() at time zone 'Africa/Accra')) at time zone 'Africa/Accra'
group by m.id;

revoke all on public.price_survey_counts from anon, authenticated;
grant select on public.price_survey_counts to anon, authenticated;
