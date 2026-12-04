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
import { csvToRecipes, csvToIngredients, csvToPrices, findDataProblems } from '../src/data/normalize.js'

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
const prices = csvToPrices(read('madina_prices.csv'))

const problems = findDataProblems({ recipes, ingredients, prices })
if (problems.length) {
  const lines = problems.map((p) => {
    const title = {
      'missing-price-row': 'Ingredients with no row in madina_prices.csv (names must match exactly)',
      'unit-mismatch': 'Units that differ between ingredients.csv and madina_prices.csv',
      'ingredient-for-unknown-recipe': 'ingredients.csv rows for recipe IDs not in recipes.csv',
      'bad-quantity': 'Ingredients with a missing or zero "Qty per serving"',
      'bad-amount-per-price': 'Prices with a missing or zero "Amount per price"',
      'unknown-cooks-with': 'Recipes with an unknown "Cooks with" value',
      'recipe-without-ingredients': 'Recipes with no ingredients',
    }[p.kind]
    return `${title} (${p.items.length}):\n` + p.items.map((x) => '   - ' + x).join('\n')
  })
  fail('Data problems found. Nothing was uploaded.\n\n' + lines.join('\n\n'))
}

const priced = prices.filter((p) => p.price !== null).length
console.log(`✅ Data checks passed.`)
console.log(`   ${recipes.length} recipes (${dropped.length} marked "Drop it" skipped${dropped.length ? ': ' + dropped.join(', ') : ''})`)
console.log(`   ${ingredients.length} recipe ingredients`)
console.log(`   ${prices.length} prices, ${priced} with a real Madina price, ${prices.length - priced} still blank (fallback prices will be used)`)

if (process.argv.includes('--check')) process.exit(0)

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) fail('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local to upload.')

const db = createClient(url, key, { auth: { persistSession: false } })
const must = async (label, p) => {
  const { error } = await p
  if (error) fail(`${label}: ${error.message}`)
}

await must('Upserting prices', db.from('prices').upsert(prices, { onConflict: 'ingredient' }))
await must('Clearing recipe ingredients', db.from('recipe_ingredients').delete().neq('recipe_id', ''))
await must('Upserting recipes', db.from('recipes').upsert(recipes, { onConflict: 'id' }))
await must(
  'Removing recipes no longer in the sheet',
  db.from('recipes').delete().not('id', 'in', `(${[...keep].map((id) => `"${id}"`).join(',')})`),
)
await must('Inserting recipe ingredients', db.from('recipe_ingredients').insert(ingredients))

console.log(`✅ Uploaded to ${new URL(url).host}`)
