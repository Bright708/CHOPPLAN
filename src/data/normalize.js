// Two steps, so the seed script, Supabase reads and the dev fallback all agree:
//   sheet CSV rows  --csvTo*-->  database rows (snake_case, same as the SQL tables)
//   database rows   --fromDb-->  the app's data model (camelCase) used by generatePlan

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

// madina_prices.csv -> prices table. Blank prices stay null (fallback prices cover them).
export function csvToPrices(rows) {
  return rows.map((r) => ({
    ingredient: r['Ingredient'],
    base_unit: r['Base unit'],
    amount_per_price: num(r['Amount per price']),
    price: num(r['Price (GH¢)']),
    sold_as: r['Usually sold as'],
    date_checked: r['Date checked'] || null,
    source: r['Checked by'] || null,
  }))
}

// Database rows -> the model generatePlan uses.
export function fromDb({ recipes, ingredients, prices }) {
  return {
    recipes: recipes.map((r) => ({
      id: r.id,
      name: r.name,
      meals: r.meals ?? [],
      cooksWith: r.cooks_with,
      minutes: r.minutes,
      contains: r.contains ?? [],
      steps: r.steps,
      status: r.status,
      makesLeftovers: !!r.makes_leftovers,
    })),
    ingredients: ingredients.map((i) => ({
      recipeId: i.recipe_id,
      ingredient: i.ingredient,
      qtyPerServing: Number(i.qty_per_serving),
      unit: i.unit,
    })),
    prices: prices.map((p) => ({
      ingredient: p.ingredient,
      baseUnit: p.base_unit,
      amountPerPrice: Number(p.amount_per_price),
      price: p.price === null || p.price === undefined ? null : Number(p.price),
      soldAs: p.sold_as,
      dateChecked: p.date_checked,
      source: p.source,
    })),
  }
}

// Problems that would make plans wrong. The seed script refuses to upload if any exist.
export function findDataProblems({ recipes, ingredients, prices }) {
  const problems = []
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

  const noIngredients = recipes
    .filter((r) => r.status !== 'Drop it' && !ingredients.some((i) => i.recipe_id === r.id))
    .map((r) => r.id)
  if (noIngredients.length) problems.push({ kind: 'recipe-without-ingredients', items: noIngredients })

  return problems
}
