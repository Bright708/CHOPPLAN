import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan, swapMeal, groupByStall, MAX_SWAPS, DAY_NAMES } from './generatePlan.js'
import { AVOID_CHIPS, isAllowed } from './filters.js'
import { makePriceBook, buyLine } from './pricing.js'
import { loadSheetData, baseInputs, allMeals } from './testData.js'

const data = loadSheetData()
const priceOf = makePriceBook(data)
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
  // money: market (trips + buys on the day) plus bought meals, and rounding only goes up
  const listTotal = [...plan.shoppingList, ...plan.dayBuys].reduce((s, i) => s + i.cost, 0)
  expect(plan.marketTotal).toBeCloseTo(listTotal, 2)
  const boughtTotal = meals.filter((m) => m.kind === 'bought').reduce((s, m) => s + m.cost, 0)
  expect(plan.boughtTotal).toBeCloseTo(boughtTotal, 2)
  // the budget is cash: the full market list plus bought meals, to the pesewa
  expect(plan.total).toBe(Math.round((plan.marketTotal + plan.boughtTotal) * 100) / 100)
  expect(plan.overBudgetBy).toBeCloseTo(Math.max(0, plan.total - plan.budget), 2)
  expect(plan.marketTotal).toBeGreaterThanOrEqual(plan.perServingTotal - 0.01)
  for (const m of meals.filter((m) => m.kind === 'bought')) expect(recipeById.get(m.recipeId).getIt).toBe('buy')
  for (const m of meals.filter((m) => m.kind === 'cooked')) expect(recipeById.get(m.recipeId).getIt).toBe('cook')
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
    // bought meals keep the sheet's "Cooks with" but need nothing to cook on
    for (const m of allMeals(plan)) if (m.kind !== 'bought') expect(['Rice cooker', 'No cooking']).toContain(m.cooksWith)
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
        expect(d.meals.lunch.kind).not.toBe('leftover')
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
        const cooked = allMeals(plan).filter((m) => m.kind !== 'leftover')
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
        for (const fridge of [false, true]) {
          const inputs = baseInputs({ people, budget: 150, cooking: { gas: true, riceCooker: false, electric: false, fridge } })
          const plan = generatePlan(inputs, data, seed)
          expect(plan.marketTotal).toBeGreaterThanOrEqual(plan.perServingTotal - 0.01)
          for (const item of [...plan.shoppingList, ...plan.dayBuys]) {
            expect(item.count * priceOf(item.ingredient).per).toBeGreaterThanOrEqual(item.needed - 1e-6)
          }
          checkInvariants(plan, inputs)
        }
      }
    }
  })

  it('counts in the buying units students pay for: whole heaps, cups and eggs', () => {
    // A heap of 5 tomatoes for GH¢10 is GH¢2 a tomato. Needing 6 tomatoes means 2 heaps: GH¢20
    // on the list, with about 4 left over.
    const at = (ingredient, price) =>
      makePriceBook({ ...data, prices: [{ ingredient, marketId: 'night_market', pricePerBuyUnit: price, perBuyUnit: null, status: 'students' }] }, 'night_market')(ingredient)
    const tomatoes = at('Fresh tomatoes', 10)
    expect(tomatoes.per).toBe(5)
    expect(tomatoes.unitPrice).toBe(2)
    const six = buyLine('Fresh tomatoes', 6, tomatoes)
    expect(six).toMatchObject({ count: 2, cost: 20, spare: 4, words: '2 heaps of tomatoes (about 10)' })
    expect(buyLine('Fresh tomatoes', 5, tomatoes)).toMatchObject({ count: 1, cost: 10, spare: 0 })
    // "6 eggs for GH¢10": GH¢1.67 an egg. Needing 7 means 7 eggs.
    const eggs = at('Eggs', 10 / 6)
    expect(Math.round(eggs.unitPrice * 100) / 100).toBe(1.67)
    expect(buyLine('Eggs', 7, eggs)).toMatchObject({ count: 7, words: '7 eggs', spare: 0 })
    expect(buyLine('Eggs', 7, eggs).cost).toBeCloseTo(11.67, 2)
    // the sheet's own units
    const line = (ing, amt) => buyLine(ing, amt, priceOf(ing))
    expect(line('Tomato paste', 2).words).toBe('2 sachets of tomato paste')
    expect(line('Tomato paste', 2.1).words).toBe('3 sachets of tomato paste')
    expect(line('Rice', 3.5).words).toBe('4 cups of rice')
    expect(line('Fresh pepper', 6)).toMatchObject({ words: '1 heap of pepper (about 10)', spare: 4 })
  })

  it('the market list never shows grams or kilos', () => {
    for (const seed of SEEDS.slice(0, 4)) {
      for (const fridge of [false, true]) {
        const plan = generatePlan(baseInputs({ cooking: { gas: true, riceCooker: true, electric: false, fridge } }), data, seed)
        for (const item of [...plan.shoppingList, ...plan.dayBuys]) {
          expect(item.words, item.ingredient).not.toMatch(/\d\s*(g|kg|ml|l|litres?|grams?)\b/i)
          expect(item.words).toMatch(/^\d+ /)
          expect(Number.isInteger(item.count)).toBe(true)
        }
      }
    }
  })

  it('says "(some prices are estimates)" until a price is checked at the chosen market', () => {
    expect(generatePlan(baseInputs({ market: 'madina' }), data, 'a').usedFallbackPrices).toBe(true)
    const checked = { ...data, prices: data.prices.map((p) => ({ ...p, status: 'checked by Bright' })) }
    expect(generatePlan(baseInputs({ market: 'madina' }), checked, 'a').usedFallbackPrices).toBe(false)
    // checked Madina prices are still estimates at the night market
    expect(generatePlan(baseInputs({ market: 'night_market' }), checked, 'a').usedFallbackPrices).toBe(true)
  })

  it('never invents a price: recipes needing a blank price are skipped', () => {
    const noKontomire = { ...data, prices: data.prices.map((p) => (p.ingredient === 'Kontomire' ? { ...p, pricePerBuyUnit: null } : p)) }
    for (const seed of SEEDS) {
      const plan = generatePlan(baseInputs(), noKontomire, seed)
      for (const m of allMeals(plan)) {
        if (m.kind !== 'bought') expect(ingredientNames(m.recipeId)).not.toContain('Kontomire')
      }
      expect([...plan.shoppingList, ...plan.dayBuys].some((i) => i.ingredient === 'Kontomire')).toBe(false)
    }
  })

  it('total is within budget whenever a fitting plan exists', () => {
    for (const people of [1, 2]) {
      for (const seed of SEEDS) {
        // the cheapest week the search finds with this seed
        const floor = cheapestPlan(baseInputs({ people }), data, seed).total
        for (const extra of [0, 0.5, 5, 20, 60]) {
          const budget = floor + extra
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
    const fridge = { gas: true, riceCooker: false, electric: false, fridge: true }
    const noMeat = generatePlan(baseInputs({ avoid: ['Chicken', 'Beef and goat'], cooking: fridge }), data, 'a')
    const groups = groupByStall(noMeat.shoppingList)
    expect(groups.map((g) => g.name)).not.toContain('Meat')
    expect(groups.reduce((s, g) => s + g.items.length, 0)).toBe(noMeat.shoppingList.length)
    // a plan that needs chicken gets a Meat group
    const chickenOnly = { ...data, recipes: data.recipes.filter((r) => r.id === 'D22' || !r.meals.includes('Dinner')) }
    const withChicken = generatePlan(baseInputs({ budget: 600, cooking: fridge }), chickenOnly, 'a')
    expect(groupByStall(withChicken.shoppingList).map((g) => g.name)).toContain('Meat')
  })
})

describe('bought meals', () => {
  const bought = (plan) => allMeals(plan).filter((m) => m.kind === 'bought')

  it('add nothing to the market list, add their outside price, and never make leftovers', () => {
    let seen = 0
    for (const seed of SEEDS) {
      for (const budget of [150, 300, 600]) {
        for (const people of [1, 3]) {
          const inputs = baseInputs({ budget, people })
          const plan = generatePlan(inputs, data, seed)
          checkInvariants(plan, inputs)
          const sum = bought(plan).reduce((s, m) => s + m.cost, 0)
          expect(plan.boughtTotal).toBeCloseTo(sum, 2)
          for (const m of bought(plan)) {
            seen++
            const r = recipeById.get(m.recipeId)
            expect(r.getIt).toBe('buy')
            expect(m.cost).toBeCloseTo(r.priceOutside * people, 2)
            expect(m.cookExtra).toBe(false)
            if (m.slot === 'dinner' && m.day < 6) expect(plan.days[m.day + 1].meals.lunch?.kind).not.toBe('leftover')
          }
          // the market list is exactly the cooked meals: no recipe that is only bought adds anything
          const cookedIngredients = new Set(
            allMeals(plan).filter((m) => m.kind === 'cooked').flatMap((m) => ingredientNames(m.recipeId)),
          )
          for (const i of [...plan.shoppingList, ...plan.dayBuys]) expect(cookedIngredients.has(i.ingredient), i.ingredient).toBe(true)
        }
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('a week of only bought meals has an empty market list', () => {
    const onlyBought = { ...data, recipes: data.recipes.filter((r) => r.getIt === 'buy') }
    const plan = generatePlan(baseInputs({ meals: { breakfast: false, lunch: true, dinner: true } }), onlyBought, 'a')
    expect(plan.shoppingList).toHaveLength(0)
    expect(plan.dayBuys).toHaveLength(0)
    expect(plan.marketTotal).toBe(0)
    expect(plan.total).toBe(plan.boughtTotal)
    expect(plan.total).toBeGreaterThan(0)
  })

  it('keeps to about one bought meal a day when there is something to cook on', () => {
    for (const seed of SEEDS) {
      for (const budget of BUDGETS) {
        const plan = generatePlan(baseInputs({ budget }), data, seed)
        for (const d of plan.days) {
          const n = Object.values(d.meals).filter((m) => m?.kind === 'bought').length
          expect(n, `seed ${seed} budget ${budget} ${d.name}`).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('with every cooker off, still fills each slot, with at least 4 different breakfasts', () => {
    const off = { gas: false, riceCooker: false, electric: false, fridge: false }
    for (const seed of SEEDS) {
      for (const budget of [100, 300, 600]) {
        const inputs = baseInputs({ budget, cooking: off })
        const plan = generatePlan(inputs, data, seed)
        for (const d of plan.days) {
          for (const slot of ['breakfast', 'lunch', 'dinner']) {
            const m = d.meals[slot]
            expect(m, `${d.name} ${slot}`).not.toBeNull()
            expect(m.kind === 'bought' || m.cooksWith === 'No cooking').toBe(true)
          }
        }
        expect(new Set(plan.days.map((d) => d.meals.breakfast.recipeId)).size).toBeGreaterThanOrEqual(4)
        checkInvariants(plan, inputs)
      }
    }
  })
})

describe('shopping trips', () => {
  const noFridge = { gas: true, riceCooker: true, electric: false, fridge: false }
  const cookedUses = (plan) =>
    allMeals(plan)
      .filter((m) => m.kind === 'cooked')
      .flatMap((m) => ingredientNames(m.recipeId).map((ing) => ({ ing, day: m.day })))

  it('without a fridge, nothing is eaten after it would have spoiled, at either market', () => {
    const KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    for (const [market, keys] of [['madina', ['sat', 'wed']], ['night_market', ['sat', 'tue', 'thu']]]) for (const seed of SEEDS) {
      for (const budget of [150, 600]) {
        const plan = generatePlan(baseInputs({ budget, cooking: noFridge, market }), data, seed)
        expect(plan.trips.map((t) => t.key)).toEqual(keys)
        const onTrip = (key, ing) => plan.shoppingList.some((i) => i.trip === key && i.ingredient === ing)
        // the trip that covers a day: the latest trip day on or before it
        const tripDays = keys.map((k) => KEYS.indexOf(k))
        const covering = (day) => tripDays.reduce((best, t) => ((day - t + 7) % 7 < (day - best + 7) % 7 ? t : best))
        for (const { ing, day } of cookedUses(plan)) {
          const keeps = priceOf(ing).keepsDays ?? Infinity
          const boughtThatDay = plan.dayBuys.some((b) => b.ingredient === ing && b.day === day)
          let age
          if (boughtThatDay) age = 0
          else {
            // dry food is on the first trip; fresh food on the trip that covers the day
            const t = keeps >= 7 ? tripDays[0] : covering(day)
            expect(onTrip(KEYS[t], ing), `${market}: ${ing} for ${DAY_NAMES[day]} is not on the ${KEYS[t]} trip`).toBe(true)
            age = (day - t + 7) % 7
          }
          expect(age, `${ing} eaten ${DAY_NAMES[day]}, ${age} days after buying, keeps ${keeps}`).toBeLessThan(keeps)
          if (ing === 'Kontomire') expect(age).toBeLessThanOrEqual(2)
        }
      }
    }
  })

  it('food that keeps one day (fresh fish, chicken) is bought on the day, not on a trip', () => {
    const fishAndChicken = { ...data, recipes: data.recipes.filter((r) => ['D10', 'D22'].includes(r.id) || !r.meals.includes('Dinner')) }
    const plan = generatePlan(baseInputs({ cooking: noFridge }), fishAndChicken, 'a')
    const oneDay = (i) => priceOf(i.ingredient).keepsDays <= 1
    expect(plan.shoppingList.some(oneDay)).toBe(false)
    expect(plan.dayBuys.filter(oneDay).length).toBeGreaterThan(0)
    for (const b of plan.dayBuys) {
      const meal = plan.days[b.day].meals[b.slot]
      expect(meal.kind).toBe('cooked')
      expect(ingredientNames(meal.recipeId)).toContain(b.ingredient)
    }
    expect(plan.dayBuys.find((b) => b.ingredient === 'Fresh fish').words).toMatch(/^\d+ fish$/)
  })

  it('with a fridge, there is one trip and nothing to buy on the day', () => {
    const plan = generatePlan(baseInputs({ cooking: { ...noFridge, fridge: true } }), data, 'a')
    expect(plan.trips.map((t) => t.key)).toEqual(['all'])
    expect(plan.dayBuys).toHaveLength(0)
    expect(plan.shoppingList.every((i) => i.trip === 'all')).toBe(true)
  })

  it('counts each trip on its own, and the budget uses those rounded counts', () => {
    for (const seed of SEEDS) {
      const plan = generatePlan(baseInputs({ cooking: noFridge }), data, seed)
      for (const t of plan.trips) {
        const items = plan.shoppingList.filter((i) => i.trip === t.key)
        expect(t.total).toBeCloseTo(items.reduce((s, i) => s + i.cost, 0), 2)
      }
      const sameWithFridge = generatePlan({ ...plan.inputs, cooking: { ...noFridge, fridge: true } }, data, seed)
      // splitting can only round up more, never less, for the same meals
      if (JSON.stringify(sameWithFridge.choices) === JSON.stringify(plan.choices)) {
        expect(plan.marketTotal).toBeGreaterThanOrEqual(sameWithFridge.marketTotal - 0.01)
      }
    }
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
        expect(nextLunch.kind).not.toBe('leftover')
        expect(recipeById.get(nextLunch.recipeId).meals).toContain('Lunch')
      }
    }
  })

  it('swapping a leftover lunch cooks a fresh lunch and stops cooking extra the night before', () => {
    const plan = generatePlan(inputs, data, 'a')
    const d = plan.days.findIndex((day) => day.meals.lunch?.kind === 'leftover')
    expect(d).toBeGreaterThan(0)
    const after = swapMeal(plan, d, 'lunch', inputs, data)
    expect(after.days[d].meals.lunch.kind).not.toBe('leftover')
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
