-- ChopPlan usage numbers. Run any query on its own in the Supabase SQL editor.
-- Events come from src/lib/track.js and are anonymous: device_id is a random ID per phone or
-- browser (clearing site data gives a new one), and events with no device_id are left out
-- of per-device counts.
-- Weeks start on Monday, Africa/Accra time. Postgres date_trunc('week', …) truncates to Monday.


-- 1. Weekly active devices: how many devices made at least one plan, by week.
select
  date_trunc('week', created_at at time zone 'Africa/Accra')::date as week_starting,
  count(distinct device_id) as devices_that_made_a_plan
from public.events
where name = 'plan_made' and device_id is not null
group by 1
order by 1 desc;


-- 2. Funnel this week: of the devices that opened ChopPlan this week, how many made a plan,
--    then opened the market list, then ticked an item. Each step only counts devices that
--    also did every step before it.
with this_week as (
  select device_id, name
  from public.events
  where device_id is not null
    and created_at at time zone 'Africa/Accra' >= date_trunc('week', now() at time zone 'Africa/Accra')
),
per_device as (
  select
    device_id,
    bool_or(name = 'app_open') as opened,
    bool_or(name = 'plan_made') as made_plan,
    bool_or(name = 'market_list_opened') as opened_list,
    bool_or(name = 'item_ticked') as ticked
  from this_week
  group by device_id
)
select
  count(*) filter (where opened) as app_open,
  count(*) filter (where opened and made_plan) as plan_made,
  count(*) filter (where opened and made_plan and opened_list) as market_list_opened,
  count(*) filter (where opened and made_plan and opened_list and ticked) as item_ticked
from per_device;


-- 3. Comes back next week (the key number): of the devices that made a plan in week N, the
--    share that made a plan again in week N+1. The latest week always shows 0% until the
--    next week has happened, so read the rows before it.
with plan_weeks as (
  select distinct
    device_id,
    date_trunc('week', created_at at time zone 'Africa/Accra')::date as week
  from public.events
  where name = 'plan_made' and device_id is not null
)
select
  this.week as week_starting,
  count(*) as devices_that_planned,
  count(next.device_id) as planned_again_next_week,
  round(100.0 * count(next.device_id) / count(*), 1) as came_back_pct
from plan_weeks this
left join plan_weeks next on next.device_id = this.device_id and next.week = this.week + 7
group by this.week
order by this.week desc;


-- 4. Over-budget rate: the share of plans that came back over budget, by budget band, with a
--    total row (budget_band null). Each plan_over_budget is sent with its plan_made from the
--    same device a moment later, so they are paired within 10 seconds. The band with the
--    most plans is at the top; the one with the highest over_budget_pct is where budgets
--    are most often too low.
with plans as (
  select id, device_id, created_at, props ->> 'budget_band' as budget_band
  from public.events
  where name = 'plan_made' and device_id is not null
),
marked as (
  select
    p.budget_band,
    exists (
      select 1 from public.events o
      where o.name = 'plan_over_budget'
        and o.device_id = p.device_id
        and o.created_at between p.created_at - interval '10 seconds' and p.created_at + interval '10 seconds'
    ) as over_budget
  from plans p
)
select
  budget_band,
  count(*) as plans,
  count(*) filter (where over_budget) as over_budget,
  round(100.0 * count(*) filter (where over_budget) / count(*), 1) as over_budget_pct
from marked
group by rollup (budget_band)
order by budget_band is null, plans desc;

-- 4b. The most common budget band among over-budget plans, and how short they were.
select
  (select mode() within group (order by p.props ->> 'budget_band')
     from public.events p
     where p.name = 'plan_made'
       and exists (
         select 1 from public.events o
         where o.name = 'plan_over_budget' and o.device_id = p.device_id
           and o.created_at between p.created_at - interval '10 seconds' and p.created_at + interval '10 seconds'
       )) as most_common_budget_band_when_over,
  (select mode() within group (order by props ->> 'short_by_band')
     from public.events where name = 'plan_over_budget') as most_common_short_by;


-- 5a. Most opened recipes (meal sheets opened), with the recipe name.
select
  e.props ->> 'recipe_id' as recipe_id,
  r.name,
  count(*) as times_opened
from public.events e
left join public.recipes r on r.id = e.props ->> 'recipe_id'
where e.name = 'recipe_opened'
group by 1, 2
order by times_opened desc
limit 20;

-- 5b. Most swapped meal slots.
select props ->> 'slot' as slot, count(*) as swaps
from public.events
where name = 'swap_used'
group by 1
order by swaps desc;


-- 6. WhatsApp shares of the market list, by week.
select
  date_trunc('week', created_at at time zone 'Africa/Accra')::date as week_starting,
  count(*) as shares,
  count(distinct device_id) as devices
from public.events
where name = 'list_shared_whatsapp'
group by 1
order by 1 desc;
