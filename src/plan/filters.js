// Which recipes a student can have, given what they cook with and what they avoid.

export const AVOID_CHIPS = [
  'Pork', 'Beef and goat', 'Chicken', 'Fish', 'Eggs', 'Beans', 'Okro', 'Kontomire', 'Spicy pepper',
]

// Each chip: ingredient-name tests (lowercased name) and `contains` tags that rule a recipe out.
// Eggs uses an exact match so "Garden eggs" (a vegetable) is not caught by it.
export const AVOID_RULES = {
  'Pork': { names: [/pork/], tags: [] },
  'Beef and goat': { names: [/corned beef/, /\bbeef\b/, /\bgoat\b/], tags: [] },
  'Chicken': { names: [/chicken/], tags: [] },
  'Fish': { names: [/\bfish\b/, /sardine/, /smoked fish/], tags: ['fish'] },
  'Eggs': { names: [/^eggs?$/], tags: ['egg'] },
  'Beans': { names: [/\bbeans?\b/], tags: ['beans'] },
  'Okro': { names: [/\bokr[oa]\b/], tags: [] },
  'Kontomire': { names: [/kontomire/], tags: [] },
  'Spicy pepper': { names: [/fresh pepper/, /\bshito\b/], tags: ['spicy'] },
}

// "Already in your room?": chip -> the sheet ingredients it covers, and how the list names it.
// Salt is not in the recipe sheet yet, so it changes nothing until it is.
export const HAVE_CHIPS = [
  { chip: 'Cooking oil', ingredients: ['Vegetable oil'], short: 'oil' },
  { chip: 'Sugar', ingredients: ['Sugar'], short: 'sugar' },
  { chip: 'Milk powder', ingredients: ['Milk powder'], short: 'milk powder' },
  { chip: 'Seasoning cubes', ingredients: ['Seasoning cube'], short: 'seasoning cubes' },
  { chip: 'Tomato paste', ingredients: ['Tomato paste'], short: 'tomato paste' },
  { chip: 'Gari', ingredients: ['Gari'], short: 'gari' },
  { chip: 'Rice', ingredients: ['Rice'], short: 'rice' },
  { chip: 'Salt', ingredients: ['Salt'], short: 'salt' },
]

// Ingredient names the student already has.
export function haveIngredients(have) {
  return new Set(HAVE_CHIPS.filter((h) => (have || []).includes(h.chip)).flatMap((h) => h.ingredients))
}

// "Something else?" may hold several foods: "garden eggs, waakye".
export function otherTerms(other) {
  return (other || '')
    .toLowerCase()
    .split(/[,;\n]| and /)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
}

export function canCook(recipe, cooking) {
  if (recipe.getIt === 'buy') return true // bought from a seller: nothing to cook on
  switch (recipe.cooksWith) {
    case 'No cooking': return true
    case 'Gas burner': return !!(cooking.gas || cooking.electric)
    case 'Rice cooker': return !!cooking.riceCooker
    default: return false
  }
}

// Returns the reason a recipe is ruled out by the avoid list, or null if it is fine.
export function avoidReason(recipe, ingredientNames, avoid, other) {
  const names = ingredientNames.map((n) => n.toLowerCase())
  const tags = (recipe.contains || []).map((t) => t.toLowerCase())
  for (const chip of avoid || []) {
    const rule = AVOID_RULES[chip]
    if (!rule) continue
    if (rule.tags.some((t) => tags.includes(t))) return chip
    if (names.some((n) => rule.names.some((re) => re.test(n)))) return chip
  }
  const recipeName = (recipe.name || '').toLowerCase()
  for (const term of otherTerms(other)) {
    if (names.some((n) => n.includes(term)) || recipeName.includes(term)) return term
  }
  return null
}

export function isAllowed(recipe, ingredientNames, inputs) {
  if (recipe.status === 'Drop it') return false
  if (!canCook(recipe, inputs.cooking)) return false
  return avoidReason(recipe, ingredientNames, inputs.avoid, inputs.other) === null
}
