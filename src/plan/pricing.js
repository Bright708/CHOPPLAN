import { isCheckedPrice, isStudentPrice } from '../data/normalize.js'
import { REFERENCE_MARKET } from '../data/markets.js'
import { unitWords } from './words.js'

const round2 = (n) => Math.round(n * 100) / 100

// Everything the planner needs to know about buying one ingredient, read from its `prices` row.
// Returns null when the sheet has no price for it yet: the planner then skips recipes that need
// it. A price is never made up in code.
//
//   unitPrice   price per base unit (g, ml, piece), for cost per serving
//   smallAmount how much one small unit holds, in the base unit ("1 tomato" = 80 g)
//   smallPrice  price of one small unit, read from the sheet ("Price per unit")
//   keepsDays   days it keeps without a fridge (no value = keeps all week)
//   estimated   true unless someone checked this price or students reported it
//   fromStudents true when the price is the median of student reports
//
// Prices are read for one market only. When that market has no priced row for an ingredient
// yet, the reference market's (Madina's) row stands in, always marked as an estimate: the same
// as the "copied from Madina" rows the database starts a new market with. Once the market has
// its own price, the Madina price is never used for it.
const hasPrice = (row) => !!row && row.price !== null && row.price !== undefined && row.amountPerPrice > 0
export function makePriceBook(prices, marketId = REFERENCE_MARKET) {
  const marketOfRow = (p) => p.marketId || REFERENCE_MARKET
  const own = new Map(prices.filter((p) => marketOfRow(p) === marketId).map((p) => [p.ingredient, p]))
  const reference = new Map(prices.filter((p) => marketOfRow(p) === REFERENCE_MARKET).map((p) => [p.ingredient, p]))
  const cache = new Map()
  return function priceOf(ingredient) {
    if (cache.has(ingredient)) return cache.get(ingredient)
    const mine = own.get(ingredient)
    const standIn = !hasPrice(mine) && hasPrice(reference.get(ingredient))
    const row = standIn ? reference.get(ingredient) : mine
    let info = null
    if (hasPrice(row)) {
      const unitPrice = row.price / row.amountPerPrice
      const smallAmount = row.smallUnitAmount > 0 ? row.smallUnitAmount : row.amountPerPrice
      // "Price per unit" may be a real market price that differs from the kg price: read it.
      // Only when that cell is empty is it worked out from the main price.
      const smallPrice =
        row.smallUnitPrice !== null && row.smallUnitPrice !== undefined ? row.smallUnitPrice : unitPrice * smallAmount
      info = {
        ingredient,
        unitPrice,
        smallAmount,
        smallPrice,
        smallUnit: row.smallUnit || row.soldAs || '',
        keepsDays: row.keepsDays ?? null,
        estimated: standIn || !isCheckedPrice(row.priceStatus),
        fromStudents: !standIn && isStudentPrice(row.priceStatus),
        marketId: standIn ? REFERENCE_MARKET : marketId,
        row,
      }
    }
    cache.set(ingredient, info)
    return info
  }
}

// How many small units cover `needed` (in the base unit). Rounding only ever goes up.
export const countFor = (needed, info) => (needed > 1e-9 ? Math.ceil(needed / info.smallAmount - 1e-9) : 0)

// Money paid for `needed` of an ingredient bought in one go.
export const buyCost = (needed, info) => round2(countFor(needed, info) * info.smallPrice)

// Food that keeps this long without a fridge lasts several weeks.
export const LONG_KEEP_DAYS = 30
export const isLongKeep = (info) => (info.keepsDays ?? 0) >= LONG_KEEP_DAYS

// Can what is left of it carry over to next week? Only food that keeps a month or more, and
// not once a tin or sachet is opened (opened corned beef or tomato paste does not keep).
const OPENED_DOES_NOT_KEEP = /\b(tins?|cans?|sachets?)\b/i
export const canCarry = (info) => !!info && isLongKeep(info) && !OPENED_DOES_NOT_KEEP.test(info.smallUnit || '')

// One market-list line: "6 tomatoes", ¢11.04.
//   cost       what is handed over at the stall: always the full price, and the only price the
//              budget counts
//   lastsWeeks for food that keeps a month or more: how many weeks this buy lasts at this
//              week's rate (rounded down), when that is 2 or more; otherwise null. Information
//              only: it does not change the budget.
export function buyLine(ingredient, needed, info) {
  const count = countFor(needed, info)
  const lasts = isLongKeep(info) && needed > 0 ? Math.floor((count * info.smallAmount) / needed + 1e-9) : 0
  return {
    ingredient,
    needed: round2(needed),
    unit: info.row.baseUnit,
    count,
    words: unitWords(count, info.smallUnit, ingredient),
    cost: round2(count * info.smallPrice),
    lastsWeeks: lasts >= 2 ? lasts : null,
    estimated: info.estimated,
    fromStudents: info.fromStudents,
  }
}

export { round2 }
