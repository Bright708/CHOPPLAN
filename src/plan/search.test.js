// The search on cash, the single-use rule, food already in the room, what carries over to next
// week, the budget floor, variety and determinism.
import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan, searchOnce, priceChoices, rebudget } from './generatePlan.js'
import { isAllowed, HAVE_CHIPS, chipIngredients } from './filters.js'
import { buyLine, makePriceBook, canCarry } from './pricing.js'
import { carryOverFrom, applyCarryOver } from './carryOver.js'
import { runPlanner } from './runPlanner.js'
import { loadSheetData, baseInputs, allMeals } from './testData.js'

const data = loadSheetData()
const priceOf = makePriceBook(data.prices)
const recipeById = new Map(data.recipes.map((r) => [r.id, r]))
const ingredientNames = (id) => data.ingredients.filter((i) => i.recipeId === id).map((i) => i.ingredient)
const SEEDS = ['a', 'b', 'c', 'legon', 'madina', 'x1']
const gas = { gas: true, riceCooker: false, electric: false, fridge: false }
const none = { gas: false, riceCooker: false, electric: false, fridge: false }
const cash = (p) => Math.round((p.marketTotal + p.boughtTotal) * 100) / 100

const CASES = [
  ['defaults', baseInputs({ cooking: gas })],
  ['no eggs', baseInputs({ cooking: gas, avoid: ['Eggs'] })],
  ['2 people', baseInputs({ cooking: gas, people: 2 })],
  ['lunch and dinner', baseInputs({ cooking: gas, meals: { breakfast: false, lunch: true, dinner: true } })],
  ['no cooker', baseInputs({ cooking: none })],
  ['fridge, no fish or beans', baseInputs({ cooking: { ...gas, fridge: true }, avoid: ['Fish', 'Beans'] })],
  ['pantry', baseInputs({ cooking: gas, have: ['Cooking oil', 'Sugar', 'Milk powder', 'Seasoning cubes', 'Gari'] })],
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

describe('the budget is cash', () => {
  it('the Week header total equals the market list plus bought meals, to the pesewa', () => {
    for (const [, inputs] of CASES) {
      for (const seed of SEEDS.slice(0, 3)) {
        const plan = generatePlan({ ...inputs, budget: 200 }, data, seed)
        const list = [...plan.shoppingList, ...plan.dayBuys].reduce((s, i) => s + i.cost, 0)
        const sellers = allMeals(plan).filter((m) => m.kind === 'bought').reduce((s, m) => s + m.cost, 0)
        expect(plan.marketTotal).toBe(Math.round(list * 100) / 100)
        expect(plan.boughtTotal).toBe(Math.round(sellers * 100) / 100)
        expect(plan.total).toBe(cash(plan))
        // the trips (shown on the Market list's tabs) add up to the market total too
        const trips = plan.trips.reduce((s, t) => s + t.total, 0) + plan.dayBuys.reduce((s, b) => s + b.cost, 0)
        expect(Math.round(trips * 100) / 100).toBe(plan.marketTotal)
      }
    }
  })

  it('never returns a plan over budget in cash without the over-budget message', () => {
    for (const [name, inputs] of CASES) {
      for (const budget of [100, 150, 200, 220, 250, 300, 450]) {
        for (const seed of SEEDS.slice(0, 3)) {
          const plan = generatePlan({ ...inputs, budget }, data, seed)
          if (cash(plan) > budget) {
            expect(plan.overBudgetBy, `${name} ${budget} ${seed}`).toBeGreaterThan(0)
            expect(plan.searchedToBottom).toBe(true) // so "cheapest week we could make" is true
          } else {
            expect(plan.overBudgetBy).toBe(0)
          }
        }
      }
    }
  })
})

describe('local search', () => {
  it('never raises cash and never breaks a rule', () => {
    for (const [name, inputs] of CASES) {
      for (const seed of SEEDS) {
        const { before, after, tidied } = searchOnce(inputs, data, seed)
        expect(after.total, `${name} ${seed}`).toBeLessThanOrEqual(before.total + 1e-9)
        expect(tidied.total, `${name} ${seed}`).toBeLessThanOrEqual(after.total + 1e-9)
        // the tidy pass only ever cuts the single-use score
        expect(tidied.penalty).toBeLessThanOrEqual(after.penalty + 1e-9)
        for (const p of [before, after, tidied]) checkRules(p, inputs)
      }
    }
  })

  it('keeps every rule in finished plans, at tight and roomy budgets', () => {
    for (const [, inputs] of CASES) {
      for (const budget of [100, 220, 600]) {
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

describe('an expensive item bought for one meal', () => {
  it('is only ever flagged when one meal uses it, it costs over GH¢10, and some is left', () => {
    let flagged = 0
    for (const [, inputs] of CASES) {
      for (const seed of SEEDS.slice(0, 3)) {
        const plan = generatePlan({ ...inputs, budget: 600 }, data, seed)
        const cooked = allMeals(plan).filter((m) => m.kind === 'cooked')
        for (const meal of cooked) {
          for (const u of meal.singleUse || []) {
            flagged++
            const users = cooked.filter((m) => ingredientNames(m.recipeId).includes(u.ingredient))
            expect(users).toHaveLength(1)
            const lines = [...plan.shoppingList, ...plan.dayBuys].filter((l) => l.ingredient === u.ingredient)
            expect(lines.reduce((s, l) => s + l.cost, 0)).toBeGreaterThan(10)
            const info = priceOf(u.ingredient)
            expect(lines.reduce((s, l) => s + l.count * info.smallAmount - l.needed, 0)).toBeGreaterThan(0)
            if (u.alsoIn) expect(data.recipes.find((r) => r.name === u.alsoIn && ingredientNames(r.id).includes(u.ingredient))).toBeTruthy()
          }
        }
      }
    }
    expect(flagged).toBeGreaterThan(0) // the check above ran on real cases
  })

  it('cheapest weeks buy fewer such items than the first week the search starts from', () => {
    let start = 0
    let end = 0
    for (const [, inputs] of CASES) {
      for (const seed of SEEDS) {
        const { before, tidied } = searchOnce(inputs, data, seed)
        start += before.penalty
        end += tidied.penalty
      }
    }
    expect(end).toBeLessThan(start)
  })
})

describe('already in your room', () => {
  const have = [...HAVE_CHIPS.map((h) => h.chip), 'Tom brown', 'Palm oil']
  const haveIngredients = new Set(have.flatMap(chipIngredients))

  it('never appears on the list and adds GH¢0', () => {
    for (const [name, base] of CASES) {
      for (const seed of SEEDS.slice(0, 3)) {
        const plan = generatePlan({ ...base, have }, data, seed)
        for (const item of [...plan.shoppingList, ...plan.dayBuys]) {
          expect(haveIngredients.has(item.ingredient), `${name}: ${item.ingredient}`).toBe(false)
        }
        expect(plan.total).toBe(cash(plan))
      }
    }
  })

  it('names what was left off, only if the week would have used it', () => {
    const plan = generatePlan({ ...baseInputs({ cooking: gas }), have: ['Cooking oil', 'Salt'] }, data, 'a')
    const usesOil = allMeals(plan).some((m) => m.kind === 'cooked' && ingredientNames(m.recipeId).includes('Vegetable oil'))
    expect(plan.haveUsed.includes('oil')).toBe(usesOil)
    expect(plan.haveUsed).not.toContain('salt') // no recipe lists salt yet
  })
})

describe('left over for next week', () => {
  it('never lists an opened tin or sachet, or anything that keeps under 30 days', () => {
    let listed = 0
    for (const [, inputs] of CASES) {
      for (const budget of [220, 600]) {
        for (const seed of SEEDS) {
          const plan = generatePlan({ ...inputs, budget }, data, seed)
          for (const l of plan.leftovers) {
            listed++
            const info = priceOf(l.ingredient)
            expect(canCarry(info), l.ingredient).toBe(true)
            expect(info.keepsDays).toBeGreaterThanOrEqual(30)
            expect(info.smallUnit).not.toMatch(/tin|can|sachet/i)
            expect(['Corned beef', 'Sardines', 'Tomato paste', 'Milk powder', 'Milo', 'Bread']).not.toContain(l.ingredient)
          }
        }
      }
    }
    expect(listed).toBeGreaterThan(0)
  })

  it('pre-ticked items are left off the new list, and the total drops by their price', () => {
    for (const [name, inputs] of CASES) {
      const week1 = generatePlan({ ...inputs, budget: 300 }, data, 'carry')
      if (!week1.leftovers.length) continue
      const carry = carryOverFrom(week1, new Date(2026, 11, 5))
      const next = applyCarryOver(carry, inputs.have || [], new Date(2026, 11, 12))
      const carried = new Set(next.carry.ticked.flatMap(chipIngredients))
      // the same meals, priced with last week's leftovers already in the room
      const week2 = priceChoices(week1.choices, { ...inputs, have: next.have }, data, 'carry')
      const lines = [...week2.shoppingList, ...week2.dayBuys]
      for (const l of lines) expect(carried.has(l.ingredient), `${name}: ${l.ingredient}`).toBe(false)
      const theirPrice = [...week1.shoppingList, ...week1.dayBuys].filter((l) => carried.has(l.ingredient)).reduce((s, l) => s + l.cost, 0)
      expect(week2.total, name).toBeCloseTo(week1.total - theirPrice, 2)
      expect(theirPrice).toBeGreaterThan(0)
    }
  })

  it('carries over on a later day within 14 days, once, and never on the same day', () => {
    const plan = { leftovers: [{ chip: 'Sugar' }, { chip: 'Palm oil' }, { chip: 'Sugar' }] }
    const carry = carryOverFrom(plan, new Date(2026, 11, 5))
    expect(carry.chips).toEqual(['Sugar', 'Palm oil'])
    expect(applyCarryOver(carry, [], new Date(2026, 11, 5))).toBeNull() // same day: nothing bought yet
    expect(applyCarryOver(carry, [], new Date(2026, 11, 20))).toBeNull() // 15 days later
    const next = applyCarryOver(carry, ['Rice', 'Sugar'], new Date(2026, 11, 12))
    expect(next.have).toEqual(['Rice', 'Sugar', 'Palm oil'])
    expect(next.carry.ticked).toEqual(['Palm oil'])
    expect(applyCarryOver(next.carry, [], new Date(2026, 11, 13))).toBeNull() // once only
  })
})

describe('lasts about N weeks', () => {
  it('oil: 350 ml bottle, 105 ml used, lasts about 3 weeks; the budget still counts the full price', () => {
    const oil = { smallAmount: 350, smallPrice: 15, keepsDays: 365, smallUnit: 'small bottle', estimated: true, row: { baseUnit: 'ml' } }
    const line = buyLine('Vegetable oil', 105, oil)
    expect(line.cost).toBe(15)
    expect(line.lastsWeeks).toBe(3)
    expect(line).not.toHaveProperty('weekCost')
    expect(buyLine('Vegetable oil', 200, oil).lastsWeeks).toBeNull()
  })
})

describe('minBudget', () => {
  it('a plan at the cheapest week’s total fits, and comes to no more than it', () => {
    for (const [name, inputs] of CASES) {
      for (const seed of SEEDS) {
        const min = cheapestPlan(inputs, data, seed).total
        const plan = generatePlan({ ...inputs, budget: min }, data, seed)
        expect(plan.total, `${name} ${seed}`).toBeLessThanOrEqual(min + 1e-9)
        expect(plan.overBudgetBy).toBe(0)
      }
    }
  })

  it('below the cheapest week, the remembered cheapest week is exactly what generatePlan gives', () => {
    for (const [, inputs] of CASES.slice(0, 4)) {
      const min = cheapestPlan(inputs, data, 'a')
      const budget = Math.floor(min.total) - 20
      expect(rebudget(min, { ...inputs, budget })).toEqual(generatePlan({ ...inputs, budget }, data, 'a'))
      runPlanner({ inputs: { ...inputs, budget }, data, seed: 'a', cheapest: true })
      expect(runPlanner({ inputs: { ...inputs, budget }, data, seed: 'a' })).toEqual(generatePlan({ ...inputs, budget }, data, 'a'))
    }
  })
})

describe('determinism', () => {
  it('same inputs and seed give the same plan', () => {
    for (const [, inputs] of CASES) {
      const withHave = { ...inputs, budget: 150, have: [...(inputs.have || []), 'Tom brown'] }
      expect(generatePlan(withHave, data, 'same')).toEqual(generatePlan(withHave, data, 'same'))
      expect(cheapestPlan(withHave, data, 'same')).toEqual(cheapestPlan(withHave, data, 'same'))
    }
  })
})
