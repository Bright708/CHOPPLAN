// Test helper: the real sheet exports from /data, parsed the same way the app and seed do.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { fromDb } from '../data/normalize.js'
import { sheetRows } from '../data/sheetRows.js'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data')
const read = (f) => readFileSync(join(dataDir, f), 'utf8')

// The database rows the seed script uploads.
//   checked: include checked_prices.csv (Bright's night-market prices). Off by default, so the
//   tests run on the sheet alone: Madina prices, and nothing yet at the night market.
export function sheetDbRows({ checked = false } = {}) {
  const rows = sheetRows({
    recipesCsv: read('recipes.csv'),
    ingredientsCsv: read('ingredients.csv'),
    marketPricesCsv: read('market_prices.csv'),
    checkedPricesCsv: checked ? read('checked_prices.csv') : '',
    marketsCsv: read('markets.csv'),
  })
  return { ...rows, recipes: rows.recipes.filter((r) => r.status !== 'Drop it') }
}

export function loadSheetData(options) {
  return fromDb(sheetDbRows(options))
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
