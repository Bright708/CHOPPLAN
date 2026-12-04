import { describe, it, expect } from 'vitest'
import { generatePlan, swapMeal, groupByStall, MAX_SWAPS } from './generatePlan.js'
import { AVOID_CHIPS, isAllowed } from './filters.js'
import { makePriceBook, buyIngredient } from './pricing.js'
import { loadSheetData, baseInputs, allMeals } from './testData.js'

const data = loadSheetData()
const recipeById = new Map(data.recipes.map((r) => [r.id, r]))
const ingredientNames = (id) => data.ingredients.filter((i) => i.recipeId === id).map((i) => i.ingredient)
const SEEDS = ['a', 'b', 'c', 'legon', 'madina', 'x1', 'x2', 'x3']
const BUDGETS = [30, 150, 600]

// Independent statement of each chip, written from the spec table rather than reusing filters.js.
const violates = {
  'Pork': (r, names) => names.some((n) => /pork/i.test(n)),
  'Beef and goat': (r, names) => names.some((n) => /beef|goat/i.test(n)),
  'Chicken': (r, names) => names.some((n) => /chicken/i.test(n)),
  'Fish': (r, names) => r.contains.includes('fish') || names.some((n) => /fish|sardine/i.test(n)),
  'Eggs': (r, names) => r.contains.includes('egg') || names.includes('Eggs'),
  'Beans': (r, names) => r.contains.includes('beans') || names.some((n) => /beans/i.test(n)),
  'Okro': (r, names) => names.some((n) => /okro/i.test(n)),
  'Kontomire': (r, names) => names.some((n) => /kontomire/i.test(n)),
  'Spicy pepper': (r, names) => r.contains.includes('spicy') || names.some((n) => /fresh pepper|shito/i.test(n)),
}

// Plan-wide invariants that must hold for every plan, however it was made.
function checkInvariants(plan, inputs) {
  const meals = allMeals(plan)
  const people = Math.min(4, inputs.people)
  for (const m of meals) {
    const r = recipeById.get(m.recipeId)
    expect(r.status).not.toBe('Drop it')
    expect(isAllowed(r, ingredientNames(r.id), inputs)).toBe(true)
  }
  // the market list really is the sum of the cooked meals, rounded up
  const listTotal = Math.round(plan.shoppingList.reduce((s, i) => s + i.cost, 0) * 100) / 100
  expect(plan.total).toBeCloseTo(listTotal, 2)
  expect(plan.total).toBeGreaterThanOrEqual(plan.perServingTotal - 0.01)
  // leftovers
  for (const d of plan.days) {
    const lunch = d.meals.lunch
    if (lunch?.kind === 'leftover') {
      const prev = plan.days[d.index - 1].meals.dinner
      expect(lunch.leftoverFrom).toBe(d.index - 1)
      expect(prev.recipeId).toBe(lunch.recipeId)
      expect(recipeById.get(prev.recipeId).makesLeftovers).toBe(true)
      expect(prev.cookExtra).toBe(true)
      expect(prev.servings).toBe(people * 2)
    }
    const dinner = d.meals.dinner
    if (dinner?.cookExtra) {
      expect(plan.days[d.index + 1].meals.lunch.kind).toBe('leftover')
    } else if (dinner) {
      expect(dinner.servings).toBe(people)
    }
  }
}

describe('avoid list', () => {
  for (const chip of AVOID_CHIPS) {
    it(`never plans anything with ${chip}, at any budget`, () => {
      for (const budget of BUDGETS) {
        for (const seed of SEEDS.slice(0, 4)) {
          const inputs = baseInputs({ avoid: [chip], budget })
          const plan = generatePlan(inputs, data, seed)
          for (const m of allMeals(plan)) {
            const r = recipeById.get(m.recipeId)
            expect(violates[chip](r, ingredientNames(r.id)), `${chip}: ${r.id} ${r.name}`).toBe(false)
          }
          checkInvariants(plan, inputs)
        }
      }
    })
  }

  it('respects every chip at once plus free text, even when that costs more', () => {
    const inputs = baseInputs({ avoid: ['Fish', 'Eggs', 'Spicy pepper'], other: 'garden eggs, waakye', budget: 30 })
    for (const seed of SEEDS) {
      const plan = generatePlan(inputs, data, seed)
      for (const m of allMeals(plan)) {
        const r = recipeById.get(m.recipeId)
        for (const chip of inputs.avoid) expect(violates[chip](r, ingredientNames(r.id))).toBe(false)
        expect(ingredientNames(r.id).some((n) => /garden eggs|waakye/i.test(n))).toBe(false)
        expect(r.name.toLowerCase()).not.toContain('waakye')
      }
    }
  })

  it('"Something else?" matches ingredient names case-insensitively', () => {
    const plan = generatePlan(baseInputs({ other: 'RICE' }), data, 'a')
    for (const m of allMeals(plan)) expect(ingredientNames(m.recipeId)).not.toContain('Rice')
  })

  it('Eggs does not rule out garden eggs (a vegetable)', () => {
    const lightSoup = recipeById.get('D08') // has Garden eggs, no egg tag
    expect(isAllowed(lightSoup, ingredientNames('D08'), baseInputs({ avoid: ['Eggs'] }))).toBe(true)
  })
})

describe('cooking equipment', () => {
  it('rice cooker only never plans gas-burner meals', () => {
    const inputs = baseInputs({ cooking: { gas: false, riceCooker: true, electric: false, fridge: false } })
    const plan = generatePlan(inputs, data, 'a')
    for (const m of allMeals(plan)) expect(['Rice cooker', 'No cooking']).toContain(m.cooksWith)
    checkInvariants(plan, inputs)
  })

  it('an electric stove can cook gas-burner recipes', () => {
    const inputs = baseInputs({ cooking: { gas: false, riceCooker: false, electric: true, fridge: false } })
    const plan = generatePlan(inputs, data, 'a')
    expect(allMeals(plan).some((m) => m.cooksWith === 'Gas burner')).toBe(true)
  })

  it('skips recipes marked "Drop it"', () => {
    const dropped = { ...data, recipes: data.recipes.map((r) => (r.id === 'D01' ? { ...r, status: 'Drop it' } : r)) }
    for (const seed of SEEDS) {
      const plan = generatePlan(baseInputs(), dropped, seed)
      expect(allMeals(plan).some((m) => m.recipeId === 'D01')).toBe(false)
    }
  })
})

describe('leftover lunches', () => {
  it('every leftover lunch follows a leftover-making dinner cooked for double', () => {
    for (const people of [1, 2, 3, 4]) {
      for (const seed of SEEDS) {
        const inputs = baseInputs({ people })
        const plan = generatePlan(inputs, data, seed)
        checkInvariants(plan, inputs)
      }
    }
  })

  it('actually uses leftovers when lunch and dinner are both on', () => {
    const plan = generatePlan(baseInputs(), data, 'a')
    expect(allMeals(plan).filter((m) => m.kind === 'leftover').length).toBeGreaterThan(0)
  })

  it('a dinner on Sunday is never cooked extra (no Monday in this plan)', () => {
    for (const seed of SEEDS) expect(generatePlan(baseInputs(), data, seed).days[6].meals.dinner.cookExtra).toBe(false)
  })

  it('lunch without dinner uses Lunch recipes only, never leftovers', () => {
    const inputs = baseInputs({ meals: { breakfast: false, lunch: true, dinner: false } })
    for (const seed of SEEDS) {
      const plan = generatePlan(inputs, data, seed)
      for (const d of plan.days) {
        expect(d.meals.dinner).toBeNull()
        expect(d.meals.lunch.kind).toBe('cooked')
        expect(recipeById.get(d.meals.lunch.recipeId).meals).toContain('Lunch')
      }
    }
  })

  it('dinner without lunch is never cooked extra', () => {
    const plan = generatePlan(baseInputs({ meals: { breakfast: false, lunch: false, dinner: true } }), data, 'a')
    for (const d of plan.days) {
      expect(d.meals.lunch).toBeNull()
      expect(d.meals.dinner.cookExtra).toBe(false)
    }
  })
})

describe('variety', () => {
  it('no recipe is cooked more than twice, or on two days in a row', () => {
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        const plan = generatePlan(baseInputs({ budget }), data, seed)
        expect(plan.repeatsRelaxed).toBe(false)
        const cooked = allMeals(plan).filter((m) => m.kind === 'cooked')
        const byRecipe = new Map()
        for (const m of cooked) byRecipe.set(m.recipeId, [...(byRecipe.get(m.recipeId) || []), m.day])
        for (const [id, days] of byRecipe) {
          expect(days.length, id).toBeLessThanOrEqual(2)
          const sorted = [...days].sort((a, b) => a - b)
          for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1], id).toBeGreaterThan(1)
        }
      }
    }
  })

  it('has at least 4 different dinners', () => {
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        const plan = generatePlan(baseInputs({ budget }), data, seed)
        expect(new Set(plan.days.map((d) => d.meals.dinner.recipeId)).size).toBeGreaterThanOrEqual(4)
      }
    }
  })

  it('still fills every slot when very few recipes fit, and says repeats were relaxed', () => {
    const inputs = baseInputs({ cooking: { gas: false, riceCooker: true, electric: false, fridge: false } })
    const plan = generatePlan(inputs, data, 'a')
    for (const d of plan.days) for (const slot of ['breakfast', 'lunch', 'dinner']) expect(d.meals[slot]).not.toBeNull()
    expect(plan.repeatsRelaxed).toBe(true)
  })
})

describe('market list and money', () => {
  it('market total is at least the per-serving total (rounding only goes up)', () => {
    for (const seed of SEEDS) {
      for (const people of [1, 2, 4]) {
        const plan = generatePlan(baseInputs({ people, budget: 150 }), data, seed)
        expect(plan.total).toBeGreaterThanOrEqual(plan.perServingTotal)
        for (const item of plan.shoppingList) expect(item.buyAmount).toBeGreaterThanOrEqual(item.needed - 1e-9)
      }
    }
  })

  it('rounds packaged goods up to whole packs: 140 g of tomato paste is 2 sachets', () => {
    const priceOf = makePriceBook(data.prices)
    const item = buyIngredient('Tomato paste', 140, priceOf)
    expect(item.label).toBe('2 sachets')
    expect(item.buyAmount).toBe(140)
    expect(buyIngredient('Tomato paste', 141, priceOf).label).toBe('3 sachets')
    expect(buyIngredient('Eggs', 6, priceOf).label).toBe('6')
    expect(buyIngredient('Spaghetti', 600, priceOf).label).toBe('2 packs')
    expect(buyIngredient('Sardines', 1, priceOf).label).toBe('1 tin')
    expect(buyIngredient('Bread', 1.25, priceOf).label).toBe('2 loaves')
    expect(buyIngredient('Rice', 840, priceOf).label).toBe('900 g')
    expect(buyIngredient('Rice', 1250, priceOf).label).toBe('1.3 kg')
  })

  it('uses real Madina prices when present and fallback prices otherwise', () => {
    const priceOf = makePriceBook(data.prices)
    expect(priceOf('Rice').fallback).toBe(false)
    expect(priceOf('Rice').unitPrice).toBeCloseTo(14.7 / 1000)
    expect(priceOf('Onions').fallback).toBe(true)
    const plan = generatePlan(baseInputs(), data, 'a')
    expect(plan.usedFallbackPrices).toBe(true)
    // once every price is filled in, nothing is flagged
    const allPriced = { ...data, prices: data.prices.map((p) => ({ ...p, price: p.price ?? 5 })) }
    expect(generatePlan(baseInputs(), allPriced, 'a').usedFallbackPrices).toBe(false)
  })

  it('total is within budget whenever a fitting plan exists', () => {
    for (const people of [1, 2]) {
      // the cheapest plan the generator can find, across seeds
      const floor = Math.min(...SEEDS.map((s) => generatePlan(baseInputs({ people, budget: 1 }), data, s).total))
      for (const extra of [0, 5, 20, 60]) {
        const budget = Math.ceil(floor) + extra
        for (const seed of SEEDS) {
          const plan = generatePlan(baseInputs({ people, budget }), data, seed)
          expect(plan.total, `people ${people}, budget ${budget}, seed ${seed}`).toBeLessThanOrEqual(budget)
          expect(plan.overBudgetBy).toBe(0)
        }
      }
    }
  })

  it('when nothing fits, returns the cheapest plan it can with overBudgetBy', () => {
    const plan = generatePlan(baseInputs({ budget: 30 }), data, 'a')
    expect(plan.overBudgetBy).toBeGreaterThan(0)
    expect(plan.overBudgetBy).toBeCloseTo(plan.total - 30, 2)
    const roomy = generatePlan(baseInputs({ budget: 600 }), data, 'a')
    expect(plan.total).toBeLessThan(roomy.total)
  })

  it('groups the market list by stall and only shows Meat when needed', () => {
    const noMeat = generatePlan(baseInputs({ avoid: ['Chicken', 'Beef and goat'] }), data, 'a')
    expect(groupByStall(noMeat.shoppingList).map((g) => g.name)).not.toContain('Meat')
    const groups = groupByStall(noMeat.shoppingList)
    expect(groups.reduce((s, g) => s + g.items.length, 0)).toBe(noMeat.shoppingList.length)
    // a plan that needs chicken gets a Meat group
    const withChicken = generatePlan(baseInputs({ budget: 600, other: '' }), { ...data, recipes: data.recipes.filter((r) => r.id === 'D22' || !r.meals.includes('Dinner')) }, 'a')
    expect(groupByStall(withChicken.shoppingList).map((g) => g.name)).toContain('Meat')
  })
})

describe('determinism', () => {
  it('the same seed gives the same plan', () => {
    for (const seed of SEEDS) {
      const inputs = baseInputs({ budget: 150, people: 2 })
      expect(generatePlan(inputs, data, seed)).toEqual(generatePlan(inputs, data, seed))
    }
  })

  it('different seeds give different plans', () => {
    const plans = SEEDS.map((s) => JSON.stringify(generatePlan(baseInputs(), data, s).choices))
    expect(new Set(plans).size).toBeGreaterThan(1)
  })
})

describe('meals to plan', () => {
  it('turning breakfast off gives no breakfast slots and a lower total', () => {
    for (const seed of SEEDS) {
      for (const budget of [150, 600]) {
        const on = generatePlan(baseInputs({ budget }), data, seed)
        const off = generatePlan(baseInputs({ budget, meals: { breakfast: false, lunch: true, dinner: true } }), data, seed)
        for (const d of off.days) expect(d.meals.breakfast).toBeNull()
        expect(off.total, `seed ${seed} budget ${budget}`).toBeLessThan(on.total)
      }
    }
  })
})

describe('swaps', () => {
  const inputs = baseInputs({ budget: 250 })

  it('a swap changes that meal, updates the total and market list, and counts down', () => {
    const plan = generatePlan(inputs, data, 'a')
    const after = swapMeal(plan, 2, 'breakfast', inputs, data)
    expect(after.days[2].meals.breakfast.recipeId).not.toBe(plan.days[2].meals.breakfast.recipeId)
    expect(after.swapsUsed).toBe(1)
    expect(after.swapsLeft).toBe(MAX_SWAPS - 1)
    const listTotal = Math.round(after.shoppingList.reduce((s, i) => s + i.cost, 0) * 100) / 100
    expect(after.total).toBeCloseTo(listTotal, 2)
    expect(after.total).not.toBe(plan.total)
    checkInvariants(after, inputs)
  })

  it('allows 3 swaps per week, then refuses', () => {
    let plan = generatePlan(inputs, data, 'b')
    plan = swapMeal(plan, 0, 'dinner', inputs, data)
    plan = swapMeal(plan, 3, 'breakfast', inputs, data)
    plan = swapMeal(plan, 5, 'dinner', inputs, data)
    expect(plan.swapsLeft).toBe(0)
    expect(() => swapMeal(plan, 1, 'breakfast', inputs, data)).toThrow('No free swaps left this week.')
    checkInvariants(plan, inputs)
  })

  it('swapping a dinner that fed tomorrow\'s lunch re-runs the leftover link', () => {
    for (const seed of SEEDS) {
      const plan = generatePlan(inputs, data, seed)
      const d = plan.days.findIndex((day) => day.meals.dinner?.cookExtra)
      if (d < 0) continue
      const after = swapMeal(plan, d, 'dinner', inputs, data)
      checkInvariants(after, inputs)
      const newDinner = after.days[d].meals.dinner
      const nextLunch = after.days[d + 1].meals.lunch
      if (recipeById.get(newDinner.recipeId).makesLeftovers) {
        expect(nextLunch.kind).toBe('leftover')
        expect(nextLunch.recipeId).toBe(newDinner.recipeId)
      } else {
        expect(nextLunch.kind).toBe('cooked')
        expect(recipeById.get(nextLunch.recipeId).meals).toContain('Lunch')
      }
    }
  })

  it('swapping a leftover lunch cooks a fresh lunch and stops cooking extra the night before', () => {
    const plan = generatePlan(inputs, data, 'a')
    const d = plan.days.findIndex((day) => day.meals.lunch?.kind === 'leftover')
    expect(d).toBeGreaterThan(0)
    const after = swapMeal(plan, d, 'lunch', inputs, data)
    expect(after.days[d].meals.lunch.kind).toBe('cooked')
    expect(after.days[d - 1].meals.dinner.cookExtra).toBe(false)
    checkInvariants(after, inputs)
  })

  it('swaps never break the avoid list', () => {
    const avoidInputs = baseInputs({ avoid: ['Fish', 'Beans'], budget: 250 })
    let plan = generatePlan(avoidInputs, data, 'c')
    for (const [d, slot] of [[1, 'dinner'], [4, 'lunch'], [6, 'dinner']]) plan = swapMeal(plan, d, slot, avoidInputs, data)
    for (const m of allMeals(plan)) {
      const r = recipeById.get(m.recipeId)
      expect(violates.Fish(r, ingredientNames(r.id))).toBe(false)
      expect(violates.Beans(r, ingredientNames(r.id))).toBe(false)
    }
  })
})
