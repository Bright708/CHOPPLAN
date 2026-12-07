-- Turning price reports into prices. Safe to run twice.
-- Run after 20261209000000_price_survey.sql. Needs the pg_cron extension (Supabase: Database ->
-- Extensions -> pg_cron, or the create extension line below).

-- 1. Medians per market and ingredient, from the last 30 days.
--    Leaves out flagged reports (confirmed outliers) and "Other" markets. The price per base unit
--    is recomputed from the report and price_units where it can be (the app's own number is used
--    only for a unit the table does not know).
--    Private: no grant to the public. src/lib/studentPrices.js does the same in JavaScript for
--    the tests; keep the two in step.
create or replace view public.price_medians as
with recent as (
  select
    r.market_id,
    r.ingredient,
    r.device_id,
    r.created_at,
    coalesce(
      r.price_ghs / nullif(r.quantity * coalesce(u.amount_in_base_unit, r.pieces_in_unit * piece.amount_in_base_unit), 0),
      r.price_per_base
    ) as price_per_base
  from public.price_reports r
  left join public.price_units u on u.ingredient = r.ingredient and u.unit_label = r.unit_label
  left join public.price_units piece on piece.ingredient = r.ingredient and piece.unit_label = u.pieces_of
  where r.created_at >= now() - interval '30 days'
    and not r.flagged
    and r.market_id <> 'other'
)
select
  market_id,
  ingredient,
  percentile_cont(0.5) within group (order by price_per_base) as median_price_per_base,
  count(*) as reports,
  count(distinct device_id) as devices,
  max(created_at) as last_report
from recent
group by market_id, ingredient;

revoke all on public.price_medians from anon, authenticated;

-- 2. Each night: write the medians that at least 3 different devices agree on into prices.
--    Below 3 devices the row keeps its estimate. Never touches a row marked
--    'checked by Bright'.
create or replace function public.apply_student_prices()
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
    price            = round((m.median_price_per_base * p.amount_per_price)::numeric, 2),
    small_unit_price = round((m.median_price_per_base * p.small_unit_amount)::numeric, 2),
    price_status     = format('students (%s reports)', m.reports),
    date_checked     = (m.last_report at time zone 'Africa/Accra')::date
  from public.price_medians m
  where m.market_id = p.market_id
    and m.ingredient = p.ingredient
    and m.devices >= 3
    and lower(coalesce(p.price_status, '')) <> 'checked by bright';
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
--    (Monday to Sunday, Accra time), for the survey's thank-you screen. "Other" is left out.
create or replace view public.price_survey_counts as
select
  m.id as market_id,
  count(r.id)::int as reports_this_week
from public.markets m
left join public.price_reports r
  on r.market_id = m.id
 and r.created_at >= (date_trunc('week', now() at time zone 'Africa/Accra')) at time zone 'Africa/Accra'
where m.id <> 'other'
group by m.id;

revoke all on public.price_survey_counts from anon, authenticated;
grant select on public.price_survey_counts to anon, authenticated;
