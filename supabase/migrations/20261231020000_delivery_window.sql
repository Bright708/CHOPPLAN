-- Delivery pilot: the weekly ordering window and the waitlist. Safe to run twice.
-- Run after 20261231010000_delivery_pilot.sql. It replaces that file's delivery_window() and
-- delivery_info(), and makes place_delivery_order use the new window.
--
-- The rules, all in Accra time (GMT all year, no daylight saving):
--   Ordering is open from Friday 00:00 to Saturday 23:59, for the Sunday that follows.
--   On any other day it is closed ('not_yet'). From Sunday 00:00 the next window is for the
--   Sunday a week later.
--   delivery_settings.force_open opens it at any time (for testing).
--   delivery_settings.paused closes it at any time (wins over force_open).
--   The week is full once orders_per_week orders that aren't cancelled exist for that Sunday.
--
-- The app and place_delivery_order both ask delivery_window(), and it reads the database clock,
-- never the phone's, so the screen and the server always agree.


-- 1. All the window logic, for any moment. The app calls delivery_window() below, which is
--    this at now(). Not callable by students (they can't ask about another time); the tests in
--    supabase/tests/delivery_window_test.sql call it directly.
create or replace function public.delivery_window_at(at_time timestamptz)
returns table (
  is_open boolean,
  reason text,             -- 'open' | 'not_yet' | 'full' | 'paused'
  delivery_sunday date,    -- the Sunday the current (or next) window delivers on
  spots_left int,
  spots_total int,         -- orders_per_week
  opens_at timestamptz,    -- Friday 00:00 Accra before delivery_sunday
  closes_at timestamptz    -- Saturday 23:59:59 Accra before delivery_sunday
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (at_time at time zone 'Africa/Accra')::date;
  dow int := extract(isodow from today)::int; -- Monday 1 ... Sunday 7
  sunday date;
  s public.delivery_settings;
  taken int;
  why text;
begin
  -- Monday to Saturday: this coming Sunday. Sunday: the next one.
  sunday := today + (7 - dow) + case when dow = 7 then 7 else 0 end;

  select * into s from public.delivery_settings where id;
  select count(*)::int into taken
  from public.delivery_orders o
  where o.delivery_sunday = sunday and o.status <> 'cancelled';

  why := case
    when s.paused then 'paused'
    when not (dow in (5, 6) or s.force_open) then 'not_yet'
    when taken >= s.orders_per_week then 'full'
    else 'open'
  end;

  return query select
    why = 'open',
    why,
    sunday,
    greatest(0, s.orders_per_week - taken),
    s.orders_per_week,
    (sunday - 2)::timestamp at time zone 'Africa/Accra',
    (sunday::timestamp - interval '1 second') at time zone 'Africa/Accra';
end;
$$;
revoke execute on function public.delivery_window_at(timestamptz) from public, anon, authenticated;


-- 2. What the app calls: the window right now. (The old version took a time and returned
--    different columns, so it is dropped first.)
drop function if exists public.delivery_window(timestamptz);
drop function if exists public.delivery_window();
create function public.delivery_window()
returns table (
  is_open boolean, reason text, delivery_sunday date,
  spots_left int, spots_total int, opens_at timestamptz, closes_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return query select * from public.delivery_window_at(now());
end;
$$;
revoke execute on function public.delivery_window() from public, anon;
grant execute on function public.delivery_window() to authenticated;


-- 3. delivery_info() now gives only the MoMo details, the fee and access. Open, Sunday and
--    spots come from delivery_window().
drop function if exists public.delivery_info();
create function public.delivery_info()
returns table (momo_number text, momo_name text, delivery_fee numeric, has_access boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return query
  select s.momo_number, s.momo_name, s.delivery_fee,
    exists (select 1 from public.delivery_access a where a.user_id = auth.uid())
  from public.delivery_settings s where s.id;
end;
$$;
revoke execute on function public.delivery_info() from public, anon;
grant execute on function public.delivery_info() to authenticated;


-- 4. The waitlist: "Tell me next week" when a week is full. week is the Sunday they want to
--    hear about (the full Sunday plus 7 days).
create table if not exists public.delivery_waitlist (
  user_id uuid not null references auth.users (id) on delete cascade,
  week date not null check (extract(isodow from week) = 7),
  created_at timestamptz not null default now(),
  primary key (user_id, week)
);
create index if not exists delivery_waitlist_by_week on public.delivery_waitlist (week);

alter table public.delivery_waitlist enable row level security;
revoke all on public.delivery_waitlist from anon, authenticated;
grant select, delete on public.delivery_waitlist to authenticated;

-- Students read their own rows; admins read and remove any. Rows are only added by
-- join_delivery_waitlist().
drop policy if exists "Read own waitlist" on public.delivery_waitlist;
create policy "Read own waitlist" on public.delivery_waitlist
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "Admins remove waitlist" on public.delivery_waitlist;
create policy "Admins remove waitlist" on public.delivery_waitlist
  for delete to authenticated using ((select public.is_admin()));

-- Joining again is fine: it returns the row already there.
create or replace function public.join_delivery_waitlist()
returns public.delivery_waitlist
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  w record;
  joined public.delivery_waitlist;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.delivery_access a where a.user_id = uid) then
    raise exception 'no_access';
  end if;
  select * into w from public.delivery_window_at(now());
  insert into public.delivery_waitlist (user_id, week) values (uid, w.delivery_sunday + 7)
  on conflict (user_id, week) do nothing;
  select * into joined from public.delivery_waitlist l where l.user_id = uid and l.week = w.delivery_sunday + 7;
  return joined;
end;
$$;
revoke execute on function public.join_delivery_waitlist() from public, anon;
grant execute on function public.join_delivery_waitlist() to authenticated;


-- 5. place_delivery_order, as before, but asking delivery_window() whether it may take the
--    order. Errors: 'closed' (not_yet or paused), 'full'.
create or replace function public.place_delivery_order(items jsonb, hall text, room text, phone text, slot text)
returns public.delivery_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  w record;
  s public.delivery_settings;
  e jsonb;
  clean jsonb := '[]'::jsonb;
  food numeric := 0;
  included_count int := 0;
  waived boolean;
  fee numeric;
  hall_t text := btrim(coalesce(hall, ''));
  room_t text := btrim(coalesce(room, ''));
  phone_t text := regexp_replace(coalesce(phone, ''), '[\s\-().]', '', 'g');
  placed public.delivery_orders;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.delivery_access a where a.user_id = uid) then
    raise exception 'no_access';
  end if;

  -- Details.
  if phone_t ~ '^\+?233[0-9]{9}$' then phone_t := '0' || regexp_replace(phone_t, '^\+?233', ''); end if;
  if char_length(hall_t) not between 1 and 60 or char_length(room_t) not between 1 and 20
     or phone_t !~ '^0[0-9]{9}$' or slot is null or slot not in ('12-3', '3-6') then
    raise exception 'bad_details';
  end if;

  -- Items: 1 to 80 lines, each {name, unit, quantity, est_price, included}. Only those keys
  -- are kept.
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) not between 1 and 80 then
    raise exception 'bad_items';
  end if;
  for e in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'name') <> 'string' or char_length(btrim(e ->> 'name')) not between 1 and 80
       or coalesce(jsonb_typeof(e -> 'unit'), 'null') not in ('string', 'null') or char_length(coalesce(e ->> 'unit', '')) > 60
       or jsonb_typeof(e -> 'quantity') <> 'number' or (e ->> 'quantity')::numeric <= 0 or (e ->> 'quantity')::numeric > 100
       or jsonb_typeof(e -> 'est_price') <> 'number' or (e ->> 'est_price')::numeric < 0 or (e ->> 'est_price')::numeric > 500
       or jsonb_typeof(e -> 'included') <> 'boolean' then
      raise exception 'bad_items';
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object(
      'name', btrim(e ->> 'name'),
      'unit', nullif(btrim(coalesce(e ->> 'unit', '')), ''),
      'quantity', (e ->> 'quantity')::numeric,
      'est_price', round((e ->> 'est_price')::numeric, 2),
      'included', (e ->> 'included')::boolean
    ));
    if (e ->> 'included')::boolean then
      food := food + round((e ->> 'est_price')::numeric, 2);
      included_count := included_count + 1;
    end if;
  end loop;
  if included_count = 0 then raise exception 'bad_items'; end if;

  -- The same answer the screen shows.
  select * into w from public.delivery_window();
  if w.reason in ('not_yet', 'paused') then raise exception 'closed'; end if;
  if w.reason = 'full' then raise exception 'full'; end if;

  -- One order at a time per Sunday, so two students can't both take the last spot.
  perform pg_advisory_xact_lock(hashtext('delivery_orders:' || w.delivery_sunday::text));

  select * into s from public.delivery_settings where id;
  if exists (
    select 1 from public.delivery_orders o
    where o.user_id = uid and o.delivery_sunday = w.delivery_sunday and o.status <> 'cancelled'
  ) then
    raise exception 'already_ordered';
  end if;
  -- Counted again now that we hold the lock.
  if (select count(*) from public.delivery_orders o
      where o.delivery_sunday = w.delivery_sunday and o.status <> 'cancelled') >= s.orders_per_week then
    raise exception 'full';
  end if;

  -- The fee is waived until the student has had an order delivered.
  waived := not exists (select 1 from public.delivery_orders o where o.user_id = uid and o.status = 'delivered');
  fee := s.delivery_fee;

  insert into public.delivery_orders (
    user_id, delivery_sunday, items, est_food_total, delivery_fee, fee_waived, amount_due,
    hall, room, phone, slot
  ) values (
    uid, w.delivery_sunday, clean, round(food, 2), fee, waived, round(food + case when waived then 0 else fee end, 2),
    hall_t, room_t, phone_t, slot
  )
  returning * into placed;
  return placed;
end;
$$;
revoke execute on function public.place_delivery_order(jsonb, text, text, text, text) from public, anon;
grant execute on function public.place_delivery_order(jsonb, text, text, text, text) to authenticated;
