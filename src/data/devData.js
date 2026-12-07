// Dev only: reads /data/*.csv straight from the repo when Supabase is not configured yet.
// Never included in a production build (loadData imports it behind import.meta.env.DEV).
import recipesCsv from '../../data/recipes.csv?raw'
import ingredientsCsv from '../../data/ingredients.csv?raw'
import marketPricesCsv from '../../data/market_prices.csv?raw'
import checkedPricesCsv from '../../data/checked_prices.csv?raw'
import marketsCsv from '../../data/markets.csv?raw'
import { sheetRows } from './sheetRows.js'

const rows = sheetRows({ recipesCsv, ingredientsCsv, marketPricesCsv, checkedPricesCsv, marketsCsv })

export const devRows = {
  ...rows,
  recipes: rows.recipes.filter((r) => r.status !== 'Drop it'),
}
