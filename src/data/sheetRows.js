// The database rows the sheet CSVs make, the same way for the seed script, the dev fallback and
// the tests. Takes the CSV texts, so it works in Node and in the browser.
//
//   recipes.csv        -> recipes
//   ingredients.csv    -> recipe_ingredients (Amount per serving, in the cooking unit)
//   market_prices.csv  -> ingredients (units, heap size, keeps, stall) and prices: the Madina
//                         column, and the night market column (blank for now: status 'missing')
//   checked_prices.csv -> prices Bright checked at the market (they replace the sheet's row)
//   markets.csv        -> markets
import { parseCsv } from './csv.js'
import { csvToRecipes, csvToIngredients, csvToCatalog, csvToPrices, csvToCheckedPrices, SHEET_COLUMNS } from './normalize.js'
import { csvToMarkets } from './markets.js'

export function sheetRows({ recipesCsv, ingredientsCsv, marketPricesCsv, checkedPricesCsv = '', marketsCsv }) {
  const marketPrices = parseCsv(marketPricesCsv)
  const markets = csvToMarkets(parseCsv(marketsCsv))
  const checked = checkedPricesCsv.trim() ? csvToCheckedPrices(parseCsv(checkedPricesCsv)) : []
  const key = (p) => `${p.market_id}|${p.ingredient}`
  const checkedKeys = new Set(checked.map(key))
  const sheet = markets.filter((m) => SHEET_COLUMNS[m.id]).flatMap((m) => csvToPrices(marketPrices, m.id))
  return {
    recipes: csvToRecipes(parseCsv(recipesCsv)),
    recipeIngredients: csvToIngredients(parseCsv(ingredientsCsv)),
    ingredients: csvToCatalog(marketPrices),
    prices: [...sheet.filter((p) => !checkedKeys.has(key(p))), ...checked],
    markets,
  }
}
