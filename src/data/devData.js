// Dev only: reads /data/*.csv straight from the repo when Supabase is not configured yet.
// Never included in a production build (loadData imports it behind import.meta.env.DEV).
import recipesCsv from '../../data/recipes.csv?raw'
import ingredientsCsv from '../../data/ingredients.csv?raw'
import pricesCsv from '../../data/madina_prices.csv?raw'
import { parseCsv } from './csv.js'
import { csvToRecipes, csvToIngredients, csvToPrices } from './normalize.js'

export const devRows = {
  recipes: csvToRecipes(parseCsv(recipesCsv)),
  ingredients: csvToIngredients(parseCsv(ingredientsCsv)),
  prices: csvToPrices(parseCsv(pricesCsv)),
}
