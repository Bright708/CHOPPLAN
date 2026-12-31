-- Profiles for signed-in users (the delivery pilot only). Safe to run twice.
-- The meal planner never reads this table; people who never sign in have no row.

-- 1. One row per user. first name and phone are filled in after the first sign-in.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or char_length(full_name) between 1 and 40),
  phone text check (phone is null or phone ~ '^0[0-9]{9}$'), -- Ghana: 10 digits starting with 0
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- 2. Access. Nobody signed out can see anything. A signed-in user can read their own row and
--    change only full_name and phone on it: the column grant leaves out is_admin, id and
--    created_at, and there is no insert or delete for users (the trigger below adds the row).
alter table public.profiles enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

drop policy if exists "Users read their own profile" on public.profiles;
create policy "Users read their own profile" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users update their own profile" on public.profiles;
create policy "Users update their own profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 3. A second lock, in case a grant is ever widened by mistake: a request made with a user's
--    key can never change is_admin, id or created_at. Admins are set in the SQL editor or with
--    the service role key, where auth.role() is not 'anon' or 'authenticated'.
create or replace function public.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') and (
    new.is_admin is distinct from old.is_admin
    or new.id is distinct from old.id
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'You can only change your name and phone number.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.profiles_guard();

-- 4. Make the row when someone signs up (the first time a code is sent to a new email).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5. Anyone who signed up before this ran gets a row too.
insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- To make someone an admin (SQL editor):
--   update public.profiles set is_admin = true where id = (select id from auth.users where email = '...');
