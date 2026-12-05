# ChopPlan

A week of Ghanaian food that fits a student's money, with a priced market list for Madina.
Plans come from the recipe and price sheet using plain rules. No AI calls at runtime.

## Run it

```bash
npm install
npm run dev          # works straight away: in dev, with no Supabase keys, it reads /data/*.csv
npm test             # plan generator tests (Vitest)
npm run check-data   # checks the CSVs: every ingredient must have a price row, units must match
```

## Connect Supabase

1. Create a project and run both files in `supabase/migrations/`, oldest first, in the SQL editor.
   (A database made before 5 Dec 2026 only needs the second one, `20261205000000_bought_meals_and_trips.sql`.)
2. Copy `.env.example` to `.env.local` and fill in the URL, anon key and service-role key.
3. `npm run seed` uploads `/data/*.csv`. It refuses to upload, and lists every problem, if any
   ingredient name has no row in the price sheet.

The app reads with the anon key only (RLS select policies). The service-role key is used only by
the seed script on your machine and must never get a `VITE_` prefix.

## Updating prices

Fill in prices in the sheet, export `madina_prices.csv` into `/data`, and run `npm run seed`.
No code change.

- Prices come only from the sheet; the app never makes one up. A blank price is listed by the
  seed script, and recipes that need it are left out of plans.
- A price counts as real when its `Price status` starts with "Checked" (for example
  "Checked at Madina"). Until every price a plan uses is checked, totals say "(example prices)".
- Market items are counted in `Students buy it as` units and priced with `Price per unit (GH¢)`,
  read as typed, so a real market price there wins over the kg price.

## How a plan is made (`src/plan/generatePlan.js`)

- Recipes are filtered by status, cooking equipment and the avoid list. The avoid list is never
  loosened to save money.
- A dinner that makes leftovers is cooked for double and becomes the next day's lunch.
- A recipe is cooked at most twice a week and never on two days in a row. Days a dish is eaten as
  leftovers also count for "two days in a row", so no dish is eaten four days running.
  If too few recipes fit (for example rice cooker only), repeats are relaxed and the Week screen says so.
- "Buy outside" meals cost `Price outside` per person, add nothing to the market list, need
  nothing to cook on and never make leftovers. The planner keeps to about one a day unless
  nothing cooked fits (for example, with no cooker at all).
- The market list counts whole small units ("6 tomatoes", "4 cups of rice"; words come from
  `src/plan/words.js`). With a fridge it is one trip. Without one it is a Saturday trip (food that
  keeps a week, and fresh food for Saturday to Tuesday) and a Wednesday trip (fresh food for
  Wednesday to Friday). Food is only put on a trip if it is still good, by
  `Keeps without a fridge (days)`, on the day it is cooked; otherwise, and always for food that keeps
  one day (fresh fish, chicken), it is bought on the day and shown in that meal's sheet. Each trip
  is rounded up on its own, and the budget check uses that rounded total plus bought meals.
- Over budget, the planner swaps meals for cheaper ones until it fits, tries a few seeded
  starting weeks when it is close, then shakes the best week (changes a few meals at random,
  seeded) and makes it cheaper again. If nothing fits it returns the cheapest week it found with
  `overBudgetBy`. This is a search, not an exact solver: on a budget right at the cheapest possible
  week it can still miss by a few cedis, though it found every fitting week in my checks.
- Generation runs in a Web Worker so slow phones don't freeze.

## Stalls

`src/data/stalls.js` maps ingredients to Madina stalls. Add new ingredients there; unknown
ones land in the Grains stall.
