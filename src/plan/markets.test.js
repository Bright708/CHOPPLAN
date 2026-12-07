import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan, priceChoices, tripPlan } from './generatePlan.js'
import { makePriceBook } from './pricing.js'
import { loadSheetData, baseInputs } from './testData.js'
import { copyPricesTo, COPIED_STATUS } from '../data/normalize.js'
import { DEFAULT_MARKETS, marketOf } from '../data/markets.js'

const data = loadSheetData()
const noFridge = { gas: true, riceCooker: false, electric: false, fridge: false }
const SEEDS = ['a', 'b', 'legon']

// The night market's own rows, as the database has them after the migration: copies of Madina.
const toModel = (rows) => rows.map((p) => ({ ...p, marketId: p.market_id, priceStatus: p.price_status }))
const nightCopies = toModel(copyPricesTo(data.prices.filter((p) => p.marketId === 'madina'), 'night_market'))

describe('markets', () => {
  it('the night market is the default, with three fresh trips; Madina has two', () => {
    expect(marketOf(data, undefined).id).toBe('night_market')
    expect(tripPlan(marketOf(data, 'night_market'), false).trips.map((t) => t.day)).toEqual(['Saturday', 'Tuesday', 'Thursday'])
    expect(tripPlan(marketOf(data, 'madina'), false).trips.map((t) => t.day)).toEqual(['Saturday', 'Wednesday'])
    expect(tripPlan(marketOf(data, 'night_market'), true).trips).toHaveLength(1)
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
    const custom = { ...data, markets: [...DEFAULT_MARKETS, { id: 'hall', name: 'Hall shop', shortName: 'hall shop', sort: 3, freshTripDays: [1, 5] }] }
    const plan = generatePlan(baseInputs({ cooking: noFridge, market: 'hall' }), custom, 'a')
    expect(plan.trips.map((t) => t.key)).toEqual(['mon', 'fri'])
    expect(plan.market.name).toBe('Hall shop')
  })

  it('switching market changes the trip count and the totals', () => {
    const withNight = { ...data, prices: [...data.prices, ...nightCopies.map((p) => ({ ...p, price: p.price * 1.5, smallUnitPrice: p.smallUnitPrice * 1.5 }))] }
    for (const seed of SEEDS) {
      const madina = generatePlan(baseInputs({ cooking: noFridge, market: 'madina' }), withNight, seed)
      const night = generatePlan(baseInputs({ cooking: noFridge, market: 'night_market' }), withNight, seed)
      expect(madina.trips).toHaveLength(2)
      expect(night.trips).toHaveLength(3)
      expect(night.total).not.toBeCloseTo(madina.total, 1)
      expect(madina.market.id).toBe('madina')
      expect(night.market.id).toBe('night_market')
      // and the cheapest week (minBudget) is worked out for the chosen market too
      expect(cheapestPlan(baseInputs({ cooking: noFridge, market: 'night_market' }), withNight, seed).total).toBeGreaterThan(
        cheapestPlan(baseInputs({ cooking: noFridge, market: 'madina' }), withNight, seed).total,
      )
    }
  })

  it('no Madina price is ever used for a night-market plan once a night-market price exists', () => {
    // night-market prices that differ from Madina's for every ingredient
    const night = nightCopies.map((p) => ({ ...p, price: p.price === null ? null : p.price * 2, smallUnitPrice: p.smallUnitPrice === null ? null : p.smallUnitPrice * 2, priceStatus: 'students (4 reports)' }))
    const both = { ...data, prices: [...data.prices, ...night] }
    const nightRow = new Map(night.map((p) => [p.ingredient, p]))
    for (const seed of SEEDS) {
      const plan = generatePlan(baseInputs({ cooking: noFridge, market: 'night_market' }), both, seed)
      for (const line of [...plan.shoppingList, ...plan.dayBuys]) {
        expect(line.cost, line.ingredient).toBeCloseTo(line.count * nightRow.get(line.ingredient).smallUnitPrice, 2)
        expect(line.fromStudents).toBe(true)
      }
      expect(plan.allStudentPrices).toBe(true)
      expect(plan.usedFallbackPrices).toBe(false)
      // the same meals at Madina cost half as much per line
      const atMadina = priceChoices(plan.choices, { ...plan.inputs, market: 'madina' }, both, seed)
      expect(atMadina.allStudentPrices).toBe(false)
    }
  })

  it('an ingredient with no night-market price yet uses the Madina price, as an estimate', () => {
    const priceOf = makePriceBook(data.prices, 'night_market') // no night rows at all
    const rice = priceOf('Rice')
    expect(rice.marketId).toBe('madina')
    expect(rice.estimated).toBe(true)
    expect(rice.fromStudents).toBe(false)
    // a copied row is an estimate too
    const copied = makePriceBook([...data.prices, ...nightCopies], 'night_market')('Rice')
    expect(copied.marketId).toBe('night_market')
    expect(copied.row.priceStatus).toBe(COPIED_STATUS)
    expect(copied.estimated).toBe(true)
  })
})
