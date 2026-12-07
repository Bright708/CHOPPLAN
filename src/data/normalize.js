// Two steps, so the seed script, Supabase reads and the dev fallback all agree:
//   sheet CSV rows  --csvTo*-->  database rows (snake_case, same as the SQL tables)
//   database rows   --fromDb-->  the app's data model (camelCase) used by generatePlan

import { marketsFromDb } from './markets.js'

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

// ingredients.csv -> recipe_ingredients table. Ignores the cost column.
export function csvToIngredients(rows) {
  return rows.map((r) => ({
    recipe_id: r['Recipe ID'],
    ingredient: r['Ingredient'],
    qty_per_serving: num(r['Qty per serving']),
    unit: r['Unit'],
  }))
}

// madina_prices.csv -> prices table (market_id madina). A blank price stays null: the seed
// script lists it and the planner skips recipes that need it.
export function csvToPrices(rows) {
  return rows.map((r) => ({
    ingredient: r['Ingredient'],
    market_id: 'madina',
    base_unit: r['Base unit'],
    amount_per_price: num(r['Amount per price']),
    price: num(r['Price (GH¢)']),
    sold_as: r['Usually sold as'],
    date_checked: r['Date checked'] || null,
    source: [r['Checked by'], r['Source / pricing note']].filter(Boolean).join(' | ') || null,
    price_status: r['Price status'] || null,
    small_unit: r['Students buy it as'] || null,
    small_unit_amount: num(r['Amount in that unit']),
    small_unit_price: num(r['Price per unit (GH¢)']),
    keeps_days: num(r['Keeps without a fridge (days)']),
  }))
}

// price_units.csv -> price_units table: the ways each ingredient is sold, for the price survey.
// A loose unit (a heap, an olonka) has no fixed amount: the survey asks how many "Pieces of" are
// in it, and its amount is that count times the piece's amount.
export function csvToUnits(rows) {
  return rows.map((r) => ({
    ingredient: r['Ingredient'],
    unit_label: r['Unit label'],
    amount_in_base_unit: num(r['Amount in base unit']),
    pieces_of: r['Pieces of'] || null,
    sort: num(r['Sort']) ?? 0,
  }))
}

// The starting rows for another market: copies of the Madina rows, marked as estimates. The
// seed only inserts them where that market has no row yet, so student prices are never
// overwritten. No markup is guessed.
export const COPIED_STATUS = 'estimate (copied from Madina)'
export function copyPricesTo(rows, marketId) {
  return rows.map((p) => ({ ...p, market_id: marketId, price_status: COPIED_STATUS, date_checked: null, source: 'Copied from Madina' }))
}

// A price is real once someone checked it ("Checked at Madina", "checked by Bright") or
// students reported it ("students (5 reports)", written by the nightly job). Benchmarks,
// estimates, conversions and copies are estimates, and any plan that uses one says so.
export function isCheckedPrice(status) {
  return /^(checked|students)\b/i.test((status || '').trim())
}
export function isStudentPrice(status) {
  return /^students\b/i.test((status || '').trim())
}

// Database rows -> the model generatePlan uses.
export function fromDb({ recipes, ingredients, prices, markets, units }) {
  return {
    markets: marketsFromDb(markets),
    // The price survey's ways of buying each ingredient (price_units).
    units: (units || []).map((u) => ({
      ingredient: u.ingredient,
      label: u.unit_label,
      amount: nullableNumber(u.amount_in_base_unit),
      piecesOf: u.pieces_of || null,
      sort: Number(u.sort) || 0,
    })),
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
    ingredients: ingredients.map((i) => ({
      recipeId: i.recipe_id,
      ingredient: i.ingredient,
      qtyPerServing: Number(i.qty_per_serving),
      unit: i.unit,
    })),
    prices: prices.map((p) => ({
      ingredient: p.ingredient,
      marketId: p.market_id || 'madina',
      baseUnit: p.base_unit,
      amountPerPrice: Number(p.amount_per_price),
      price: nullableNumber(p.price),
      soldAs: p.sold_as,
      dateChecked: p.date_checked,
      source: p.source,
      priceStatus: p.price_status ?? null,
      smallUnit: p.small_unit ?? null,
      smallUnitAmount: nullableNumber(p.small_unit_amount),
      smallUnitPrice: nullableNumber(p.small_unit_price),
      keepsDays: nullableNumber(p.keeps_days),
    })),
  }
}

const nullableNumber = (v) => (v === null || v === undefined || v === '' ? null : Number(v))

// Problems that would make plans wrong. The seed script refuses to upload if any exist.
export function findDataProblems({ recipes, ingredients, prices, units = [] }) {
  const problems = []
  const known = new Set(prices.map((p) => p.ingredient))
  const badUnits = units
    .filter((u) => {
      if (!known.has(u.ingredient) || !u.unit_label) return true
      if (u.pieces_of) return !units.some((p) => p.ingredient === u.ingredient && p.unit_label === u.pieces_of && p.amount_in_base_unit > 0)
      return !(u.amount_in_base_unit > 0)
    })
    .map((u) => `${u.ingredient}: ${u.unit_label}`)
  if (badUnits.length) problems.push({ kind: 'bad-unit', items: badUnits })
  const priceBy = new Map(prices.map((p) => [p.ingredient, p]))
  const recipeIds = new Set(recipes.map((r) => r.id))

  const missing = [...new Set(ingredients.filter((i) => !priceBy.has(i.ingredient)).map((i) => i.ingredient))]
  if (missing.length) problems.push({ kind: 'missing-price-row', items: missing })

  const unitMismatch = ingredients
    .filter((i) => priceBy.has(i.ingredient) && priceBy.get(i.ingredient).base_unit !== i.unit)
    .map((i) => `${i.recipe_id} ${i.ingredient}: recipe uses "${i.unit}", price row uses "${priceBy.get(i.ingredient).base_unit}"`)
  if (unitMismatch.length) problems.push({ kind: 'unit-mismatch', items: unitMismatch })

  const orphans = [...new Set(ingredients.filter((i) => !recipeIds.has(i.recipe_id)).map((i) => i.recipe_id))]
  if (orphans.length) problems.push({ kind: 'ingredient-for-unknown-recipe', items: orphans })

  const badQty = ingredients.filter((i) => !(i.qty_per_serving > 0)).map((i) => `${i.recipe_id} ${i.ingredient}`)
  if (badQty.length) problems.push({ kind: 'bad-quantity', items: badQty })

  const badAmount = prices.filter((p) => !(p.amount_per_price > 0)).map((p) => p.ingredient)
  if (badAmount.length) problems.push({ kind: 'bad-amount-per-price', items: badAmount })

  const COOKS = ['Gas burner', 'Rice cooker', 'No cooking']
  const badCooks = recipes.filter((r) => !COOKS.includes(r.cooks_with)).map((r) => `${r.id}: "${r.cooks_with}"`)
  if (badCooks.length) problems.push({ kind: 'unknown-cooks-with', items: badCooks })

  // Bought meals need no ingredients (they never reach the market list).
  const noIngredients = recipes
    .filter((r) => r.status !== 'Drop it' && r.get_it !== 'buy' && !ingredients.some((i) => i.recipe_id === r.id))
    .map((r) => r.id)
  if (noIngredients.length) problems.push({ kind: 'recipe-without-ingredients', items: noIngredients })

  const badSmallUnit = prices
    .filter((p) => !(p.small_unit_amount > 0) || !(p.small_unit || '').trim())
    .map((p) => p.ingredient)
  if (badSmallUnit.length) problems.push({ kind: 'bad-small-unit', items: badSmallUnit })

  return problems
}

// Not errors, but listed by the seed script: the planner skips any recipe that needs one of these.
export function findGaps({ recipes, ingredients, prices }) {
  const used = new Set(ingredients.map((i) => i.ingredient))
  return {
    blankPrices: prices.filter((p) => p.price === null && used.has(p.ingredient)).map((p) => p.ingredient),
    boughtWithoutPrice: recipes.filter((r) => r.get_it === 'buy' && r.price_outside === null).map((r) => r.id),
    noKeepsDays: prices.filter((p) => p.keeps_days === null && used.has(p.ingredient)).map((p) => p.ingredient),
  }
}
