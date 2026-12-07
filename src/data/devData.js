// Dev only: reads /data/*.csv straight from the repo when Supabase is not configured yet.
// Never included in a production build (loadData imports it behind import.meta.env.DEV).
import recipesCsv from '../../data/recipes.csv?raw'
import ingredientsCsv from '../../data/ingredients.csv?raw'
import pricesCsv from '../../data/madina_prices.csv?raw'
import marketsCsv from '../../data/markets.csv?raw'
import unitsCsv from '../../data/price_units.csv?raw'
import { parseCsv } from './csv.js'
import { csvToRecipes, csvToIngredients, csvToPrices, csvToUnits, copyPricesTo } from './normalize.js'
import { csvToMarkets } from './markets.js'
import { withFallbackUnitRows } from '../survey/surveyMath.js'

const madina = csvToPrices(parseCsv(pricesCsv))
const markets = csvToMarkets(parseCsv(marketsCsv))

export const devRows = {
  recipes: csvToRecipes(parseCsv(recipesCsv)),
  ingredients: csvToIngredients(parseCsv(ingredientsCsv)),
  // as the database starts: Madina's rows, and a copy for every other market
  prices: [...madina, ...markets.filter((m) => m.id !== 'madina').flatMap((m) => copyPricesTo(madina, m.id))],
  markets,
  units: withFallbackUnitRows(csvToUnits(parseCsv(unitsCsv)), madina),
}
