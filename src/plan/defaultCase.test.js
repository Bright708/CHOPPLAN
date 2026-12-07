// The case that broke the app's promise on the live site: GH¢150, just me, three meals,
// gas burner only, no fridge, avoiding eggs. The budget is cash handed over this week.
import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan } from './generatePlan.js'
import { loadSheetData, baseInputs } from './testData.js'
import { BUDGET, THREE_MEALS_START, defaultInputs, migrateSaved } from '../store/useStore.js'

// The prices the live site plans with: the sheet, plus the night-market prices Bright checked.
const data = loadSheetData({ checked: true })
const SEEDS = ['a', 'b', 'c', 'legon', 'madina', 'x1', 'x2', 'x3']
const reported = baseInputs({
  budget: 150,
  people: 1,
  meals: { breakfast: true, lunch: true, dinner: true },
  cooking: { gas: true, riceCooker: false, electric: false, fridge: false },
  avoid: ['Eggs'],
})
const roundUpTen = (n) => Math.ceil(n / 10 - 1e-9) * 10

describe('the reported case (GH¢150, 1 person, 3 meals, gas, no fridge, no eggs)', () => {
  it('fits GH¢150, or is honest about it and the Budget screen warns first', () => {
    for (const seed of SEEDS) {
      const p = generatePlan(reported, data, seed)
      if (p.total <= 150) continue
      expect(p.overBudgetBy).toBeGreaterThan(0)
      // "cheapest week we could make" only after the search ran to the bottom...
      expect(p.searchedToBottom).toBe(true)
      // ...and it is the cheapest week this seed finds
      const min = cheapestPlan(reported, data, seed).total
      expect(p.total).toBeCloseTo(min, 2)
      // so the Budget screen says "This week starts at about GH¢…", and that budget fits
      const startsAt = roundUpTen(min)
      const atStart = generatePlan({ ...reported, budget: startsAt }, data, seed)
      expect(atStart.overBudgetBy).toBe(0)
      expect(atStart.total).toBeLessThanOrEqual(startsAt)
    }
  })
})

describe('the default answers', () => {
  it('start with a budget the week fits in cash: no over-budget message', () => {
    expect(defaultInputs.budget).toBe(BUDGET.default)
    expect(defaultInputs.have).toEqual([])
    expect(defaultInputs.avoid).toEqual([])
    const seeds = [...SEEDS, ...Array.from({ length: 24 }, (_, i) => `seed-${i}`)]
    for (const seed of seeds) {
      const plan = generatePlan(defaultInputs, data, seed)
      expect(plan.overBudgetBy, `seed ${seed}: ${plan.total}`).toBe(0)
      expect(plan.marketTotal + plan.boughtTotal).toBeLessThanOrEqual(BUDGET.default)
    }
  })

  it('default budget = the cheapest default week in cash at the default market, rounded up to 10', () => {
    expect(defaultInputs.market).toBe('night_market')
    const mins = SEEDS.map((seed) => cheapestPlan(defaultInputs, data, seed).total)
    expect(BUDGET.default).toBe(roundUpTen(Math.max(...mins)))
  })
})

describe('returning students on an old default budget', () => {
  const migrate = (inputs) => migrateSaved({ inputs, plan: null }, 5).inputs
  const three = { breakfast: true, lunch: true, dinner: true }

  it('move to the starting price for the meals they chose, so their week still fits', () => {
    expect(defaultInputs.meals).toEqual({ breakfast: true, lunch: false, dinner: true })
    expect(migrate({ budget: 230, meals: three }).budget).toBe(THREE_MEALS_START)
    expect(migrate({ budget: 220, meals: { breakfast: true, lunch: false, dinner: true } }).budget).toBe(BUDGET.default)
    expect(migrate({ budget: 300, meals: three }).budget).toBe(300) // their own choice stays
  })

  it('the three-meal starting price fits the cheapest three-meal week', () => {
    const inputs = { ...defaultInputs, meals: three }
    const mins = SEEDS.map((seed) => cheapestPlan(inputs, data, seed).total)
    expect(THREE_MEALS_START).toBe(roundUpTen(Math.max(...mins)))
  })
})
