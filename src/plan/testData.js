// Test helper: the real sheet exports from /data, parsed the same way the app and seed do.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseCsv } from '../data/csv.js'
import { csvToRecipes, csvToIngredients, csvToPrices, fromDb } from '../data/normalize.js'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data')
const read = (f) => parseCsv(readFileSync(join(dataDir, f), 'utf8'))

export function loadSheetData() {
  return fromDb({
    recipes: csvToRecipes(read('recipes.csv')),
    ingredients: csvToIngredients(read('ingredients.csv')),
    prices: csvToPrices(read('madina_prices.csv')),
  })
}

export const baseInputs = (over = {}) => ({
  budget: 600,
  people: 1,
  meals: { breakfast: true, lunch: true, dinner: true },
  cooking: { gas: true, riceCooker: false, electric: false, fridge: false },
  avoid: [],
  other: '',
  ...over,
})

// Every meal in a plan, with its day.
export function allMeals(plan) {
  return plan.days.flatMap((d) =>
    Object.entries(d.meals)
      .filter(([, m]) => m)
      .map(([slot, m]) => ({ ...m, slot, day: d.index })),
  )
}
