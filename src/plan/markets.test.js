import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan, priceChoices, tripPlan } from './generatePlan.js'
import { makePriceBook } from './pricing.js'
import { loadSheetData, baseInputs } from './testData.js'
import { DEFAULT_MARKETS, marketOf, marketLabel, marketPhrase } from '../data/markets.js'

const data = loadSheetData() // the sheet: Madina prices, nothing yet at the night market
const noFridge = { gas: true, riceCooker: false, electric: false, fridge: false }
const SEEDS = ['a', 'b', 'legon']
const madinaRows = data.prices.filter((p) => p.marketId === 'madina')

// Night-market prices for every ingredient, `factor` times Madina's.
const nightAt = (factor, status = 'students') =>
  madinaRows.map((p) => ({ ...p, marketId: 'night_market', pricePerBuyUnit: p.pricePerBuyUnit === null ? null : p.pricePerBuyUnit * factor, status }))
const withNight = (rows) => ({ ...data, prices: [...madinaRows, ...rows] })

describe('markets', () => {
  it('the night market is the default, with three fresh trips; Madina has two', () => {
    expect(marketOf(data, undefined).id).toBe('night_market')
    expect(tripPlan(marketOf(data, 'night_market'), false).trips.map((t) => t.day)).toEqual(['Saturday', 'Tuesday', 'Thursday'])
    expect(tripPlan(marketOf(data, 'madina'), false).trips.map((t) => t.day)).toEqual(['Saturday', 'Wednesday'])
    expect(tripPlan(marketOf(data, 'night_market'), true).trips).toHaveLength(1)
  })

  it('names read right on a button and in a sentence', () => {
    expect(data.markets.map(marketLabel)).toEqual(['Night market', 'Madina'])
    expect(data.markets.map(marketPhrase)).toEqual(['the night market', 'Madina'])
  })

  it('trip notes say what each trip covers', () => {
    const notes = tripPlan(marketOf(data, 'night_market'), false).trips.map((t) => t.note)
    expect(notes).toEqual([
      'Dry food for the whole week, and fresh food until Monday.',
      'Fresh food for Tuesday to Wednesday.',
      'Fresh food for Thursday to Friday.',
    ])
    expect(tripPlan(marketOf(data, 'madina'), false).trips.map((t) => t.note)).toEqual([
      'Dry food for the whole week, and fresh food until Tuesday.',
      'Fresh food for Wednesday to Friday.',
    ])
  })

  it('trip days come from the market row, not from code', () => {
    const custom = { ...data, markets: [...DEFAULT_MARKETS, { id: 'hall', name: 'Hall shop', shortName: 'the hall shop', sort: 3, freshTripDays: [1, 5] }] }
    const plan = generatePlan(baseInputs({ cooking: noFridge, market: 'hall' }), custom, 'a')
    expect(plan.trips.map((t) => t.key)).toEqual(['mon', 'fri'])
    expect(plan.market.name).toBe('Hall shop')
  })

  it('switching market changes the trip count and the totals', () => {
    const both = withNight(nightAt(1.5))
    for (const seed of SEEDS) {
      const madina = generatePlan(baseInputs({ cooking: noFridge, market: 'madina' }), both, seed)
      const night = generatePlan(baseInputs({ cooking: noFridge, market: 'night_market' }), both, seed)
      expect(madina.trips).toHaveLength(2)
      expect(night.trips).toHaveLength(3)
      expect(night.total).not.toBeCloseTo(madina.total, 1)
      expect(madina.market.id).toBe('madina')
      expect(night.market.id).toBe('night_market')
      // and the cheapest week (minBudget, the budget warning) is worked out for the chosen market too
      expect(cheapestPlan(baseInputs({ cooking: noFridge, market: 'night_market' }), both, seed).total).toBeGreaterThan(
        cheapestPlan(baseInputs({ cooking: noFridge, market: 'madina' }), both, seed).total,
      )
    }
  })

  it('no Madina price is ever used for a night-market plan once a night-market price exists', () => {
    const night = nightAt(2)
    const nightRow = new Map(night.map((p) => [p.ingredient, p]))
    const both = withNight(night)
    for (const seed of SEEDS) {
      const plan = generatePlan(baseInputs({ cooking: noFridge, market: 'night_market' }), both, seed)
      for (const line of [...plan.shoppingList, ...plan.dayBuys]) {
        expect(line.cost, line.ingredient).toBeCloseTo(line.count * nightRow.get(line.ingredient).pricePerBuyUnit, 2)
        expect(line.fromStudents).toBe(true)
      }
      expect(plan.allStudentPrices).toBe(true)
      expect(plan.usedFallbackPrices).toBe(false)
      const atMadina = priceChoices(plan.choices, { ...plan.inputs, market: 'madina' }, both, seed)
      expect(atMadina.allStudentPrices).toBe(false)
    }
  })

  it("a missing night-market price uses Madina's, as an estimate; a night-market heap size is used with its own price", () => {
    const priceOf = makePriceBook(data, 'night_market') // night rows are there, all 'missing'
    expect(data.prices.filter((p) => p.marketId === 'night_market').every((p) => p.pricePerBuyUnit === null && p.status === 'missing')).toBe(true)
    const rice = priceOf('Rice')
    expect(rice).toMatchObject({ marketId: 'madina', estimated: true, fromStudents: false, price: 3.7 })
    expect(generatePlan(baseInputs({ market: 'night_market' }), data, 'a').usedFallbackPrices).toBe(true)
    // onions: Bright found heaps of 2 for GH¢5 at both markets; carrots have no night price, so
    // Madina's heap of 3 for GH¢13 stands in, heap size and all
    const checked = loadSheetData({ checked: true })
    expect(makePriceBook(checked, 'madina')('Onions')).toMatchObject({ per: 2, price: 5, unitPrice: 2.5, estimated: false })
    expect(makePriceBook(checked, 'night_market')('Onions')).toMatchObject({ per: 2, price: 5, unitPrice: 2.5, estimated: false })
    expect(makePriceBook(checked, 'night_market')('Carrots')).toMatchObject({ marketId: 'madina', per: 3, price: 13, estimated: true })
    expect(makePriceBook(checked, 'night_market')('Eggs')).toMatchObject({ per: 1, price: 3, estimated: false })
    expect(makePriceBook(checked, 'madina')('Seasoning cube')).toMatchObject({ per: 1, price: 1, estimated: false })
    expect(makePriceBook(checked, 'night_market')('Fresh pepper')).toMatchObject({ per: 10, price: 5, unitPrice: 0.5 })
  })
})

describe('whole heaps on the market list', () => {
  // Two jollof dinners for 1 person: Monday's is cooked double for Tuesday's leftover lunch,
  // Wednesday's is not (Thursday's lunch was swapped away). Jollof needs 1.25 tomatoes a plate.
  const jollof = data.recipes.find((r) => r.id === 'D01')
  const choices = {
    breakfast: Array(7).fill(null),
    lunch: Array(7).fill(null),
    dinner: ['D01', null, 'D01', null, null, null, null],
    noLeftover: [false, false, false, true, false, false, false],
  }
  const inputs = (over) => baseInputs({ meals: { breakfast: false, lunch: true, dinner: true }, ...over })
  const tomatoLines = (plan) => [...plan.shoppingList, ...plan.dayBuys].filter((l) => l.ingredient === 'Fresh tomatoes')

  it('the recipe is what the test thinks it is', () => {
    expect(jollof.makesLeftovers).toBe(true)
    expect(data.ingredients.find((i) => i.recipeId === 'D01' && i.ingredient === 'Fresh tomatoes').amount).toBe(1.25)
  })

  it('with a fridge: 2.5 + 1.25 = 3.75 tomatoes is one heap of 5, about 1 left over', () => {
    const plan = priceChoices(choices, inputs({ market: 'madina', cooking: { ...noFridge, fridge: true } }), data)
    expect(plan.days[1].meals.lunch.kind).toBe('leftover')
    expect(plan.days[0].meals.dinner.servings).toBe(2)
    expect(plan.days[2].meals.dinner.servings).toBe(1)
    const [line] = tomatoLines(plan)
    expect(tomatoLines(plan)).toHaveLength(1)
    expect(line).toMatchObject({ needed: 3.75, count: 1, words: '1 heap of tomatoes (about 5)', cost: 8, spare: 1 })
  })

  it('without a fridge at the night market: a heap on Saturday and a heap on Tuesday', () => {
    const plan = priceChoices(choices, inputs({ market: 'night_market', cooking: noFridge }), loadSheetData({ checked: true }))
    const lines = tomatoLines(plan)
    expect(lines.map((l) => [l.trip, l.needed, l.count, l.cost])).toEqual([
      ['sat', 2.5, 1, 10],
      ['tue', 1.25, 1, 10],
    ])
    expect(lines.map((l) => l.spare)).toEqual([3, 4]) // 2.5 and 3.75 left, rounded
    expect(lines.every((l) => !l.estimated)).toBe(true)
  })
})
