-- Delivery pilot: settings, pilot codes, access and orders. Safe to run twice.
-- Run after 20261231000000_profiles.sql (uses profiles.is_admin).
--
-- Students never write these tables directly. They go through four functions:
--   redeem_pilot_code, place_delivery_order, mark_payment_sent, cancel_my_order
-- plus delivery_info() to read the MoMo details, the fee and whether ordering is open.
-- Errors come back as the exception message: 'not_signed_in', 'invalid_code', 'code_full',
-- 'no_access', 'closed', 'full', 'already_ordered', 'bad_items', 'bad_details', 'not_found',
-- 'wrong_status'.

-- 0. Is the person asking an admin? Used by the policies below.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;


-- 1. Settings: exactly one row.
create table if not exists public.delivery_settings (
  id boolean primary key default true check (id),
  orders_per_week int not null default 5 check (orders_per_week >= 0),
  delivery_fee numeric(10, 2) not null default 10 check (delivery_fee >= 0),
  momo_number text,
  momo_name text,
  force_open boolean not null default false, -- open ordering outside Friday and Saturday, for testing
  paused boolean not null default false,     -- close ordering early (wins over force_open)
  updated_at timestamptz not null default now()
);
insert into public.delivery_settings (id) values (true) on conflict (id) do nothing;


-- 2. Pilot codes, stored in capitals. max_uses null means no limit.
create table if not exists public.pilot_codes (
  code text primary key check (code = upper(btrim(code)) and char_length(code) between 3 and 30),
  max_uses int check (max_uses is null or max_uses >= 0),
  uses int not null default 0 check (uses >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Admins can type codes in any case; they are saved in capitals.
create or replace function public.pilot_codes_upper()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.code := upper(btrim(new.code));
  return new;
end;
$$;
drop trigger if exists pilot_codes_upper on public.pilot_codes;
create trigger pilot_codes_upper
  before insert or update of code on public.pilot_codes
  for each row execute function public.pilot_codes_upper();


-- 3. Who may order: one row per user, made by redeem_pilot_code.
create table if not exists public.delivery_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code text not null references public.pilot_codes (code) on update cascade,
  granted_at timestamptz not null default now()
);


-- 4. Orders.
create sequence if not exists public.delivery_order_number;

-- CP-0001, CP-0002 ... CP-9999, then CP-10000 and on (never cut short).
create or replace function public.next_order_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n bigint := nextval('public.delivery_order_number');
begin
  return 'CP-' || lpad(n::text, greatest(4, char_length(n::text)), '0');
end;
$$;
revoke execute on function public.next_order_code() from public, anon, authenticated;

create table if not exists public.delivery_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique default public.next_order_code(),
  user_id uuid not null references auth.users (id) on delete cascade,
  delivery_sunday date not null check (extract(isodow from delivery_sunday) = 7),
  status text not null default 'awaiting_payment' check (status in (
    'awaiting_payment', 'payment_sent', 'paid', 'shopping', 'on_the_way', 'delivered', 'cancelled'
  )),
  -- A copy of the market list at order time: [{name, unit, quantity, est_price, included}].
  -- est_price is the estimated cost of that line (the whole quantity), in cedis.
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  est_food_total numeric(10, 2) not null check (est_food_total >= 0),
  delivery_fee numeric(10, 2) not null check (delivery_fee >= 0),
  fee_waived boolean not null default false,
  amount_due numeric(10, 2) not null check (amount_due >= 0),
  hall text not null check (char_length(hall) between 1 and 60),
  room text not null check (char_length(room) between 1 and 20),
  phone text not null check (phone ~ '^0[0-9]{9}$'),
  slot text not null check (slot in ('12-3', '3-6')),
  actual_spend numeric(10, 2) check (actual_spend is null or actual_spend >= 0),
  change_due numeric(10, 2),
  change_sent boolean not null default false,
  paid_at timestamptz,
  payment_sent_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);

-- One live order per student per Sunday (a cancelled one does not count).
create unique index if not exists delivery_orders_one_per_week
  on public.delivery_orders (user_id, delivery_sunday)
  where status <> 'cancelled';
create index if not exists delivery_orders_by_sunday on public.delivery_orders (delivery_sunday, status);

-- When an admin moves an order to 'paid' or 'delivered', note the time (unless they set it).
create or replace function public.delivery_orders_times()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
    if new.status = 'delivered' and new.delivered_at is null then new.delivered_at := now(); end if;
  end if;
  return new;
end;
$$;
drop trigger if exists delivery_orders_times on public.delivery_orders;
create trigger delivery_orders_times
  before update on public.delivery_orders
  for each row execute function public.delivery_orders_times();


-- 5. Access rules. Signed-out visitors see nothing. Students write nothing directly.
alter table public.delivery_settings enable row level security;
alter table public.pilot_codes enable row level security;
alter table public.delivery_access enable row level security;
alter table public.delivery_orders enable row level security;

revoke all on public.delivery_settings, public.pilot_codes, public.delivery_access, public.delivery_orders from anon, authenticated;
revoke all on sequence public.delivery_order_number from anon, authenticated;

-- The policies decide who; these grants only say what a signed-in key could ever do.
grant select, update on public.delivery_settings to authenticated;
grant select, insert, update, delete on public.pilot_codes to authenticated;
grant select, insert, delete on public.delivery_access to authenticated;
grant select, update on public.delivery_orders to authenticated;

-- settings: admins read and change the row. Students read the MoMo details and fee through
-- delivery_info() below, so they never see the limits or switches.
drop policy if exists "Admins read delivery settings" on public.delivery_settings;
create policy "Admins read delivery settings" on public.delivery_settings
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "Admins change delivery settings" on public.delivery_settings;
create policy "Admins change delivery settings" on public.delivery_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- pilot codes: admins only.
drop policy if exists "Admins manage pilot codes" on public.pilot_codes;
create policy "Admins manage pilot codes" on public.pilot_codes
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- access: students read their own row; admins read all, and can add or remove someone by hand.
drop policy if exists "Read own delivery access" on public.delivery_access;
create policy "Read own delivery access" on public.delivery_access
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "Admins add delivery access" on public.delivery_access;
create policy "Admins add delivery access" on public.delivery_access
  for insert to authenticated with check ((select public.is_admin()));
drop policy if exists "Admins remove delivery access" on public.delivery_access;
create policy "Admins remove delivery access" on public.delivery_access
  for delete to authenticated using ((select public.is_admin()));

-- orders: students read their own; admins read and update all. No insert or delete policy:
-- orders are only made by place_delivery_order.
drop policy if exists "Read own delivery orders" on public.delivery_orders;
create policy "Read own delivery orders" on public.delivery_orders
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "Admins update delivery orders" on public.delivery_orders;
create policy "Admins update delivery orders" on public.delivery_orders
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));


-- 6. When ordering is open, and for which Sunday. Times are Accra time (GMT all year).
--    Open on Friday and Saturday for the Sunday that follows; force_open opens it any day;
--    paused closes it, even when forced. On a Sunday the order is for the next Sunday.
create or replace function public.delivery_window(at_time timestamptz default now())
returns table (open boolean, delivery_sunday date)
language sql
stable
security definer
set search_path = ''
as $$
  with d as (select (at_time at time zone 'Africa/Accra')::date as today),
       s as (select * from public.delivery_settings where id)
  select
    (not s.paused) and (s.force_open or extract(isodow from d.today) in (5, 6)),
    d.today + (7 - extract(isodow from d.today)::int) + (case when extract(isodow from d.today) = 7 then 7 else 0 end)
  from d, s;
$$;
revoke execute on function public.delivery_window(timestamptz) from public, anon;
grant execute on function public.delivery_window(timestamptz) to authenticated;

-- What a signed-in student may read about delivery: the MoMo details, the fee, whether ordering
-- is open, for which Sunday, how many spots are left, and whether they have access.
create or replace function public.delivery_info()
returns table (
  momo_number text, momo_name text, delivery_fee numeric,
  open boolean, delivery_sunday date, spots_left int, has_access boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w record;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into w from public.delivery_window();
  return query
  select s.momo_number, s.momo_name, s.delivery_fee, w.open, w.delivery_sunday,
    greatest(0, s.orders_per_week - (
      select count(*)::int from public.delivery_orders o
      where o.delivery_sunday = w.delivery_sunday and o.status <> 'cancelled'
    )),
    exists (select 1 from public.delivery_access a where a.user_id = auth.uid())
  from public.delivery_settings s where s.id;
end;
$$;
revoke execute on function public.delivery_info() from public, anon;
grant execute on function public.delivery_info() to authenticated;


-- 7. redeem_pilot_code: give the signed-in user delivery access. Redeeming again is fine and
--    does not use the code up twice.
create or replace function public.redeem_pilot_code(code text)
returns public.delivery_access
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  wanted text := upper(btrim(coalesce(code, '')));
  pc public.pilot_codes;
  granted public.delivery_access;
begin
  if uid is null then raise exception 'not_signed_in'; end if;

  select * into granted from public.delivery_access a where a.user_id = uid;
  if found then return granted; end if;

  select * into pc from public.pilot_codes p where p.code = wanted for update;
  if not found or not pc.active then raise exception 'invalid_code'; end if;
  if pc.max_uses is not null and pc.uses >= pc.max_uses then raise exception 'code_full'; end if;

  insert into public.delivery_access (user_id, code) values (uid, pc.code)
  on conflict (user_id) do nothing
  returning * into granted;
  if granted.user_id is null then -- a second tab got there first
    select * into granted from public.delivery_access a where a.user_id = uid;
    return granted;
  end if;

  update public.pilot_codes p set uses = p.uses + 1 where p.code = pc.code;
  return granted;
end;
$$;


-- 8. place_delivery_order: checks, then makes the order. Totals are worked out here from the
--    items, never taken from the app.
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

  -- Open, and for which Sunday.
  select * into w from public.delivery_window();
  if not w.open then raise exception 'closed'; end if;

  -- One order at a time per Sunday, so two students can't both take the last spot.
  perform pg_advisory_xact_lock(hashtext('delivery_orders:' || w.delivery_sunday::text));

  select * into s from public.delivery_settings where id;
  if exists (
    select 1 from public.delivery_orders o
    where o.user_id = uid and o.delivery_sunday = w.delivery_sunday and o.status <> 'cancelled'
  ) then
    raise exception 'already_ordered';
  end if;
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


-- 9. mark_payment_sent: the owner says they sent the MoMo payment.
create or replace function public.mark_payment_sent(order_id uuid)
returns public.delivery_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.delivery_orders;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into o from public.delivery_orders d where d.id = order_id and d.user_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if o.status <> 'awaiting_payment' then raise exception 'wrong_status'; end if;
  update public.delivery_orders d set status = 'payment_sent', payment_sent_at = now()
  where d.id = order_id
  returning * into o;
  return o;
end;
$$;


-- 10. cancel_my_order: the owner cancels, only before it is marked paid.
create or replace function public.cancel_my_order(order_id uuid)
returns public.delivery_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.delivery_orders;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into o from public.delivery_orders d where d.id = order_id and d.user_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if o.status not in ('awaiting_payment', 'payment_sent') then raise exception 'wrong_status'; end if;
  update public.delivery_orders d set status = 'cancelled'
  where d.id = order_id
  returning * into o;
  return o;
end;
$$;


-- Only signed-in users can call the student functions.
revoke execute on function public.redeem_pilot_code(text) from public, anon;
revoke execute on function public.place_delivery_order(jsonb, text, text, text, text) from public, anon;
revoke execute on function public.mark_payment_sent(uuid) from public, anon;
revoke execute on function public.cancel_my_order(uuid) from public, anon;
grant execute on function public.redeem_pilot_code(text) to authenticated;
grant execute on function public.place_delivery_order(jsonb, text, text, text, text) to authenticated;
grant execute on function public.mark_payment_sent(uuid) to authenticated;
grant execute on function public.cancel_my_order(uuid) to authenticated;
