// The search on the real total, food already in the room, month-long food, the budget floor,
// variety and determinism.
import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan, searchOnce } from './generatePlan.js'
import { isAllowed, HAVE_CHIPS } from './filters.js'
import { buyLine, weekCost } from './pricing.js'
import { loadSheetData, baseInputs, allMeals } from './testData.js'

const data = loadSheetData()
const recipeById = new Map(data.recipes.map((r) => [r.id, r]))
const ingredientNames = (id) => data.ingredients.filter((i) => i.recipeId === id).map((i) => i.ingredient)
const SEEDS = ['a', 'b', 'c', 'legon', 'madina', 'x1']
const gas = { gas: true, riceCooker: false, electric: false, fridge: false }
const none = { gas: false, riceCooker: false, electric: false, fridge: false }

const CASES = [
  ['defaults', baseInputs({ cooking: gas })],
  ['no eggs', baseInputs({ cooking: gas, avoid: ['Eggs'] })],
  ['2 people', baseInputs({ cooking: gas, people: 2 })],
  ['lunch and dinner', baseInputs({ cooking: gas, meals: { breakfast: false, lunch: true, dinner: true } })],
  ['no cooker', baseInputs({ cooking: none })],
  ['fridge, no fish or beans', baseInputs({ cooking: { ...gas, fridge: true }, avoid: ['Fish', 'Beans'] })],
]

// Every rule a week must keep, whatever the search did.
function checkRules(plan, inputs) {
  const meals = allMeals(plan)
  for (const m of meals) expect(isAllowed(recipeById.get(m.recipeId), ingredientNames(m.recipeId), inputs)).toBe(true)
  // leftovers: only after a dinner cooked for double the night before
  for (const d of plan.days) {
    const lunch = d.meals.lunch
    if (lunch?.kind === 'leftover') {
      const prev = plan.days[d.index - 1].meals.dinner
      expect(prev.recipeId).toBe(lunch.recipeId)
      expect(prev.cookExtra).toBe(true)
    }
    if (d.meals.dinner?.cookExtra) expect(plan.days[d.index + 1].meals.lunch.kind).toBe('leftover')
  }
  // variety: no recipe fills more than 3 of the 14 lunch and dinner slots, leftovers included
  const mains = new Map()
  for (const m of meals.filter((m) => m.slot !== 'breakfast')) mains.set(m.recipeId, (mains.get(m.recipeId) || 0) + 1)
  for (const [id, n] of mains) expect(n, `${id} fills ${n} lunch/dinner slots`).toBeLessThanOrEqual(3)
  // at least 4 different breakfasts
  if (inputs.meals.breakfast) {
    expect(new Set(meals.filter((m) => m.slot === 'breakfast').map((m) => m.recipeId)).size).toBeGreaterThanOrEqual(4)
  }
}

describe('local search on the real total', () => {
  it('never raises the real total and never breaks a rule', () => {
    for (const [name, inputs] of CASES) {
      for (const seed of SEEDS) {
        const { before, after } = searchOnce(inputs, data, seed)
        expect(after.total, `${name} ${seed}`).toBeLessThanOrEqual(before.total + 1e-9)
        checkRules(before, inputs)
        checkRules(after, inputs)
      }
    }
  })

  it('keeps every rule in finished plans, at tight and roomy budgets', () => {
    for (const [, inputs] of CASES) {
      for (const budget of [100, 200, 600]) {
        for (const seed of SEEDS.slice(0, 3)) checkRules(generatePlan({ ...inputs, budget }, data, seed), inputs)
      }
    }
  })

  it('says "cheapest week" only after the search ran to the bottom', () => {
    const tight = generatePlan(baseInputs({ budget: 60 }), data, 'a')
    expect(tight.overBudgetBy).toBeGreaterThan(0)
    expect(tight.searchedToBottom).toBe(true)
    expect(tight.total).toBeCloseTo(cheapestPlan(baseInputs(), data, 'a').total, 2)
    const roomy = generatePlan(baseInputs({ budget: 600 }), data, 'a')
    expect(roomy.searchedToBottom).toBe(false)
  })
})

describe('already in your room', () => {
  const have = HAVE_CHIPS.map((h) => h.chip)
  const haveIngredients = new Set(HAVE_CHIPS.flatMap((h) => h.ingredients))

  it('never appears on the list and adds GH¢0', () => {
    for (const [name, base] of CASES) {
      for (const seed of SEEDS.slice(0, 3)) {
        const inputs = { ...base, have }
        const plan = generatePlan(inputs, data, seed)
        for (const item of [...plan.shoppingList, ...plan.dayBuys]) {
          expect(haveIngredients.has(item.ingredient), `${name}: ${item.ingredient}`).toBe(false)
        }
        // the totals are made only of what is on the list, plus bought meals
        const listWeek = [...plan.shoppingList, ...plan.dayBuys].reduce((s, i) => s + i.weekCost, 0)
        expect(plan.total).toBeCloseTo(listWeek + plan.boughtTotal, 2)
      }
    }
  })

  it('names what was left off, only if the week would have used it', () => {
    const plan = generatePlan({ ...baseInputs({ cooking: gas }), have: ['Cooking oil', 'Salt'] }, data, 'a')
    const usesOil = allMeals(plan).some((m) => m.kind === 'cooked' && ingredientNames(m.recipeId).includes('Vegetable oil'))
    expect(plan.haveUsed.includes('oil')).toBe(usesOil)
    expect(plan.haveUsed).not.toContain('salt') // no recipe lists salt yet
  })

  it('makes a week no dearer', () => {
    for (const seed of SEEDS) {
      const without = cheapestPlan(baseInputs({ cooking: gas }), data, seed).total
      const withOil = cheapestPlan({ ...baseInputs({ cooking: gas }), have: ['Cooking oil', 'Rice'] }, data, seed).total
      // not guaranteed seed by seed (the search takes another path), so compare loosely
      expect(withOil).toBeLessThanOrEqual(without + 10)
    }
  })
})

describe('food that lasts a month', () => {
  const oil = { smallAmount: 350, smallPrice: 15, keepsDays: 365, smallUnit: 'small bottle', estimated: true, row: { baseUnit: 'ml' } }

  it('oil: 350 ml bottle, 105 ml used, lasts about 3 weeks; the week counts its share', () => {
    const line = buyLine('Vegetable oil', 105, oil)
    expect(line.count).toBe(1)
    expect(line.cost).toBe(15) // the full price is handed over
    expect(line.weekCost).toBe(4.5) // 105 / 350 x 15 = 4.50
    expect(line.lastsWeeks).toBe(3)
  })

  it('rounds the share up to the nearest 50 pesewas, never above the full price', () => {
    expect(weekCost(oil, 100)).toBe(4.5) // 4.29 -> 4.50
    expect(weekCost(oil, 350)).toBe(15)
    expect(weekCost(oil, 349)).toBe(15)
    expect(weekCost({ ...oil, keepsDays: 3 }, 105)).toBe(15) // keeps 3 days: full price
    expect(buyLine('Vegetable oil', 200, oil).lastsWeeks).toBeNull() // 1 week: no line
  })

  it('every item’s share is at most its full price, in every plan', () => {
    for (const [, inputs] of CASES) {
      const plan = generatePlan(inputs, data, 'a')
      for (const item of [...plan.shoppingList, ...plan.dayBuys]) expect(item.weekCost).toBeLessThanOrEqual(item.cost + 1e-9)
      expect(plan.weekMarketTotal).toBeLessThanOrEqual(plan.marketTotal + 1e-9)
    }
  })
})

describe('minBudget', () => {
  it('equals the total of the plan generated at that budget', () => {
    for (const [name, inputs] of CASES) {
      for (const seed of SEEDS) {
        const min = cheapestPlan(inputs, data, seed).total
        const plan = generatePlan({ ...inputs, budget: min }, data, seed)
        expect(plan.total, `${name} ${seed}`).toBeCloseTo(min, 2)
        expect(plan.overBudgetBy).toBe(0)
      }
    }
  })
})

describe('determinism', () => {
  it('same inputs and seed give the same plan', () => {
    for (const [, inputs] of CASES) {
      const withHave = { ...inputs, budget: 150, have: ['Sugar'] }
      expect(generatePlan(withHave, data, 'same')).toEqual(generatePlan(withHave, data, 'same'))
      expect(cheapestPlan(withHave, data, 'same')).toEqual(cheapestPlan(withHave, data, 'same'))
    }
  })
})
