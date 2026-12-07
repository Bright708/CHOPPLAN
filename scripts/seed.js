// Loads /data/*.csv into Supabase.
//
//   npm run check-data   checks the CSVs only (no network, no keys needed)
//   npm run seed         checks, then uploads (needs .env.local with VITE_SUPABASE_URL
//                        and SUPABASE_SERVICE_ROLE_KEY)
//
// The CSVs are the source of truth for recipes, ingredients and estimates: re-running replaces
// recipes and their ingredients, and upserts the ingredient list and the sheet's prices. It never
// overwrites a price students reported ('students') or one Bright checked ('checked by Bright'),
// except with a newer row from checked_prices.csv. Rows marked "Drop it" are not uploaded.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { sheetRows } from '../src/data/sheetRows.js'
import { findDataProblems, findGaps, isCheckedPrice, CHECKED_STATUS } from '../src/data/normalize.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(join(root, 'data', f), 'utf8')

function fail(msg) {
  console.error('\n❌ ' + msg + '\n')
  process.exit(1)
}

const sheet = sheetRows({
  recipesCsv: read('recipes.csv'),
  ingredientsCsv: read('ingredients.csv'),
  marketPricesCsv: read('market_prices.csv'),
  checkedPricesCsv: read('checked_prices.csv'),
  marketsCsv: read('markets.csv'),
})
const dropped = sheet.recipes.filter((r) => r.status === 'Drop it').map((r) => r.id)
const recipes = sheet.recipes.filter((r) => r.status !== 'Drop it')
const keep = new Set(recipes.map((r) => r.id))
const recipeIngredients = sheet.recipeIngredients.filter((i) => keep.has(i.recipe_id))
const { ingredients, prices, markets } = sheet

const problems = findDataProblems({ recipes, recipeIngredients, ingredients, prices })
if (problems.length) {
  const lines = problems.map((p) => {
    const title = {
      'unknown-ingredient': 'Ingredients in ingredients.csv that are not in market_prices.csv (names must match exactly)',
      'unknown-price-ingredient': 'Prices (checked_prices.csv) for ingredients that are not in market_prices.csv',
      'unit-mismatch': 'Recipe units that differ from the ingredient\'s "Cook with (one)" in market_prices.csv',
      'ingredient-for-unknown-recipe': 'ingredients.csv rows for recipe IDs not in recipes.csv',
      'bad-amount': 'Ingredients with a missing or zero "Amount per serving"',
      'duplicate-ingredient': 'Ingredients listed twice in market_prices.csv',
      'bad-units': 'Ingredients with a missing "Cook with" or "Buy as" in market_prices.csv',
      'bad-per-buy-unit': 'A zero or negative "How many in one"',
      'bad-price': 'A negative price',
      'unknown-cooks-with': 'Recipes with an unknown "Cooks with" value',
      'recipe-without-ingredients': 'Cooked recipes with no ingredients',
    }[p.kind]
    return `${title} (${p.items.length}):\n` + p.items.map((x) => '   - ' + x).join('\n')
  })
  fail('Data problems found. Nothing was uploaded.\n\n' + lines.join('\n\n'))
}

const count = (m) => prices.filter((p) => p.market_id === m.id)
const bought = recipes.filter((r) => r.get_it === 'buy').length
console.log(`✅ Data checks passed.`)
console.log(`   ${recipes.length} recipes, ${bought} bought from sellers (${dropped.length} marked "Drop it" skipped${dropped.length ? ': ' + dropped.join(', ') : ''})`)
console.log(`   ${ingredients.length} ingredients, ${recipeIngredients.length} recipe ingredients`)
for (const m of markets) {
  const rows = count(m)
  const priced = rows.filter((p) => p.price_per_buy_unit !== null)
  const checked = priced.filter((p) => isCheckedPrice(p.status)).length
  console.log(`   ${m.name}: ${priced.length} prices (${checked} checked, ${priced.length - checked} estimates), ${rows.length - priced.length} missing`)
}

// Not errors, but listed loudly: the planner leaves these out rather than guess a price.
const gaps = findGaps({ recipes, recipeIngredients, ingredients, prices })
const warn = (title, items) => {
  if (items.length) console.warn(`\n⚠️  ${title} (${items.length}):\n` + items.map((x) => '   - ' + x).join('\n'))
}
warn('Ingredients with no Madina price. Recipes that need them are left out of plans', gaps.blankPrices)
warn('Bought meals with no "Price outside". They are left out of plans', gaps.boughtWithoutPrice)
warn('Ingredients with no "Keeps without a fridge (days)". Treated as keeping all week', gaps.noKeepsDays)

if (process.argv.includes('--check')) process.exit(0)

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) fail('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local to upload.')

const db = createClient(url, key, { auth: { persistSession: false } })
const must = async (label, p) => {
  const { data, error } = await p
  if (error) fail(`${label}: ${error.message}`)
  return data
}

// Prices already in the database that the sheet must not overwrite: student medians and prices
// Bright checked. A blank sheet cell never clears a price that is there.
const existing = await must('Reading prices', db.from('prices').select('ingredient, market_id, status, price_per_buy_unit'))
const current = new Map(existing.map((p) => [`${p.market_id}|${p.ingredient}`, p]))
const toWrite = prices.filter((p) => {
  const now = current.get(`${p.market_id}|${p.ingredient}`)
  if (!now) return true
  if (p.status === CHECKED_STATUS) return true
  if (isCheckedPrice(now.status)) return false
  return p.price_per_buy_unit !== null || now.price_per_buy_unit === null
})

await must('Upserting markets', db.from('markets').upsert(markets, { onConflict: 'id' }))
await must('Upserting ingredients', db.from('ingredients').upsert(ingredients, { onConflict: 'name' }))
await must('Upserting prices', db.from('prices').upsert(toWrite, { onConflict: 'ingredient,market_id' }))
await must('Clearing recipe ingredients', db.from('recipe_ingredients').delete().neq('recipe_id', ''))
await must('Upserting recipes', db.from('recipes').upsert(recipes, { onConflict: 'id' }))
await must(
  'Removing recipes no longer in the sheet',
  db.from('recipes').delete().not('id', 'in', `(${[...keep].map((id) => `"${id}"`).join(',')})`),
)
await must(
  'Inserting recipe ingredients',
  db.from('recipe_ingredients').insert(recipeIngredients.map(({ recipe_id, ingredient, amount }) => ({ recipe_id, ingredient, amount }))),
)

console.log(`✅ Uploaded to ${new URL(url).host} (${toWrite.length} of ${prices.length} price rows written; the rest are student or checked prices, kept)`)
