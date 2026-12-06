-- The app only reads these tables. The public (publishable/anon) key must never write to them;
-- only scripts/seed.js writes, with the secret key, which bypasses row-level security.
alter table public.recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.prices enable row level security;

revoke insert, update, delete, truncate, references, trigger
  on public.recipes, public.recipe_ingredients, public.prices
  from anon, authenticated;

grant select on public.recipes, public.recipe_ingredients, public.prices to anon, authenticated;

-- One read policy per table (already created in 20261204000000; recreated so this file stands alone).
drop policy if exists "Anyone can read recipes" on public.recipes;
create policy "Anyone can read recipes" on public.recipes for select to anon, authenticated using (true);

drop policy if exists "Anyone can read recipe ingredients" on public.recipe_ingredients;
create policy "Anyone can read recipe ingredients" on public.recipe_ingredients for select to anon, authenticated using (true);

drop policy if exists "Anyone can read prices" on public.prices;
create policy "Anyone can read prices" on public.prices for select to anon, authenticated using (true);
