// The case that broke the app's promise on the live site: GH¢150, just me, three meals,
// gas burner only, no fridge, avoiding eggs. It came out at GH¢270 with "This is the cheapest
// week we could make", which was not true.
import { describe, it, expect } from 'vitest'
import { generatePlan, cheapestPlan } from './generatePlan.js'
import { loadSheetData, baseInputs } from './testData.js'
import { BUDGET, defaultInputs } from '../store/useStore.js'

const data = loadSheetData()
const SEEDS = ['a', 'b', 'c', 'legon', 'madina', 'x1', 'x2', 'x3']
const reported = baseInputs({
  budget: 150,
  people: 1,
  meals: { breakfast: true, lunch: true, dinner: true },
  cooking: { gas: true, riceCooker: false, electric: false, fridge: false },
  avoid: ['Eggs'],
})
const roundUpTen = (n) => Math.ceil(n / 10 - 1e-9) * 10

describe('the reported default case (GH¢150, 1 person, 3 meals, gas, no fridge, no eggs)', () => {
  it('fits GH¢150, or is honest about it and the Budget screen warns first', () => {
    const plans = SEEDS.map((seed) => generatePlan(reported, data, seed))
    const rows = plans.map((p, i) => ({
      seed: SEEDS[i],
      market: p.marketTotal,
      weekShare: p.weekMarketTotal,
      bought: p.boughtTotal,
      total: p.total,
    }))
    console.log('reported case:\n' + rows.map((r) => JSON.stringify(r)).join('\n'))
    for (const [i, p] of plans.entries()) {
      if (p.total <= 150) continue
      // "cheapest week we could make" only after the search ran to the bottom...
      expect(p.searchedToBottom).toBe(true)
      // ...and it really is the cheapest week this seed finds
      const min = cheapestPlan(reported, data, SEEDS[i]).total
      expect(p.total).toBeCloseTo(min, 2)
      // so the Budget screen says "This week starts at about GH¢…" before planning
      expect(150).toBeLessThan(min)
      const startsAt = roundUpTen(min)
      expect(generatePlan({ ...reported, budget: startsAt }, data, SEEDS[i]).overBudgetBy).toBe(0)
    }
  })
})

describe('the default answers', () => {
  it('start with a budget the week fits, so nobody sees the over-budget message', () => {
    expect(defaultInputs.budget).toBe(BUDGET.default)
    const seeds = [...SEEDS, ...Array.from({ length: 32 }, (_, i) => `seed-${i}`)]
    for (const seed of seeds) {
      const plan = generatePlan(defaultInputs, data, seed)
      expect(plan.overBudgetBy, `seed ${seed}: ${plan.total}`).toBe(0)
      expect(cheapestPlan(defaultInputs, data, seed).total).toBeLessThanOrEqual(BUDGET.default)
    }
  })
})
