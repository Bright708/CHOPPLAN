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

1. Create a project and run `supabase/migrations/20261204000000_chopplan_tables.sql` in the SQL editor.
2. Copy `.env.example` to `.env.local` and fill in the URL, anon key and service-role key.
3. `npm run seed` uploads `/data/*.csv`. It refuses to upload, and lists every problem, if any
   ingredient name has no row in the price sheet.

The app reads with the anon key only (RLS select policies). The service-role key is used only by
the seed script on your machine and must never get a `VITE_` prefix.

## Updating prices

Fill in prices in the sheet, export `madina_prices.csv` into `/data`, and run `npm run seed`.
No code change. A real price always wins over `src/data/fallbackPrices.js`; while any fallback
price is used, totals say "(example prices)".

## How a plan is made (`src/plan/generatePlan.js`)

- Recipes are filtered by status, cooking equipment and the avoid list. The avoid list is never
  loosened to save money.
- A dinner that makes leftovers is cooked for double and becomes the next day's lunch.
- A recipe is cooked at most twice a week and never on two days in a row. Days a dish is eaten as
  leftovers also count for "two days in a row", so no dish is eaten four days running.
  If too few recipes fit (for example rice cooker only), repeats are relaxed and the Week screen says so.
- The market list rounds up to how things are sold: whole sachets, packs, tins, loaves and eggs,
  and 100 g / 100 ml steps for loose goods sold "per kg" or "per litre" (`LOOSE_STEP` in
  `src/plan/pricing.js`). The budget check uses this rounded total.
- Over budget, the planner swaps meals for cheaper ones until it fits, trying a few seeded
  starting weeks when it is close. If nothing fits it returns the cheapest week it found with
  `overBudgetBy`. This is a search, not an exact solver: on a budget right at the cheapest possible
  week it can occasionally miss by a few cedis.
- Generation runs in a Web Worker so slow phones don't freeze.

## Stalls

`src/data/stalls.js` maps ingredients to Madina stalls. Add new ingredients there; unknown
ones land in the Grains stall.
