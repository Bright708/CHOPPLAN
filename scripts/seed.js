// Loads /data/*.csv into Supabase.
//
//   npm run check-data   checks the CSVs only (no network, no keys needed)
//   npm run seed         checks, then uploads (needs .env.local with VITE_SUPABASE_URL
//                        and SUPABASE_SERVICE_ROLE_KEY)
//
// The CSVs are the source of truth: re-running replaces recipes and their ingredients,
// and upserts prices. Rows marked "Drop it" are not uploaded.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { parseCsv } from '../src/data/csv.js'
import { csvToRecipes, csvToIngredients, csvToPrices, csvToUnits, copyPricesTo, findDataProblems, findGaps, isCheckedPrice } from '../src/data/normalize.js'
import { csvToMarkets } from '../src/data/markets.js'
import { withFallbackUnitRows } from '../src/survey/surveyMath.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => parseCsv(readFileSync(join(root, 'data', f), 'utf8'))

function fail(msg) {
  console.error('\n❌ ' + msg + '\n')
  process.exit(1)
}

const allRecipes = csvToRecipes(read('recipes.csv'))
const dropped = allRecipes.filter((r) => r.status === 'Drop it').map((r) => r.id)
const recipes = allRecipes.filter((r) => r.status !== 'Drop it')
const keep = new Set(recipes.map((r) => r.id))
const ingredients = csvToIngredients(read('ingredients.csv')).filter((i) => keep.has(i.recipe_id))
const prices = csvToPrices(read('madina_prices.csv')) // Madina's rows
const markets = csvToMarkets(read('markets.csv'))
const units = withFallbackUnitRows(csvToUnits(read('price_units.csv')), prices)

const problems = findDataProblems({ recipes, ingredients, prices, units })
if (problems.length) {
  const lines = problems.map((p) => {
    const title = {
      'missing-price-row': 'Ingredients with no row in madina_prices.csv (names must match exactly)',
      'unit-mismatch': 'Units that differ between ingredients.csv and madina_prices.csv',
      'ingredient-for-unknown-recipe': 'ingredients.csv rows for recipe IDs not in recipes.csv',
      'bad-quantity': 'Ingredients with a missing or zero "Qty per serving"',
      'bad-amount-per-price': 'Prices with a missing or zero "Amount per price"',
      'unknown-cooks-with': 'Recipes with an unknown "Cooks with" value',
      'recipe-without-ingredients': 'Cooked recipes with no ingredients',
      'bad-small-unit': 'Prices with a missing "Students buy it as" or "Amount in that unit"',
      'bad-unit': 'price_units.csv rows with an unknown ingredient, no amount, or a "Pieces of" unit that is not listed',
    }[p.kind]
    return `${title} (${p.items.length}):\n` + p.items.map((x) => '   - ' + x).join('\n')
  })
  fail('Data problems found. Nothing was uploaded.\n\n' + lines.join('\n\n'))
}

const priced = prices.filter((p) => p.price !== null)
const checked = priced.filter((p) => isCheckedPrice(p.price_status)).length
const bought = recipes.filter((r) => r.get_it === 'buy').length
console.log(`✅ Data checks passed.`)
console.log(`   ${recipes.length} recipes, ${bought} bought from sellers (${dropped.length} marked "Drop it" skipped${dropped.length ? ': ' + dropped.join(', ') : ''})`)
console.log(`   ${ingredients.length} recipe ingredients`)
console.log(`   ${prices.length} prices: ${checked} checked at Madina, ${priced.length - checked} estimates (plans show "example prices"), ${prices.length - priced.length} blank`)

// Not errors, but listed loudly: the planner leaves these out rather than guess a price.
const gaps = findGaps({ recipes, ingredients, prices })
const warn = (title, items) => {
  if (items.length) console.warn(`\n⚠️  ${title} (${items.length}):\n` + items.map((x) => '   - ' + x).join('\n'))
}
warn('Ingredients with no price yet. Recipes that need them are left out of plans', gaps.blankPrices)
warn('Bought meals with no "Price outside". They are left out of plans', gaps.boughtWithoutPrice)
warn('Ingredients with no "Keeps without a fridge (days)". Treated as keeping all week', gaps.noKeepsDays)

if (process.argv.includes('--check')) process.exit(0)

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) fail('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local to upload.')

const db = createClient(url, key, { auth: { persistSession: false } })
const must = async (label, p) => {
  const { error } = await p
  if (error) fail(`${label}: ${error.message}`)
}

await must('Upserting markets', db.from('markets').upsert(markets, { onConflict: 'id' }))
await must('Upserting Madina prices', db.from('prices').upsert(prices, { onConflict: 'ingredient,market_id' }))
// Every other market starts as a copy of Madina, marked as estimates. Only rows that are not
// there yet are added: student prices and "checked by Bright" rows are never overwritten.
for (const m of markets.filter((m) => m.id !== 'madina')) {
  await must(`Adding ${m.name} rows`, db.from('prices').upsert(copyPricesTo(prices, m.id), { onConflict: 'ingredient,market_id', ignoreDuplicates: true }))
}
await must('Clearing price units', db.from('price_units').delete().neq('ingredient', ''))
await must('Inserting price units', db.from('price_units').insert(units))
await must('Clearing recipe ingredients', db.from('recipe_ingredients').delete().neq('recipe_id', ''))
await must('Upserting recipes', db.from('recipes').upsert(recipes, { onConflict: 'id' }))
await must(
  'Removing recipes no longer in the sheet',
  db.from('recipes').delete().not('id', 'in', `(${[...keep].map((id) => `"${id}"`).join(',')})`),
)
await must('Inserting recipe ingredients', db.from('recipe_ingredients').insert(ingredients))

console.log(`✅ Uploaded to ${new URL(url).host}`)
