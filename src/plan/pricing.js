import { isCheckedPrice } from '../data/normalize.js'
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
//   estimated   true unless someone checked this price at Madina
export function makePriceBook(prices) {
  const rows = new Map(prices.map((p) => [p.ingredient, p]))
  const cache = new Map()
  return function priceOf(ingredient) {
    if (cache.has(ingredient)) return cache.get(ingredient)
    const row = rows.get(ingredient)
    let info = null
    if (row && row.price !== null && row.price !== undefined && row.amountPerPrice > 0) {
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
        estimated: !isCheckedPrice(row.priceStatus),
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
  }
}

export { round2 }
