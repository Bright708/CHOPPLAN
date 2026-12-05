import { describe, it, expect } from 'vitest'
import { unitWords, parseSmallUnit, plural, singular } from './words.js'

describe('unitWords: market amounts in words', () => {
  const cases = [
    [6, '1 tomato (about 80 g)', 'Fresh tomatoes', '6 tomatoes'],
    [1, '1 tomato (about 80 g)', 'Fresh tomatoes', '1 tomato'],
    [4, '1 cup (about 250 g)', 'Rice', '4 cups of rice'],
    [1, '1 cup (about 250 g)', 'Rice', '1 cup of rice'],
    [1, '1 small heap (about 50 g)', 'Fresh pepper', '1 small heap of fresh pepper'],
    [2, '1 small heap (about 50 g)', 'Fresh pepper', '2 small heaps of fresh pepper'],
    [2, '1 sachet (70 g)', 'Tomato paste', '2 sachets of tomato paste'],
    [1, '1 small bottle (350 ml)', 'Palm oil', '1 small bottle of palm oil'],
    [1, '1 bundle (about 300 g)', 'Kontomire', '1 bundle of kontomire'],
    [8, '1 egg', 'Eggs', '8 eggs'],
    [4, '1 onion (about 100 g)', 'Onions', '4 onions'],
    [6, '1 cube', 'Seasoning cube', '6 seasoning cubes'],
    [2, '1 finger', 'Ripe plantain', '2 ripe plantains'],
    [2, '1 carrot (about 100 g)', 'Carrots', '2 carrots'],
    [1, '1 green pepper (about 100 g)', 'Green pepper', '1 green pepper'],
    [1, '1 small fish (about 100 g)', 'Smoked fish', '1 small smoked fish'],
    [2, '1 small fish (about 100 g)', 'Smoked fish', '2 small smoked fish'],
    [1, '1 fish', 'Fresh fish', '1 fish'],
    [3, '1 fish', 'Fresh fish', '3 fish'],
    [1, '2 pieces (about 300 g)', 'Chicken', '2 pieces of chicken'],
    [2, '2 pieces (about 300 g)', 'Chicken', '4 pieces of chicken'],
    [1, '1 heap of 5 (about 250 g)', 'Garden eggs', '1 heap of garden eggs'],
    [2, '1 heap of 10 (about 150 g)', 'Okro', '2 heaps of okro'],
    [2, '1 small loaf', 'Bread', '2 small loaves of bread'],
    [2, '1 tin', 'Sardines', '2 tins of sardines'],
    [1, '1 pack (500 g)', 'Spaghetti', '1 pack of spaghetti'],
    [2, '1 small bunch (about 100 g)', 'Spring onions', '2 small bunches of spring onions'],
    [1, '1 small box (about 250 g)', 'Cornflakes', '1 small box of cornflakes'],
    [3, '1 sachet (about 20 g)', 'Milo', '3 sachets of Milo'],
    [2, '1 pack', 'Indomie', '2 packs of Indomie'],
    [1, '1 ball', 'Kenkey', '1 ball of kenkey'],
  ]
  for (const [count, unit, ingredient, expected] of cases) {
    it(`${count} × "${unit}" of ${ingredient} -> ${expected}`, () => {
      expect(unitWords(count, unit, ingredient)).toBe(expected)
    })
  }
})

describe('helpers', () => {
  it('reads the unit from "Students buy it as"', () => {
    expect(parseSmallUnit('1 cup (about 250 g)')).toEqual({ per: 1, unit: 'cup' })
    expect(parseSmallUnit('2 pieces (about 300 g)')).toEqual({ per: 2, unit: 'piece' })
    expect(parseSmallUnit('1 heap of 5 (about 250 g)')).toEqual({ per: 1, unit: 'heap' })
  })

  it('makes plurals and singulars', () => {
    expect(plural('loaf')).toBe('loaves')
    expect(plural('bunch')).toBe('bunches')
    expect(plural('box')).toBe('boxes')
    expect(plural('tomato')).toBe('tomatoes')
    expect(singular('tomatoes')).toBe('tomato')
    expect(singular('onions')).toBe('onion')
    expect(singular('fish')).toBe('fish')
  })
})
