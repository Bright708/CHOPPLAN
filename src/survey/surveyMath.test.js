import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseCsv } from '../data/csv.js'
import { csvToUnits, csvToPrices, fromDb, findDataProblems } from '../data/normalize.js'
import {
  pricePerBase, amountOfUnit, outlierCheck, lineProblem, reportRows, unitsFor, unitLabelFrom, plural,
  withFallbackUnitRows, TOP_ITEMS, OUTLIER_FACTOR,
} from './surveyMath.js'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data')
const read = (f) => parseCsv(readFileSync(join(dataDir, f), 'utf8'))
const priceRows = csvToPrices(read('madina_prices.csv'))
const unitRows = withFallbackUnitRows(csvToUnits(read('price_units.csv')), priceRows)
const { units } = fromDb({ recipes: [], ingredients: [], prices: [], units: unitRows })
const tomatoes = units.filter((u) => u.ingredient === 'Fresh tomatoes')
const unit = (label) => tomatoes.find((u) => u.label === label)

describe('price survey maths', () => {
  it('"5 tomatoes for GH¢10" is GH¢10 / 400 g', () => {
    const ppb = pricePerBase({ quantity: 5, price: 10, unit: unit('tomato'), units: tomatoes })
    expect(ppb).toBeCloseTo(10 / (5 * 80), 10) // GH¢0.025 per g
  })

  it('"1 heap (6 tomatoes) for GH¢10" goes through the tomato weight', () => {
    const heap = unit('small heap')
    expect(heap.piecesOf).toBe('tomato')
    expect(amountOfUnit(heap, tomatoes, 6)).toBe(6 * 80)
    const ppb = pricePerBase({ quantity: 1, price: 10, unit: heap, units: tomatoes, pieces: 6 })
    expect(ppb).toBeCloseTo(10 / 480, 10)
    // 2 big heaps of 6 for GH¢20 is the same price per gram
    expect(pricePerBase({ quantity: 2, price: 20, unit: unit('big heap'), units: tomatoes, pieces: 6 })).toBeCloseTo(ppb, 10)
    // a heap without its count cannot be worked out
    expect(pricePerBase({ quantity: 1, price: 10, unit: heap, units: tomatoes })).toBeNull()
  })

  it('every top item has units, and every loose unit has a piece to count', () => {
    for (const name of TOP_ITEMS) expect(units.filter((u) => u.ingredient === name).length, name).toBeGreaterThan(0)
    expect(findDataProblems({ recipes: [], ingredients: [], prices: priceRows, units: unitRows }).filter((p) => p.kind === 'bad-unit')).toEqual([])
    expect(unitsFor('Eggs', units, null).map((u) => [u.label, u.amount])).toEqual([['egg', 1], ['half crate', 15], ['crate', 30]])
  })

  it('ingredients without their own units use the sheet\'s small unit, plus kg or litre', () => {
    const milo = priceRows.find((p) => p.ingredient === 'Milo')
    expect(unitsFor('Milo', [], milo).map((u) => [u.label, u.amount])).toEqual([['sachet', 20], ['kg', 1000]])
    expect(unitLabelFrom('1 heap of 5 (about 250 g)')).toBe('heap of 5')
    expect(unitLabelFrom('2 pieces (about 300 g)')).toBe('2 pieces')
  })

  it('plurals read right in the sentence', () => {
    expect(['tomato', 'small heap', 'half crate', 'kg', 'olonka', 'heap of 5', 'litre', 'egg', '2 pieces'].map(plural)).toEqual(
      ['tomatoes', 'small heaps', 'half crates', 'kg', 'olonkas', 'heaps of 5', 'litres', 'eggs', '2 pieces'])
  })
})

describe('outlier check', () => {
  const median = 0.025 // GH¢ per g
  it('asks when more than 3 times, or less than a third of, what others paid', () => {
    expect(OUTLIER_FACTOR).toBe(3)
    expect(outlierCheck(median * 3, median, 400)).toBeNull() // exactly 3x is fine
    expect(outlierCheck(median * 3.01, median, 400)).toMatchObject({ direction: 'more' })
    expect(outlierCheck(median / 3, median, 400)).toBeNull()
    expect(outlierCheck(median / 3.01, median, 400)).toMatchObject({ direction: 'less' })
    expect(outlierCheck(median * 2, median, 400)).toBeNull()
  })
  it('says what others would have paid for the same amount', () => {
    expect(outlierCheck(0.1, median, 400).expected).toBeCloseTo(10, 6) // 400 g at GH¢0.025
  })
  it('does not ask when there is nothing to compare with', () => {
    expect(outlierCheck(0.1, null, 400)).toBeNull()
  })
})

describe('hard limits', () => {
  const tomato = unit('tomato')
  it('refuses a price of 0 or over GH¢500 for one line', () => {
    expect(lineProblem({ quantity: 5, price: 0, unit: tomato })).toBeTruthy()
    expect(lineProblem({ quantity: 5, price: 500.01, unit: tomato })).toBeTruthy()
    expect(lineProblem({ quantity: 5, price: 500, unit: tomato })).toBeNull()
    expect(lineProblem({ quantity: 0, price: 10, unit: tomato })).toBeTruthy()
    expect(lineProblem({ quantity: 101, price: 10, unit: tomato })).toBeTruthy()
    expect(lineProblem({ quantity: 1, price: 10, unit: unit('small heap') })).toMatch(/tomatoes/)
    expect(lineProblem({ quantity: 1, price: 10, unit: unit('small heap'), pieces: 201 })).toBeTruthy()
  })
})

describe('what is stored', () => {
  const line = (over = {}) => ({ ingredient: 'Fresh tomatoes', unit: unit('tomato'), quantity: 5, pieces: null, price: 10, ppb: 0.025, flagged: false, ...over })
  const allowedKeys = ['device_id', 'market_id', 'market_other', 'bought_when', 'ingredient', 'unit_label', 'quantity', 'pieces_in_unit', 'price_ghs', 'price_per_base', 'flagged']

  it('nothing the student types is stored, apart from the "Other" market name', () => {
    const typed = 'Ama Mensah 0244123456'
    const rows = reportRows({
      deviceId: '11111111-2222-4333-8444-555555555555',
      market: 'night_market',
      otherName: typed, // typed, then switched back to the night market
      when: 'today',
      lines: [line({ note: typed, name: typed }), line({ ingredient: 'Rice', unit: { label: 'cup', amount: 250 }, quantity: '2', price: '7.4', ppb: 7.4 / 500 })],
    })
    expect(JSON.stringify(rows)).not.toContain('Ama')
    for (const r of rows) expect(Object.keys(r).sort()).toEqual([...allowedKeys].sort())
    expect(rows[1]).toMatchObject({ quantity: 2, price_ghs: 7.4, unit_label: 'cup', market_other: null, pieces_in_unit: null })
  })

  it('an "Other" market keeps its name, cut to 40 characters', () => {
    const [r] = reportRows({ deviceId: null, market: 'other', otherName: '  Okponglo junction, by the big mango tree near the gate  ', when: 'this_week', lines: [line()] })
    expect(r.market_other).toBe('Okponglo junction, by the big mango tree'.slice(0, 40))
    expect(r.market_other.length).toBeLessThanOrEqual(40)
    expect(r.device_id).toBeNull()
  })

  it('a heap keeps how many pieces were in it; a confirmed outlier is flagged', () => {
    const [r] = reportRows({ deviceId: null, market: 'madina', when: 'today', lines: [line({ unit: unit('big heap'), quantity: 1, pieces: 8, flagged: true })] })
    expect(r).toMatchObject({ unit_label: 'big heap', pieces_in_unit: 8, flagged: true })
  })
})
