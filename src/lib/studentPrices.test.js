import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { fromDb } from '../data/normalize.js'
import { applyStudentPrices, priceMedians, median } from './studentPrices.js'
import { generatePlan } from '../plan/generatePlan.js'
import { sheetDbRows, baseInputs } from '../plan/testData.js'

const rows = sheetDbRows() // as seeded: Madina estimates, night market all 'missing'
const NOW = new Date('2026-12-07T12:00:00Z')
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString()
const madina = rows.prices.filter((p) => p.market_id === 'madina' && p.price_per_buy_unit !== null)
const isHeap = new Map(rows.ingredients.map((i) => [i.name, i.buy_one !== i.cook_one]))
const perBuy = new Map(rows.ingredients.map((i) => [i.name, i.per_buy_unit]))

// Every ingredient reported at the night market at 1.5x Madina, by `devices` different phones.
// Heaps as one heap of the usual size; the rest as 2 units.
function reportsFrom(devices, { flagged = false, market = 'night_market', age = 2 } = {}) {
  return madina.flatMap((p) =>
    Array.from({ length: devices }, (_, d) => {
      const heap = isHeap.get(p.ingredient)
      const count = heap ? perBuy.get(p.ingredient) : 2
      const total = heap ? p.price_per_buy_unit * 1.5 : p.price_per_buy_unit * 1.5 * 2
      return { market_id: market, ingredient: p.ingredient, device_id: `00000000-0000-4000-8000-00000000000${d}`, created_at: daysAgo(age), flagged, is_heap: heap, count, total_ghs: total }
    }),
  )
}

const planWith = (priceRows) => generatePlan(baseInputs({ market: 'night_market' }), fromDb({ ...rows, prices: priceRows }), 'a')
const night = (prices, name) => prices.find((p) => p.market_id === 'night_market' && p.ingredient === name)

describe('student prices (the nightly job)', () => {
  it('median is the middle value, or the average of the two middle values', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
  })

  it('a night-market plan uses the Madina estimate until 3 devices agree, then student prices', () => {
    const estimate = planWith(rows.prices)
    expect(estimate.usedFallbackPrices).toBe(true)
    expect(estimate.allStudentPrices).toBe(false)

    const two = applyStudentPrices(rows.prices, reportsFrom(2), rows.ingredients, NOW)
    expect(two).toEqual(rows.prices) // nothing changes with 2 devices
    expect(planWith(two).total).toBeCloseTo(estimate.total, 2)

    const three = applyStudentPrices(rows.prices, reportsFrom(3), rows.ingredients, NOW)
    expect(night(three, 'Rice')).toMatchObject({ price_per_buy_unit: 5.55, per_buy_unit: null, status: 'students', source: '3 reports' })
    expect(night(three, 'Fresh tomatoes')).toMatchObject({ price_per_buy_unit: 12, per_buy_unit: 5, status: 'students' })
    expect(night(three, 'Rice').checked_on).toBe(daysAgo(2).slice(0, 10))
    // Madina is untouched
    expect(three.filter((p) => p.market_id === 'madina')).toEqual(rows.prices.filter((p) => p.market_id === 'madina'))

    const plan = planWith(three)
    expect(plan.usedFallbackPrices).toBe(false)
    expect(plan.allStudentPrices).toBe(true)
    expect(plan.total).toBeGreaterThan(estimate.total)
  })

  it('heaps: the median heap price, and the median pieces in the heap, rounded to whole pieces', () => {
    const at = (count, total, d) => ({ market_id: 'night_market', ingredient: 'Fresh tomatoes', device_id: `00000000-0000-4000-8000-00000000000${d}`, created_at: daysAgo(1), flagged: false, is_heap: true, count, total_ghs: total })
    const reports = [at(4, 10, 1), at(5, 10, 2), at(6, 12, 3), at(6, 15, 4)]
    const [m] = priceMedians(reports, rows.ingredients, NOW)
    expect(m).toMatchObject({ median_count: 5.5, median_heap_price: 11, devices: 4, reports: 4 })
    const after = night(applyStudentPrices(rows.prices, reports, rows.ingredients, NOW), 'Fresh tomatoes')
    expect(after).toMatchObject({ price_per_buy_unit: 11, per_buy_unit: 6, source: '4 reports' })
  })

  it('leaves out flagged reports, "Other" markets and reports older than 30 days', () => {
    expect(applyStudentPrices(rows.prices, reportsFrom(3, { flagged: true }), rows.ingredients, NOW)).toEqual(rows.prices)
    expect(applyStudentPrices(rows.prices, reportsFrom(3, { market: null }), rows.ingredients, NOW)).toEqual(rows.prices)
    expect(applyStudentPrices(rows.prices, reportsFrom(3, { age: 31 }), rows.ingredients, NOW)).toEqual(rows.prices)
    expect(priceMedians(reportsFrom(3, { age: 29 }), rows.ingredients, NOW).length).toBeGreaterThan(0)
  })

  it('reports with no device ID do not count towards the 3 devices', () => {
    const anon = reportsFrom(3).map((r) => ({ ...r, device_id: null }))
    expect(applyStudentPrices(rows.prices, anon, rows.ingredients, NOW)).toEqual(rows.prices)
  })

  it("never overwrites a row marked 'checked by Bright'", () => {
    const checked = sheetDbRows({ checked: true }).prices
    const after = applyStudentPrices(checked, reportsFrom(5), rows.ingredients, NOW)
    expect(night(after, 'Fresh tomatoes')).toEqual(night(checked, 'Fresh tomatoes'))
    expect(night(after, 'Fresh tomatoes')).toMatchObject({ price_per_buy_unit: 10, per_buy_unit: 5, status: 'checked by Bright' })
    expect(night(after, 'Gari').status).toBe('students')
  })

  it('the SQL job and this file agree on the rule', () => {
    const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'migrations', '20261213000000_student_prices_v2.sql'), 'utf8')
    expect(sql).toMatch(/m\.devices >= 3/)
    expect(sql).toMatch(/interval '30 days'/)
    expect(sql).toMatch(/not r\.flagged/)
    expect(sql).toMatch(/r\.market_id is not null/)
    expect(sql).toMatch(/percentile_cont\(0\.5\) within group \(order by r\.price_per_piece\)/)
    expect(sql).toMatch(/greatest\(1, round\(m\.median_count::numeric\)\)/)
    expect(sql).toMatch(/'checked by bright'/)
    expect(sql).toMatch(/status\s+= 'students'/)
  })
})
