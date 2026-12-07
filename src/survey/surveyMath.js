// The price survey's rules: what one filled-in card means, what is refused, when to double-check,
// and exactly what is stored.
//
// The unit is fixed by the ingredient, so there is no unit picker:
//   heap items: "The smallest heap of tomatoes had [5] tomatoes and cost GH¢[10]"
//               count = pieces in the heap, total = the heap's price
//   the rest:   "I got [2] cups of rice for GH¢[8]"
//               count = buying units bought, total = what they paid
// Either way, total / count is the price of one cooking unit (a tomato, a cup of rice): the
// database stores it as price_per_piece.
import { isHeapItem } from '../data/normalize.js'

export const LIMITS = { maxCount: 100, maxTotal: 500, maxLines: 40, otherNameMax: 40 }

// More than 3 times, or under a third of, the price others paid: ask before keeping it.
export const OUTLIER_FACTOR = 3

// The 12 most-needed items, shown first. The rest are behind "More items".
export const TOP_ITEMS = [
  'Fresh tomatoes', 'Onions', 'Fresh pepper', 'Rice', 'Gari', 'Black-eyed beans',
  'Eggs', 'Vegetable oil', 'Sardines', 'Spaghetti', 'Ripe plantain', 'Tomato paste',
]

export const isHeapCard = isHeapItem

// "1 cup of rice", "2 cups of rice": the one or many form for what they typed.
export const unitFor = (count, one, many) => (count === 1 ? one : many)

// GH¢ per cooking unit (a tomato, a cup of rice).
export const pricePerPiece = ({ count, total }) => (count > 0 && total > 0 ? total / count : null)

// Why a card can't be sent as it is, or null. `count` and `total` are numbers or null.
export function lineProblem({ count, total, heap }) {
  if (count === null || count === undefined) return heap ? 'How many were in the heap?' : 'How many did you get?'
  if (!(count > 0) || count > LIMITS.maxCount) return `The number should be between 1 and ${LIMITS.maxCount}.`
  if (total === null || total === undefined) return 'What did you pay?'
  if (!(total > 0) || total > LIMITS.maxTotal) return `The price should be more than GH¢0 and no more than GH¢${LIMITS.maxTotal}.`
  return null
}

// Others paid about `unitPrice` a piece at this market. Returns { direction, expected } when this
// price is more than OUTLIER_FACTOR times that, or less than a third of it; expected is what
// others would have paid for the same count. Null when it looks fine or there is nothing to
// compare with.
export function outlierCheck(perPiece, unitPrice, count) {
  if (!(perPiece > 0) || !(unitPrice > 0)) return null
  const ratio = perPiece / unitPrice
  // (a small margin, so exactly 3 times is not asked about because of rounding)
  if (ratio > OUTLIER_FACTOR * (1 + 1e-9)) return { direction: 'more', expected: unitPrice * count }
  if (ratio < (1 / OUTLIER_FACTOR) * (1 - 1e-9)) return { direction: 'less', expected: unitPrice * count }
  return null
}

// The rows sent to price_reports: numbers, yes/no and names from our own lists only. Nothing
// the student types is stored, except the "Other" market name (cut to 40 characters).
//   market: a market id, or 'other' (then market_id is null and market_other is the name)
//   lines:  [{ ingredient, heap, count, total, flagged }]
export function reportRows({ deviceId, market, otherName, when, lines }) {
  const other = market === 'other'
  return lines.map((l) => ({
    device_id: deviceId ?? null,
    market_id: other ? null : market,
    market_other: other ? String(otherName || '').trim().slice(0, LIMITS.otherNameMax) || null : null,
    bought_when: when === 'today' ? 'today' : 'this_week',
    ingredient: String(l.ingredient),
    is_heap: !!l.heap,
    count: Number(l.count),
    total_ghs: Number(l.total),
    flagged: !!l.flagged,
  }))
}
