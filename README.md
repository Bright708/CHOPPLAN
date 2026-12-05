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
  leftovers also count for "two days in a row", so no dish is eaten four days running. No recipe
  fills more than 3 of the 14 lunch and dinner slots, leftovers included.
  If too few recipes fit (for example rice cooker only), repeats are relaxed and the Week screen says so.
- "Already in your room?" (Avoid screen): those items are left off the list and cost nothing.
- "Buy outside" meals cost `Price outside` per person, add nothing to the market list, need
  nothing to cook on and never make leftovers. The planner keeps to about one a day unless
  nothing cooked fits (for example, with no cooker at all).
- The market list counts whole small units ("6 tomatoes", "4 cups of rice"; words come from
  `src/plan/words.js`). With a fridge it is one trip. Without one it is a Saturday trip (food that
  keeps a week, and fresh food for Saturday to Tuesday) and a Wednesday trip (fresh food for
  Wednesday to Friday). Food is only put on a trip if it is still good, by
  `Keeps without a fridge (days)`, on the day it is cooked; otherwise, and always for food that keeps
  one day (fresh fish, chicken), it is bought on the day and shown in that meal's sheet. Each trip
  is rounded up on its own.
- The budget is cash: what the student hands over this week, the market list at full prices
  (both trips and buys on the day) plus bought meals. That one number is searched on, checked
  against the budget and shown in the Week header. "Lasts about N weeks" on the list is information only.
- Left over for next week: food that keeps 30 days or more and can be closed again (not opened
  tins or sachets), with at least half a small unit left. It is saved with the date; when the
  student starts a new plan on a later day within 14 days, it is pre-ticked under "Already in your
  room?" (`src/plan/carryOver.js`). The first 8 chips are the common ones; "More" shows the rest.
- The search tries, for each meal slot, the 8 cheapest valid recipes per serving and keeps the
  change that scores best, in passes until nothing helps (at most 20). A change may never raise
  cash. The score is cash plus a soft penalty for an item over GH¢10 that only one meal uses (a
  yam tuber for one plate of yam chips), so it prefers giving that item a second meal or swapping
  the meal out. If the meal stays, its sheet says what is left over and which recipe also uses it.
  The search then tries other seeded starting weeks and shakes the best week (changes a few meals
  at random, seeded). If the student's seed misses the target, a fixed "anchor" search runs too,
  the same for everyone, so the cheapest week hardly depends on the seed. Every change keeps every
  rule. If nothing fits, the week is the cheapest the search found (`searchedToBottom`), and only
  then does the app say so; its "Use GH¢X" button sets that budget and plans again.
- `cheapestPlan` runs the same search to the bottom. The Budget, Cooking and Avoid screens run it
  in the background with the seed the next plan will use, so "This week starts at about GH¢X" is
  what a plan at that budget comes to, and planning below it is instant (`src/plan/runPlanner.js`).
  `BUDGET.default` in `src/store/useStore.js` is the cheapest default week in cash over 300 seeds,
  rounded up to 10: re-check it when prices change (`cheapestPlan(defaultInputs, data, seed)`).
- Generation runs in a Web Worker so slow phones don't freeze.

## Stalls

`src/data/stalls.js` maps ingredients to Madina stalls. Add new ingredients there; unknown
ones land in the Grains stall.
