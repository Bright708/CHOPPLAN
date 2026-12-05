// The two cases from testing the live site after round 1 (1 person, 3 meals, gas burner, no
// fridge). The budget is cash: what the student hands over this week, at the market and to
// sellers. A plan whose cash is over budget must always say so.
import { describe, it, expect } from 'vitest'
import { generatePlan } from './generatePlan.js'
import { loadSheetData, baseInputs } from './testData.js'
import { BUDGET } from '../store/useStore.js'

const data = loadSheetData()
const SEEDS = ['a', 'b', 'c', 'legon', 'madina', 'x1', 'x2', 'x3']
const gas = { gas: true, riceCooker: false, electric: false, fridge: false }
const cashOf = (p) => Math.round((p.marketTotal + p.boughtTotal) * 100) / 100

const CASES = [
  ['defaults, nothing changed', baseInputs({ budget: BUDGET.default, cooking: gas })],
  ['GH¢150, no eggs', baseInputs({ budget: 150, cooking: gas, avoid: ['Eggs'] })],
]

describe('cash handed over', () => {
  for (const [name, inputs] of CASES) {
    it(`${name}: over budget in cash only ever with the over-budget message`, () => {
      const rows = SEEDS.map((seed) => {
        const p = generatePlan(inputs, data, seed)
        return { seed, budget: inputs.budget, market: p.marketTotal, bought: p.boughtTotal, cash: cashOf(p), shown: p.total, overBy: p.overBudgetBy }
      })
      console.log(`${name}:\n` + rows.map((r) => JSON.stringify(r)).join('\n'))
      for (const r of rows) {
        if (r.cash > inputs.budget) expect(r.overBy, `${r.seed}: cash ${r.cash}`).toBeGreaterThan(0)
      }
    })
  }
})
