import { fallbackPrices } from '../data/fallbackPrices.js'

const round2 = (n) => Math.round(n * 100) / 100

// Price per one base unit (per g, per ml, per piece) for an ingredient.
// A real price from the `prices` table always wins; otherwise the placeholder is used and flagged.
export function makePriceBook(prices) {
  const rows = new Map(prices.map((p) => [p.ingredient, p]))
  const cache = new Map()
  return function priceOf(ingredient) {
    if (cache.has(ingredient)) return cache.get(ingredient)
    const row = rows.get(ingredient)
    let info
    if (row && row.price !== null && row.price !== undefined) {
      info = { unitPrice: row.price / row.amountPerPrice, fallback: false, row }
    } else {
      const fb = fallbackPrices[ingredient]
      if (!fb) throw new Error(`No price at all for "${ingredient}". Add it to the price sheet or fallbackPrices.js.`)
      if (row && row.baseUnit && fb.unit !== row.baseUnit) {
        throw new Error(`Fallback price for "${ingredient}" is per ${fb.unit} but the sheet uses ${row.baseUnit}.`)
      }
      info = {
        unitPrice: fb.price / fb.per,
        fallback: true,
        row: row ?? { ingredient, baseUnit: fb.unit, amountPerPrice: fb.per, soldAs: `${fb.per} ${fb.unit}` },
      }
    }
    info.step = purchaseStep(info.row)
    cache.set(ingredient, info)
    return info
  }
}

// Loose goods ("per kg", "per litre") are bought in steps of a tenth: 100 g of pepper, 300 g of
// onions, 200 ml of oil, the way small heaps and bags are sold at Madina. Packaged goods
// (sachets, packs, tins, loaves, single eggs) are bought whole.
export const LOOSE_STEP = 0.1

// Amounts, in base units, to round purchases up to. A sensible default; see LOOSE_STEP.
export function purchaseStep(row) {
  const loose = /^per\b/i.test((row.soldAs || '').trim())
  return loose ? row.amountPerPrice * LOOSE_STEP : row.amountPerPrice
}

const NOUNS = [
  ['sachet', 'sachets'], ['pack', 'packs'], ['tin', 'tins'], ['loaf', 'loaves'],
  ['ball', 'balls'], ['bundle', 'bundles'], ['bottle', 'bottles'], ['bag', 'bags'],
]

function fmtQty(n) {
  return String(round2(n)).replace(/\.0+$/, '')
}

// "Rice, 1.25 kg" / "Eggs, 6" / "Tomato paste, 2 sachets"
export function purchaseLabel(row, amount) {
  const loose = /^per\b/i.test((row.soldAs || '').trim())
  if (loose) {
    if (row.baseUnit === 'g') return amount >= 1000 ? `${fmtQty(amount / 1000)} kg` : `${fmtQty(amount)} g`
    if (row.baseUnit === 'ml') return amount >= 1000 ? `${fmtQty(amount / 1000)} litre${amount > 1000 ? 's' : ''}` : `${fmtQty(amount)} ml`
    return `${fmtQty(amount)} ${row.baseUnit}`
  }
  const count = Math.round(amount / row.amountPerPrice)
  const sold = (row.soldAs || '').toLowerCase()
  // Use the noun from "70 g sachet", "125 g tin", "small loaf", "each ball"; skip words inside brackets.
  const outside = sold.replace(/\(.*?\)/g, '')
  const noun = NOUNS.find(([one]) => new RegExp(`\\b${one}\\b`).test(outside))
  if (!noun) return String(count)
  return `${count} ${count === 1 ? noun[0] : noun[1]}`
}

const roundUp = (needed, step) => Math.ceil(needed / step - 1e-9) * step

// Money actually paid for an ingredient after rounding up to how it is sold.
export function buyCost(ingredient, needed, priceOf) {
  const { unitPrice, step } = priceOf(ingredient)
  return round2(roundUp(needed, step) * unitPrice)
}

// Turn total amounts needed into what is actually bought and paid for.
export function buyIngredient(ingredient, needed, priceOf) {
  const { unitPrice, fallback, row } = priceOf(ingredient)
  const step = purchaseStep(row)
  const buyAmount = roundUp(needed, step)
  return {
    ingredient,
    needed: round2(needed),
    unit: row.baseUnit,
    buyAmount: round2(buyAmount),
    label: purchaseLabel(row, buyAmount),
    cost: round2(buyAmount * unitPrice),
    usedFallback: fallback,
  }
}

export { round2 }
