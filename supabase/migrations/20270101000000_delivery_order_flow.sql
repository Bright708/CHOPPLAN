-- Delivery pilot: the order flow. Safe to run twice. Run after 20261231020000_delivery_window.sql.
--   1. Order phone numbers are saved as +233 and 9 digits (was 0 and 9 digits). Orders already
--      made are changed over. (Profiles keep 0 and 9 digits.)
--   2. delivery_info() also says whether this student's delivery fee is waived (no order of
--      theirs has been delivered yet), so the review page can show it before they order.
--   3. place_delivery_order saves the phone as +233.

-- 1. Phone numbers on orders.
alter table public.delivery_orders drop constraint if exists delivery_orders_phone_check;
update public.delivery_orders set phone = '+233' || substr(phone, 2) where phone ~ '^0[0-9]{9}$';
alter table public.delivery_orders add constraint delivery_orders_phone_check check (phone ~ '^\+233[0-9]{9}$');


-- 2. delivery_info(), with fee_waived. (A new column, so it is dropped first.)
drop function if exists public.delivery_info();
create function public.delivery_info()
returns table (momo_number text, momo_name text, delivery_fee numeric, fee_waived boolean, has_access boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return query
  select s.momo_number, s.momo_name, s.delivery_fee,
    -- The same rule place_delivery_order uses.
    not exists (select 1 from public.delivery_orders o where o.user_id = auth.uid() and o.status = 'delivered'),
    exists (select 1 from public.delivery_access a where a.user_id = auth.uid())
  from public.delivery_settings s where s.id;
end;
$$;
revoke execute on function public.delivery_info() from public, anon;
grant execute on function public.delivery_info() to authenticated;


-- 3. place_delivery_order, as before except the phone.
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

  -- Details. The phone is saved as +233 and 9 digits; 024..., 233... and +233... are all fine.
  if phone_t ~ '^0[0-9]{9}$' then phone_t := '+233' || substr(phone_t, 2);
  elsif phone_t ~ '^233[0-9]{9}$' then phone_t := '+' || phone_t;
  end if;
  if char_length(hall_t) not between 1 and 60 or char_length(room_t) not between 1 and 20
     or phone_t !~ '^\+233[0-9]{9}$' or slot is null or slot not in ('12-3', '3-6') then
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
