// Two steps, so the seed script, Supabase reads and the dev fallback all agree:
//   sheet CSV rows  --csvTo*-->  database rows (snake_case, same as the SQL tables)
//   database rows   --fromDb-->  the app's data model (camelCase) used by generatePlan
//
// Amounts are counted the way students buy and cook: tomatoes, heaps, cups, eggs. Every
// ingredient has a cooking unit (recipes: "a tomato") and a buying unit (market list and
// prices: "a heap of tomatoes"); per_buy_unit is how many cooking units one buying unit holds.

import { marketsFromDb, REFERENCE_MARKET } from './markets.js'
import { stallOf, DEFAULT_STALL } from './stalls.js'

const list = (s) =>
  (s || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)

const num = (s) => {
  if (s === null || s === undefined || String(s).trim() === '') return null
  const n = Number(String(s).replace(/[^0-9.\-]/g, ''))
  return Number.isFinite(n) ? n : null
}

const text = (s) => (s ?? '').trim()

const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }

// recipes.csv -> recipes table. Ignores "Cost per serving": cost is computed from prices.
export function csvToRecipes(rows) {
  return rows.map((r) => ({
    id: r['ID'],
    name: r['Recipe'],
    meals: list(r['Meal']).map((m) => MEALS[m] ?? m),
    cooks_with: r['Cooks with'],
    minutes: num(r['Minutes']),
    contains: list(r['Contains']),
    steps: r['Steps'],
    status: r['Status'],
    makes_leftovers: /^yes$/i.test(r['Makes leftovers']),
    // "Buy outside" meals come from a seller or chop bar; anything else is cooked.
    get_it: /^buy/i.test((r['How you get it'] || '').trim()) ? 'buy' : 'cook',
    price_outside: num(r['Price outside (GH¢)']),
  }))
}

// market_prices.csv -> ingredients table. The stall comes from src/data/stalls.js.
export function csvToCatalog(rows) {
  return rows.map((r) => ({
    name: text(r['Ingredient']),
    cook_one: text(r['Cook with (one)']),
    cook_many: text(r['Cook with (many)']),
    buy_one: text(r['Buy as (one)']),
    buy_many: text(r['Buy as (many)']),
    per_buy_unit: num(r['How many in one']) ?? 1,
    keeps_days: num(r['Keeps without a fridge (days)']),
    stall: stallOf[text(r['Ingredient'])] ?? DEFAULT_STALL,
  }))
}

// ingredients.csv -> recipe_ingredients table. Only "Amount per serving" is used, in the
// ingredient's cooking unit. `unit` ("Unit (to cook with)") is only for the data checks and is
// not uploaded. The "Old" columns and the cost column are ignored.
export function csvToIngredients(rows) {
  return rows.map((r) => ({
    recipe_id: text(r['Recipe ID']),
    ingredient: text(r['Ingredient']),
    amount: num(r['Amount per serving']),
    unit: text(r['Unit (to cook with)']),
  }))
}

// One market's column of market_prices.csv -> prices rows. A blank cell stays a row with no
// price, status 'missing': the planner then uses the Madina price, marked as an estimate.
export const SHEET_COLUMNS = { madina: 'Madina (GH¢ for one)', night_market: 'Night market (GH¢ for one)' }
export function csvToPrices(rows, marketId = REFERENCE_MARKET) {
  const column = SHEET_COLUMNS[marketId]
  return rows.map((r) => {
    const price = column ? num(r[column]) : null
    return {
      ingredient: text(r['Ingredient']),
      market_id: marketId,
      price_per_buy_unit: price,
      per_buy_unit: null, // the ingredient's own
      status: price === null ? 'missing' : 'estimate',
      source: price === null ? null : text(r['Where the price comes from']) || null,
      checked_on: null,
    }
  })
}

// checked_prices.csv -> prices rows: prices Bright checked at the market. Never overwritten by
// the nightly student prices.
export const CHECKED_STATUS = 'checked by Bright'
export function csvToCheckedPrices(rows) {
  return rows.map((r) => ({
    ingredient: text(r['Ingredient']),
    market_id: text(r['Market']),
    price_per_buy_unit: num(r['GH¢ for one']),
    per_buy_unit: num(r['How many in one']),
    status: CHECKED_STATUS,
    source: 'Checked by Bright',
    checked_on: text(r['Checked on']) || null,
  }))
}

// A price is real once someone checked it ("checked by Bright") or students reported it
// ('students', written by the nightly job). Estimates are estimates, and any plan that uses one
// says so.
export function isCheckedPrice(status) {
  return /^(checked|students)\b/i.test((status || '').trim())
}
export function isStudentPrice(status) {
  return /^students\b/i.test((status || '').trim())
}

const nullableNumber = (v) => (v === null || v === undefined || v === '' ? null : Number(v))

// A heap: sold in a bigger unit than it is cooked in ("heap of tomatoes", cooked by the tomato).
export const isHeapItem = (item) => !!item && item.buyOne !== item.cookOne

// Database rows -> the model generatePlan uses.
//   recipes, ingredients (recipe_ingredients: recipeId, ingredient, amount), items (the
//   ingredients table), prices (per market), markets
export function fromDb({ recipes, recipeIngredients, ingredients, prices, markets }) {
  return {
    markets: marketsFromDb(markets),
    recipes: recipes.map((r) => ({
      id: r.id,
      name: r.name,
      meals: r.meals ?? [],
      cooksWith: r.cooks_with,
      minutes: r.minutes,
      contains: r.contains ?? [],
      steps: r.steps,
      status: r.status,
      getIt: r.get_it === 'buy' ? 'buy' : 'cook',
      priceOutside: nullableNumber(r.price_outside),
      // A bought meal never makes leftovers, whatever the sheet says.
      makesLeftovers: !!r.makes_leftovers && r.get_it !== 'buy',
    })),
    ingredients: recipeIngredients.map((i) => ({
      recipeId: i.recipe_id,
      ingredient: i.ingredient,
      amount: Number(i.amount),
    })),
    items: ingredients.map((i) => ({
      name: i.name,
      cookOne: i.cook_one,
      cookMany: i.cook_many,
      buyOne: i.buy_one,
      buyMany: i.buy_many,
      perBuyUnit: Number(i.per_buy_unit) > 0 ? Number(i.per_buy_unit) : 1,
      keepsDays: nullableNumber(i.keeps_days),
      stall: i.stall || stallOf[i.name] || DEFAULT_STALL,
    })),
    prices: prices.map((p) => ({
      ingredient: p.ingredient,
      marketId: p.market_id || REFERENCE_MARKET,
      pricePerBuyUnit: nullableNumber(p.price_per_buy_unit),
      perBuyUnit: Number(p.per_buy_unit) > 0 ? Number(p.per_buy_unit) : null,
      status: p.status ?? null,
      source: p.source ?? null,
      checkedOn: p.checked_on ?? null,
    })),
  }
}

// Problems that would make plans wrong. The seed script refuses to upload if any exist.
//   recipeIngredients: csvToIngredients rows; ingredients: csvToCatalog rows; prices: price rows
export function findDataProblems({ recipes, recipeIngredients, ingredients, prices }) {
  const problems = []
  const add = (kind, items) => items.length && problems.push({ kind, items: [...new Set(items)] })
  const catalog = new Map(ingredients.map((i) => [i.name, i]))
  const recipeIds = new Set(recipes.map((r) => r.id))

  add('unknown-ingredient', recipeIngredients.filter((i) => !catalog.has(i.ingredient)).map((i) => `${i.recipe_id}: "${i.ingredient}"`))
  add('unknown-price-ingredient', prices.filter((p) => !catalog.has(p.ingredient)).map((p) => `${p.market_id}: "${p.ingredient}"`))
  add(
    'unit-mismatch',
    recipeIngredients
      .filter((i) => catalog.has(i.ingredient) && i.unit && i.unit !== catalog.get(i.ingredient).cook_one)
      .map((i) => `${i.recipe_id} ${i.ingredient}: recipe uses "${i.unit}", the price list cooks with "${catalog.get(i.ingredient).cook_one}"`),
  )
  add('ingredient-for-unknown-recipe', recipeIngredients.filter((i) => !recipeIds.has(i.recipe_id)).map((i) => i.recipe_id))
  add('bad-amount', recipeIngredients.filter((i) => !(i.amount > 0)).map((i) => `${i.recipe_id} ${i.ingredient}`))
  add('duplicate-ingredient', ingredients.filter((i, k) => ingredients.findIndex((j) => j.name === i.name) !== k).map((i) => i.name))
  add('bad-units', ingredients.filter((i) => !i.name || !i.cook_one || !i.cook_many || !i.buy_one || !i.buy_many).map((i) => i.name || '(no name)'))
  add('bad-per-buy-unit', [...ingredients, ...prices].filter((i) => i.per_buy_unit !== null && !(i.per_buy_unit > 0)).map((i) => i.name ?? i.ingredient))
  add('bad-price', prices.filter((p) => p.price_per_buy_unit !== null && !(p.price_per_buy_unit >= 0)).map((p) => `${p.market_id}: ${p.ingredient}`))

  const COOKS = ['Gas burner', 'Rice cooker', 'No cooking']
  add('unknown-cooks-with', recipes.filter((r) => !COOKS.includes(r.cooks_with)).map((r) => `${r.id}: "${r.cooks_with}"`))

  // Bought meals need no ingredients (they never reach the market list).
  add(
    'recipe-without-ingredients',
    recipes.filter((r) => r.status !== 'Drop it' && r.get_it !== 'buy' && !recipeIngredients.some((i) => i.recipe_id === r.id)).map((r) => r.id),
  )
  return problems
}

// Not errors, but listed by the seed script: the planner skips any recipe that needs an
// ingredient with no Madina price.
export function findGaps({ recipes, recipeIngredients, ingredients, prices }) {
  const used = new Set(recipeIngredients.map((i) => i.ingredient))
  const madina = prices.filter((p) => p.market_id === REFERENCE_MARKET)
  return {
    blankPrices: madina.filter((p) => p.price_per_buy_unit === null && used.has(p.ingredient)).map((p) => p.ingredient),
    boughtWithoutPrice: recipes.filter((r) => r.get_it === 'buy' && r.price_outside === null).map((r) => r.id),
    noKeepsDays: ingredients.filter((i) => i.keeps_days === null && used.has(i.name)).map((i) => i.name),
  }
}
