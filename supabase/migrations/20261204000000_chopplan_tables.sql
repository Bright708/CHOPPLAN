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
  makes_leftovers boolean not null default false,
  -- 'buy': bought from a seller or chop bar. Costs price_outside per person, adds nothing to
  -- the market list, needs nothing to cook on and never makes leftovers.
  get_it          text not null default 'cook' check (get_it in ('cook', 'buy')),
  price_outside   numeric null check (price_outside is null or price_outside >= 0)
);

create table if not exists public.prices (
  ingredient       text primary key,
  base_unit        text not null,
  amount_per_price numeric not null check (amount_per_price > 0),
  price            numeric null check (price is null or price >= 0),
  sold_as          text,
  date_checked     date null,
  source           text,
  -- Anything other than a checked Madina price is an estimate: plans then show "(example prices)".
  price_status     text,
  -- How a student buys it: "1 tomato (about 80 g)", its size in base_unit, and its price.
  small_unit        text,
  small_unit_amount numeric check (small_unit_amount is null or small_unit_amount > 0),
  small_unit_price  numeric null check (small_unit_price is null or small_unit_price >= 0),
  keeps_days        int null check (keeps_days is null or keeps_days >= 0)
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
