import { describe, it, expect } from 'vitest'
import { findDataProblems } from './normalize.js'
import { sheetDbRows } from '../plan/testData.js'
import { stallOf } from './stalls.js'

const rows = sheetDbRows({ checked: true })

describe('the sheet data', () => {
  it('has no problems the seed would refuse', () => {
    expect(findDataProblems(rows)).toEqual([])
  })

  it('fails loudly on an ingredient name that is not in the ingredient list', () => {
    const typo = { ...rows, recipeIngredients: [...rows.recipeIngredients, { recipe_id: 'D01', ingredient: 'Fresh tomatos', amount: 1, unit: 'tomato' }] }
    expect(findDataProblems(typo)).toEqual([{ kind: 'unknown-ingredient', items: ['D01: "Fresh tomatos"'] }])
  })

  it('fails on a recipe unit that is not the ingredient\'s cooking unit', () => {
    const grams = { ...rows, recipeIngredients: rows.recipeIngredients.map((i, k) => (k === 0 ? { ...i, unit: 'g' } : i)) }
    expect(findDataProblems(grams).map((p) => p.kind)).toEqual(['unit-mismatch'])
  })

  it('every ingredient has a stall from the lookup, and units in words', () => {
    for (const i of rows.ingredients) {
      expect(stallOf[i.name], i.name).toBe(i.stall)
      expect(i.per_buy_unit).toBeGreaterThan(0)
    }
    const tomatoes = rows.ingredients.find((i) => i.name === 'Fresh tomatoes')
    expect(tomatoes).toMatchObject({ cook_one: 'tomato', cook_many: 'tomatoes', buy_one: 'heap of tomatoes', per_buy_unit: 5, stall: 'Vegetable stall' })
  })

  it('night-market rows start with no price and status missing, except the prices Bright checked', () => {
    const night = rows.prices.filter((p) => p.market_id === 'night_market')
    expect(night).toHaveLength(rows.ingredients.length)
    const checked = night.filter((p) => p.status === 'checked by Bright')
    const bright = [
      ['Eggs', 3, 1],
      ['Fresh pepper', 5, 10],
      ['Fresh tomatoes', 10, 5],
      ['Onions', 5, 2],
      ['Seasoning cube', 1, 1],
    ]
    expect(checked.map((p) => [p.ingredient, p.price_per_buy_unit, p.per_buy_unit]).sort()).toEqual(bright)
    expect(night.filter((p) => p.status !== 'checked by Bright').every((p) => p.price_per_buy_unit === null && p.status === 'missing')).toBe(true)
    // Madina: the same five checked prices, estimates for the rest
    const madina = rows.prices.filter((p) => p.market_id === 'madina')
    const madinaChecked = madina.filter((p) => p.status === 'checked by Bright')
    expect(madinaChecked.map((p) => [p.ingredient, p.price_per_buy_unit, p.per_buy_unit]).sort()).toEqual(bright)
    expect(madina.filter((p) => p.status !== 'checked by Bright').every((p) => p.status === 'estimate')).toBe(true)
  })
})
