-- Anonymous usage events (src/lib/track.js). No names, numbers, IP addresses or cookies: an
-- event name, a random device ID and a few coarse values. The public key can add events and
-- can never read, change or delete them.
create table if not exists public.events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  device_id uuid,
  name text not null check (name in (
    'app_open','plan_made','plan_over_budget','swap_used',
    'market_list_opened','item_ticked','list_shared_whatsapp','list_saved_image',
    'recipe_opened','plan_again_with_leftovers'
  )),
  props jsonb not null default '{}'::jsonb check (pg_column_size(props) < 1000)
);

alter table public.events enable row level security;

revoke all on public.events from anon, authenticated;
grant insert (device_id, name, props) on public.events to anon, authenticated;

drop policy if exists "anyone can add an event" on public.events;
create policy "anyone can add an event" on public.events for insert to anon, authenticated with check (true);
-- no select/update/delete policy: the public can only add events, never read them

create index if not exists events_name_created_at_idx on public.events (name, created_at);
create index if not exists events_device_created_at_idx on public.events (device_id, created_at);
