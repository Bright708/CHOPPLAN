import { describe, it, expect } from 'vitest'
import { buyWords, cookWords, quarters, isOil, SPOONS_PER_SMALL_BOTTLE } from './words.js'
import { makePriceBook } from './pricing.js'
import { loadSheetData } from './testData.js'

const data = loadSheetData()
const priceOf = makePriceBook(data, 'madina')
const item = (name) => data.items.find((i) => i.name === name)

describe('market list words: the buying unit, plus the pieces for heaps', () => {
  it.each([
    ['Fresh tomatoes', 2, '2 heaps of tomatoes (about 10)'],
    ['Fresh tomatoes', 1, '1 heap of tomatoes (about 5)'],
    ['Fresh pepper', 1, '1 heap of pepper (about 10)'],
    ['Rice', 4, '4 cups of rice'],
    ['Rice', 1, '1 cup of rice'],
    ['Eggs', 6, '6 eggs'],
    ['Eggs', 1, '1 egg'],
    ['Tomato paste', 2, 'sachets of tomato paste'],
    ['Bread', 2, '2 small loaves of bread'],
    ['Indomie', 1, '1 pack of Indomie'],
    ['Okro', 2, '2 heaps of okro (about 20)'],
  ])('%s, %i -> %s', (name, count, expected) => {
    expect(buyWords(count, priceOf(name))).toContain(expected)
  })

  it('a market with smaller heaps says so', () => {
    const night = makePriceBook({ ...data, prices: [...data.prices, { ingredient: 'Onions', marketId: 'night_market', pricePerBuyUnit: 5, perBuyUnit: 2, status: 'checked by Bright' }] }, 'night_market')
    expect(buyWords(3, night('Onions'))).toBe('3 heaps of onions (about 6)')
  })
})

describe('recipe sheet words: friendly amounts in the cooking unit', () => {
  it('rounds to a quarter', () => {
    expect([1.25, 0.5, 0.75, 2, 1.1, 0.2].map(quarters)).toEqual(['1¼', '½', '¾', '2', '1', '¼'])
  })

  it.each([
    ['Fresh tomatoes', 1.25, '1¼ tomatoes'],
    ['Fresh tomatoes', 2.5, '2½ tomatoes'],
    ['Rice', 0.5, '½ cup of rice'],
    ['Rice', 1, '1 cup of rice'],
    ['Rice', 1.5, '1½ cups of rice'],
    ['Eggs', 2, '2 eggs'],
    ['Eggs', 1, '1 egg'],
    ['Fresh pepper', 2, 'a little pepper'], // under a quarter of a heap of 10
    ['Fresh pepper', 4, '4 peppers'],
    ['Seasoning cube', 1, '1 seasoning cube'],
    ['Milk powder', 0.1, 'a little milk powder'],
  ])('%s, %d -> %s', (name, amount, expected) => {
    expect(cookWords(amount, item(name))).toBe(expected)
  })

  it('shows oil in spoons: 1 small bottle is about 23 spoons', () => {
    expect(SPOONS_PER_SMALL_BOTTLE).toBe(23)
    expect(isOil(item('Vegetable oil'))).toBe(true)
    expect(isOil(item('Palm oil'))).toBe(true)
    expect(isOil(item('Rice'))).toBe(false)
    expect(cookWords(0.1, item('Vegetable oil'))).toBe('about 2 spoons')
    expect(cookWords(0.2, item('Palm oil'))).toBe('about 5 spoons')
    expect(cookWords(0.02, item('Vegetable oil'))).toBe('about 1 spoon')
  })

  it('never shows grams, kilos, millilitres or litres', () => {
    for (const r of data.ingredients) {
      for (const servings of [1, 2, 4, 8]) {
        expect(cookWords(r.amount * servings, item(r.ingredient)), `${r.recipeId} ${r.ingredient}`).not.toMatch(/\d\s*(g|kg|ml|l|litres?|grams?)\b/i)
      }
    }
  })
})
