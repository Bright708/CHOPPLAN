import { isCheckedPrice, isStudentPrice, isHeapItem } from '../data/normalize.js'
import { REFERENCE_MARKET } from '../data/markets.js'
import { buyWords } from './words.js'

const round2 = (n) => Math.round(n * 100) / 100

// Everything the planner needs to know about buying one ingredient at one market. Returns null
// when there is no price for it: the planner then skips recipes that need it. A price is never
// made up in code.
//
//   price        GH¢ for one buying unit (a heap of tomatoes, a cup of rice, an egg)
//   per          cooking units in one buying unit (5 tomatoes in the heap; 1 for a cup of rice)
//   unitPrice    GH¢ for one cooking unit: price / per (a GH¢8 heap of 5 tomatoes is GH¢1.60 a tomato)
//   heap         sold in a bigger unit than it is cooked in, so the list says "(about 10)"
//   keepsDays    days it keeps without a fridge (no value = keeps all week)
//   estimated    true unless someone checked this price or students reported it
//   fromStudents true when the price is the median of student reports
//
// Prices are read for one market only. When that market has no price for an ingredient, the
// Madina price stands in (with Madina's heap size), always marked as an estimate. Once the
// market has its own price, the Madina price is never used for it.
const hasPrice = (row) => !!row && row.pricePerBuyUnit !== null && row.pricePerBuyUnit !== undefined
export function makePriceBook(data, marketId = REFERENCE_MARKET) {
  const items = new Map((data.items || []).map((i) => [i.name, i]))
  const marketOfRow = (p) => p.marketId || REFERENCE_MARKET
  const own = new Map(data.prices.filter((p) => marketOfRow(p) === marketId).map((p) => [p.ingredient, p]))
  const reference = new Map(data.prices.filter((p) => marketOfRow(p) === REFERENCE_MARKET).map((p) => [p.ingredient, p]))
  const cache = new Map()
  return function priceOf(ingredient) {
    if (cache.has(ingredient)) return cache.get(ingredient)
    const item = items.get(ingredient)
    const mine = own.get(ingredient)
    const standIn = !hasPrice(mine) && hasPrice(reference.get(ingredient))
    const row = standIn ? reference.get(ingredient) : mine
    let info = null
    if (item && hasPrice(row)) {
      const per = row.perBuyUnit > 0 ? row.perBuyUnit : item.perBuyUnit
      info = {
        ingredient,
        item,
        price: row.pricePerBuyUnit,
        per,
        unitPrice: row.pricePerBuyUnit / per,
        heap: isHeapItem(item),
        keepsDays: item.keepsDays ?? null,
        estimated: standIn || !isCheckedPrice(row.status),
        fromStudents: !standIn && isStudentPrice(row.status),
        marketId: standIn ? REFERENCE_MARKET : marketId,
        status: row.status,
      }
    }
    cache.set(ingredient, info)
    return info
  }
}

// How many buying units cover `needed` cooking units. You can't buy part of a heap: rounding
// only ever goes up (6 tomatoes needed, heaps of 5: 2 heaps).
export const countFor = (needed, info) => (needed > 1e-9 ? Math.ceil(needed / info.per - 1e-9) : 0)

// Money paid for `needed` cooking units bought in one go.
export const buyCost = (needed, info) => round2(countFor(needed, info) * info.price)

// Cooking units left from the heaps bought (a heap of 5 tomatoes for 1 tomato leaves 4).
export const spareFrom = (needed, info) => (needed > 1e-9 ? countFor(needed, info) * info.per - needed : 0)

// Food that keeps this long without a fridge lasts several weeks.
export const LONG_KEEP_DAYS = 30
export const isLongKeep = (info) => (info.keepsDays ?? 0) >= LONG_KEEP_DAYS

// Can what is left of it carry over to next week? Only food that keeps a month or more, and
// not once a tin or sachet is opened (opened corned beef or tomato paste does not keep).
const OPENED_DOES_NOT_KEEP = /\b(tins?|cans?|sachets?)\b/i
export const canCarry = (info) => !!info && isLongKeep(info) && !OPENED_DOES_NOT_KEEP.test(info.item.buyOne || '')

// One market-list line: "2 heaps of tomatoes (about 10)", GH¢16.
//   needed     cooking units the meals use
//   count      buying units to buy
//   cost       what is handed over at the stall: always the full price, and the only price the
//              budget counts
//   spare      for heaps: whole cooking units left over ("About 4 left over"), else 0
//   lastsWeeks for food that keeps a month or more: how many weeks this buy lasts at this
//              week's rate (rounded down), when that is 2 or more; otherwise null. Information
//              only: it does not change the budget.
export function buyLine(ingredient, needed, info) {
  const count = countFor(needed, info)
  const lasts = isLongKeep(info) && needed > 0 ? Math.floor((count * info.per) / needed + 1e-9) : 0
  const spare = info.heap ? Math.round(count * info.per - needed) : 0
  return {
    ingredient,
    needed: round2(needed),
    count,
    words: buyWords(count, info),
    cost: round2(count * info.price),
    spare: spare >= 1 ? spare : 0,
    lastsWeeks: lasts >= 2 ? lasts : null,
    estimated: info.estimated,
    fromStudents: info.fromStudents,
  }
}

export { round2 }
