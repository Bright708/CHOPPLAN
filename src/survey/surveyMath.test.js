import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { pricePerPiece, outlierCheck, lineProblem, reportRows, isHeapCard, unitFor, TOP_ITEMS, OUTLIER_FACTOR } from './surveyMath.js'
import { loadSheetData } from '../plan/testData.js'
import { PriceCard } from '../screens/PriceSurvey.jsx'

const data = loadSheetData()
const item = (name) => data.items.find((i) => i.name === name)
const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'supabase', 'migrations', '20261212000000_price_reports_v2.sql'), 'utf8')

describe('price survey maths', () => {
  it('a heap of 5 tomatoes for GH¢10 is GH¢2 a tomato; 6 eggs for GH¢10 is GH¢1.67 an egg', () => {
    expect(pricePerPiece({ count: 5, total: 10 })).toBe(2)
    expect(Math.round(pricePerPiece({ count: 6, total: 10 }) * 100) / 100).toBe(1.67)
    expect(pricePerPiece({ count: 2, total: 8 })).toBe(4) // 2 cups of rice for GH¢8
    expect(pricePerPiece({ count: 0, total: 8 })).toBeNull()
  })

  it('the database works out the same price per piece', () => {
    expect(sql).toMatch(/price_per_piece numeric generated always as \(total_ghs \/ count\) stored/)
  })

  it('heap items are the ones bought in a bigger unit than they are cooked in', () => {
    const heaps = data.items.filter(isHeapCard).map((i) => i.name).sort()
    expect(heaps).toEqual(['Carrots', 'Fresh pepper', 'Fresh tomatoes', 'Garden eggs', 'Green pepper', 'Okro', 'Onions'])
    for (const name of TOP_ITEMS) expect(item(name), name).toBeTruthy()
  })

  it('switches between the one and many forms', () => {
    expect(unitFor(1, 'cup of rice', 'cups of rice')).toBe('cup of rice')
    expect(unitFor(2, 'cup of rice', 'cups of rice')).toBe('cups of rice')
    expect(unitFor(0.5, 'cup of rice', 'cups of rice')).toBe('cups of rice')
  })
})

describe('the cards read as one sentence', () => {
  const card = (name, line = {}) =>
    renderToString(createElement(PriceCard, { item: item(name), line: { count: '', total: '', ...line }, update: () => {}, cardRef: () => {} }))
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;|&rsquo;/g, '’')
      .replace(/\s+/g, ' ')
      .trim()

  it('heaps ask about the smallest heap, with a hint', () => {
    const text = card('Fresh tomatoes', { count: '5' })
    expect(text).toContain('The smallest heap of tomatoes had')
    expect(text).toContain('tomatoes and cost GH¢')
    expect(text).toContain('If she sells different heaps, tell us about the smallest one.')
    expect(card('Fresh tomatoes', { count: '1' })).toContain('tomato and cost')
  })

  it('everything else: "I got [2] cups of rice for GH¢[8]"', () => {
    expect(card('Rice', { count: '2' })).toContain('I got cups of rice for GH¢')
    expect(card('Rice', { count: '1' })).toContain('I got cup of rice for GH¢')
    expect(card('Eggs', { count: '6' })).toContain('I got eggs for GH¢')
    expect(card('Eggs')).not.toContain('different heaps')
  })

  it('uses number pads and has no unit picker', () => {
    const html = renderToString(createElement(PriceCard, { item: item('Rice'), line: { count: '', total: '' }, update: () => {}, cardRef: () => {} }))
    expect(html.match(/inputMode="decimal"/g)).toHaveLength(2)
    expect(html).not.toMatch(/<select/)
  })
})

describe('outlier check', () => {
  const unitPrice = 2 // others paid GH¢2 a tomato
  it('asks when more than 3 times, or less than a third of, what others paid', () => {
    expect(OUTLIER_FACTOR).toBe(3)
    expect(outlierCheck(6, unitPrice, 5)).toBeNull() // exactly 3 times is fine
    expect(outlierCheck(6.01, unitPrice, 5)).toMatchObject({ direction: 'more' })
    expect(outlierCheck(2 / 3, unitPrice, 5)).toBeNull()
    expect(outlierCheck(0.66, unitPrice, 5)).toMatchObject({ direction: 'less' })
    expect(outlierCheck(4, unitPrice, 5)).toBeNull()
  })
  it('says what others paid for the same count', () => {
    // "Others paid about GH¢10 for that. Is GH¢40 right?" for a heap of 5 at GH¢40
    expect(outlierCheck(pricePerPiece({ count: 5, total: 40 }), unitPrice, 5).expected).toBe(10)
  })
  it('does not ask when there is nothing to compare with', () => {
    expect(outlierCheck(8, null, 5)).toBeNull()
  })
})

describe('hard limits', () => {
  it('refuses a count of 0 or over 100, and a total of 0 or over GH¢500', () => {
    expect(lineProblem({ count: 0, total: 10 })).toBeTruthy()
    expect(lineProblem({ count: 101, total: 10 })).toBeTruthy()
    expect(lineProblem({ count: 100, total: 10 })).toBeNull()
    expect(lineProblem({ count: 5, total: 0 })).toBeTruthy()
    expect(lineProblem({ count: 5, total: 500.01 })).toBeTruthy()
    expect(lineProblem({ count: 5, total: 500 })).toBeNull()
    expect(lineProblem({ count: null, total: 10, heap: true })).toMatch(/heap/)
    expect(lineProblem({ count: 5, total: null })).toBeTruthy()
  })
  it('the database refuses the same', () => {
    expect(sql).toMatch(/check \(count > 0 and count <= 100\)/)
    expect(sql).toMatch(/check \(total_ghs > 0 and total_ghs <= 500\)/)
    expect(sql).toMatch(/>= 40 then/)
  })
})

describe('what is stored', () => {
  const allowedKeys = ['device_id', 'market_id', 'market_other', 'bought_when', 'ingredient', 'is_heap', 'count', 'total_ghs', 'flagged']
  const line = (over = {}) => ({ ingredient: 'Fresh tomatoes', heap: true, count: 5, total: 10, flagged: false, ...over })

  it('nothing the student types is stored, apart from the "Other" market name', () => {
    const typed = 'Ama Mensah 0244123456'
    const rows = reportRows({
      deviceId: '11111111-2222-4333-8444-555555555555',
      market: 'night_market',
      otherName: typed, // typed, then switched back to the night market
      when: 'today',
      lines: [line({ note: typed, name: typed }), line({ ingredient: 'Rice', heap: false, count: '2', total: '8' })],
    })
    expect(JSON.stringify(rows)).not.toContain('Ama')
    for (const r of rows) expect(Object.keys(r).sort()).toEqual([...allowedKeys].sort())
    expect(rows[1]).toMatchObject({ ingredient: 'Rice', is_heap: false, count: 2, total_ghs: 8, market_id: 'night_market', market_other: null })
    // and these are exactly the columns the public may write
    expect(sql).toContain(`grant insert (${allowedKeys.join(', ')})`)
  })

  it('an "Other" market has no market id, and keeps its name cut to 40 characters', () => {
    const [r] = reportRows({ deviceId: null, market: 'other', otherName: '  Okponglo junction, by the big mango tree near the gate  ', when: 'this_week', lines: [line()] })
    expect(r.market_id).toBeNull()
    expect(r.market_other).toBe('Okponglo junction, by the big mango tree')
    expect(r.market_other.length).toBeLessThanOrEqual(40)
    expect(r.device_id).toBeNull()
  })

  it('a heap keeps its piece count; a confirmed outlier is flagged', () => {
    const [r] = reportRows({ deviceId: null, market: 'madina', when: 'today', lines: [line({ count: 6, total: 10, flagged: true })] })
    expect(r).toMatchObject({ is_heap: true, count: 6, total_ghs: 10, flagged: true })
  })
})
