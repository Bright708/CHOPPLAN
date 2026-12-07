import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseCsv } from '../data/csv.js'
import { csvToRecipes, csvToIngredients, csvToPrices, copyPricesTo, fromDb } from '../data/normalize.js'
import { applyStudentPrices, priceMedians, median } from './studentPrices.js'
import { generatePlan } from '../plan/generatePlan.js'
import { baseInputs } from '../plan/testData.js'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data')
const read = (f) => parseCsv(readFileSync(join(dataDir, f), 'utf8'))
const recipes = csvToRecipes(read('recipes.csv'))
const ingredients = csvToIngredients(read('ingredients.csv'))
const madina = csvToPrices(read('madina_prices.csv'))
const night = copyPricesTo(madina, 'night_market')
const NOW = new Date('2026-12-07T12:00:00Z')
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString()

// Every ingredient reported at the night market at 1.5x Madina, by `devices` different phones.
function reportsFrom(devices, { flagged = false, market = 'night_market', age = 2 } = {}) {
  return madina
    .filter((p) => p.price !== null)
    .flatMap((p) =>
      Array.from({ length: devices }, (_, d) => ({
        market_id: market,
        ingredient: p.ingredient,
        device_id: `00000000-0000-4000-8000-00000000000${d}`,
        created_at: daysAgo(age),
        flagged,
        price_per_base: (p.price / p.amount_per_price) * 1.5,
      })),
    )
}

const planWith = (priceRows) =>
  generatePlan(baseInputs({ market: 'night_market', cooking: { gas: true, riceCooker: false, electric: false, fridge: false } }), fromDb({ recipes, ingredients, prices: priceRows }), 'a')

describe('student prices (the nightly job)', () => {
  it('median is the middle value, or the average of the two middle values', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
  })

  it('a night-market plan keeps the estimate until 3 devices agree, then uses student prices', () => {
    const estimate = planWith([...madina, ...night])
    expect(estimate.usedFallbackPrices).toBe(true)

    const two = applyStudentPrices([...madina, ...night], reportsFrom(2), NOW)
    expect(two).toEqual([...madina, ...night]) // nothing changes with 2 devices
    expect(planWith(two).total).toBeCloseTo(estimate.total, 2)

    const three = applyStudentPrices([...madina, ...night], reportsFrom(3), NOW)
    const rice = three.find((p) => p.market_id === 'night_market' && p.ingredient === 'Rice')
    expect(rice.price_status).toBe('students (3 reports)')
    expect(rice.price).toBeCloseTo(14.8 * 1.5, 2) // median x amount_per_price (1 kg)
    expect(rice.small_unit_price).toBeCloseTo(3.7 * 1.5, 2) // median x small_unit_amount (250 g)
    expect(rice.date_checked).toBe(daysAgo(2).slice(0, 10))
    // Madina is untouched
    expect(three.find((p) => p.market_id === 'madina' && p.ingredient === 'Rice')).toEqual(madina.find((p) => p.ingredient === 'Rice'))

    const plan = planWith(three)
    expect(plan.usedFallbackPrices).toBe(false)
    expect(plan.allStudentPrices).toBe(true)
    expect(plan.total).toBeGreaterThan(estimate.total)
  })

  it('leaves out flagged reports, "Other" markets and reports older than 30 days', () => {
    const rows = [...madina, ...night]
    expect(applyStudentPrices(rows, reportsFrom(3, { flagged: true }), NOW)).toEqual(rows)
    expect(applyStudentPrices(rows, reportsFrom(3, { market: 'other' }), NOW)).toEqual(rows)
    expect(applyStudentPrices(rows, reportsFrom(3, { age: 31 }), NOW)).toEqual(rows)
    expect(priceMedians(reportsFrom(3, { age: 29 }), NOW).length).toBeGreaterThan(0)
  })

  it('reports with no device ID do not count towards the 3 devices', () => {
    const anon = reportsFrom(3).map((r) => ({ ...r, device_id: null }))
    expect(applyStudentPrices([...madina, ...night], anon, NOW)).toEqual([...madina, ...night])
  })

  it("never overwrites a row marked 'checked by Bright'", () => {
    const mine = night.map((p) => (p.ingredient === 'Rice' ? { ...p, price: 20, price_status: 'checked by Bright' } : p))
    const after = applyStudentPrices([...madina, ...mine], reportsFrom(5), NOW)
    expect(after.find((p) => p.market_id === 'night_market' && p.ingredient === 'Rice')).toMatchObject({ price: 20, price_status: 'checked by Bright' })
    expect(after.find((p) => p.market_id === 'night_market' && p.ingredient === 'Gari').price_status).toBe('students (5 reports)')
  })

  it('the SQL job and this file agree on the rule', () => {
    const sql = readFileSync(join(dataDir, '..', 'supabase', 'migrations', '20261210000000_student_prices.sql'), 'utf8')
    expect(sql).toMatch(/m\.devices >= 3/)
    expect(sql).toMatch(/interval '30 days'/)
    expect(sql).toMatch(/not r\.flagged/)
    expect(sql).toMatch(/r\.market_id <> 'other'/)
    expect(sql).toMatch(/percentile_cont\(0\.5\)/)
    expect(sql).toMatch(/'checked by bright'/)
  })
})
