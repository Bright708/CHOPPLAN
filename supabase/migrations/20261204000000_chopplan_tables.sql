-- ChopPlan v1: recipe and price tables. The app reads them with the anon key only.

create table if not exists public.recipes (
  id              text primary key,
  name            text not null,
  meals           text[] not null default '{}',
  cooks_with      text not null check (cooks_with in ('Gas burner', 'Rice cooker', 'No cooking')),
  minutes         int,
  contains        text[] not null default '{}',
  steps           text,
  status          text not null default 'Draft' check (status in ('Draft', 'Checked by a cook', 'Drop it')),
  makes_leftovers boolean not null default false
);

create table if not exists public.prices (
  ingredient       text primary key,
  base_unit        text not null,
  amount_per_price numeric not null check (amount_per_price > 0),
  price            numeric null check (price is null or price >= 0),
  sold_as          text,
  date_checked     date null,
  source           text
);

create table if not exists public.recipe_ingredients (
  recipe_id       text not null references public.recipes (id) on delete cascade,
  ingredient      text not null references public.prices (ingredient) on update cascade,
  qty_per_serving numeric not null check (qty_per_serving > 0),
  unit            text not null,
  primary key (recipe_id, ingredient)
);

create index if not exists recipe_ingredients_ingredient_idx on public.recipe_ingredients (ingredient);

-- Read-only for everyone. No insert/update/delete policies: only the service role (seed script) writes.
alter table public.recipes enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.prices enable row level security;

drop policy if exists "Anyone can read recipes" on public.recipes;
create policy "Anyone can read recipes" on public.recipes for select to anon, authenticated using (true);

drop policy if exists "Anyone can read recipe ingredients" on public.recipe_ingredients;
create policy "Anyone can read recipe ingredients" on public.recipe_ingredients for select to anon, authenticated using (true);

drop policy if exists "Anyone can read prices" on public.prices;
create policy "Anyone can read prices" on public.prices for select to anon, authenticated using (true);

grant select on public.recipes, public.recipe_ingredients, public.prices to anon, authenticated;
