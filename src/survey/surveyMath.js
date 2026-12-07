// The price survey's maths: what one filled-in card means in price per base unit (per g, ml or
// piece), the sanity check against what others paid, and the rows that get stored.
//
// "I bought 5 tomatoes for GH¢10":     10 / (5 x 80 g)            = GH¢0.025 per g
// "I bought 1 heap (6 tomatoes) for 10": 10 / (1 x 6 x 80 g)      = GH¢0.0208 per g

export const LIMITS = { maxPrice: 500, maxQuantity: 100, maxPieces: 200, maxLines: 40, otherNameMax: 40 }
export const OUTLIER_FACTOR = 3

// The 12 items asked first. To start with, the ones most plans need; later this can be ordered
// by how often each ingredient appears in plans (the plan_made and recipe_opened events).
export const TOP_ITEMS = [
  'Fresh tomatoes', 'Onions', 'Fresh pepper', 'Rice', 'Gari', 'Black-eyed beans',
  'Eggs', 'Vegetable oil', 'Sardines', 'Spaghetti', 'Ripe plantain', 'Tomato paste',
]

// The ways an ingredient is sold, for the unit dropdown: price_units rows, or, for an
// ingredient with none, its "Students buy it as" unit from the prices sheet (plus kg or litre).
export function unitsFor(ingredient, units, priceRow) {
  const own = units.filter((u) => u.ingredient === ingredient).sort((a, b) => a.sort - b.sort)
  if (own.length) return own
  return fallbackUnits(ingredient, priceRow)
}

// "1 cup (about 200 g)" -> "cup"; "1 heap of 5 (about 250 g)" -> "heap of 5".
export function unitLabelFrom(smallUnit) {
  return (smallUnit || '')
    .replace(/\(.*?\)/g, '')
    .replace(/^\s*1\s+/, '') // "1 cup" -> "cup"; "2 pieces" stays as it is
    .trim()
}

export function fallbackUnits(ingredient, row) {
  if (!row) return []
  const out = []
  const label = unitLabelFrom(row.smallUnit ?? row.small_unit)
  const smallAmount = Number(row.smallUnitAmount ?? row.small_unit_amount)
  if (label && smallAmount > 0) out.push({ ingredient, label, amount: smallAmount, piecesOf: null, sort: 1 })
  const base = row.baseUnit ?? row.base_unit
  const big = base === 'g' ? 'kg' : base === 'ml' ? 'litre' : null
  if (big && !out.some((u) => u.amount === 1000)) out.push({ ingredient, label: big, amount: 1000, piecesOf: null, sort: 2 })
  return out
}

// price_units rows for the database: the sheet's rows, plus the fallback units for every
// ingredient the sheet does not list, so the database can recompute every report.
export function withFallbackUnitRows(unitRows, priceRows) {
  const listed = new Set(unitRows.map((u) => u.ingredient))
  const extra = priceRows
    .filter((p) => !listed.has(p.ingredient))
    .flatMap((p) => fallbackUnits(p.ingredient, p))
    .map((u) => ({ ingredient: u.ingredient, unit_label: u.label, amount_in_base_unit: u.amount, pieces_of: null, sort: u.sort }))
  return [...unitRows, ...extra]
}

// Amount of the ingredient in one of `unit`, in its base unit. A loose unit (a heap, an olonka)
// is the number of pieces in it times the piece's amount. Null if it cannot be worked out.
export function amountOfUnit(unit, units, pieces) {
  if (!unit) return null
  if (!unit.piecesOf) return unit.amount > 0 ? unit.amount : null
  const piece = units.find((u) => u.ingredient === unit.ingredient && u.label === unit.piecesOf)
  if (!piece || !(piece.amount > 0) || !(pieces > 0)) return null
  return pieces * piece.amount
}

export function pricePerBase({ quantity, price, unit, units, pieces }) {
  const amount = amountOfUnit(unit, units, pieces)
  if (!amount || !(quantity > 0) || !(price > 0)) return null
  return price / (quantity * amount)
}

// Hard limits: refuse 0, or more than GH¢500 for one line.
export function lineProblem({ quantity, price, unit, pieces }) {
  if (!(quantity > 0)) return 'How many did you buy?'
  if (quantity > LIMITS.maxQuantity) return `That's a lot. Up to ${LIMITS.maxQuantity}, please.`
  if (unit?.piecesOf && !(pieces > 0)) return `About how many ${plural(unit.piecesOf)}?`
  if (unit?.piecesOf && pieces > LIMITS.maxPieces) return `Up to ${LIMITS.maxPieces}, please.`
  if (!(price > 0)) return 'What did you pay?'
  if (price > LIMITS.maxPrice) return `Up to GH¢${LIMITS.maxPrice} for one line, please.`
  return null
}

// Compared with what others paid (the market's current price per base unit). More than 3 times,
// or less than a third: ask once. Returns null, or { direction: 'more' | 'less', expected }
// where expected is what others would have paid for the same amount.
export function outlierCheck(ppb, medianPpb, amountBought) {
  if (!(ppb > 0) || !(medianPpb > 0)) return null
  const ratio = ppb / medianPpb
  // (a small margin, so exactly 3 times is not asked about because of rounding)
  if (ratio > OUTLIER_FACTOR * (1 + 1e-9)) return { direction: 'more', expected: medianPpb * amountBought }
  if (ratio < (1 / OUTLIER_FACTOR) * (1 - 1e-9)) return { direction: 'less', expected: medianPpb * amountBought }
  return null
}

// "tomato" -> "tomatoes", "small heap" -> "small heaps", "kg" -> "kg".
export function plural(word) {
  if (!word) return word
  if (/\bkg$|\bg$|\bml$|s$/.test(word)) return word
  if (/(heap|crate|cup|bottle|sachet|tin|pack|litre|olonka|egg|onion|pepper|plantain|bunch|ball|loaf|fish)$/i.test(word)) {
    return /(bunch)$/i.test(word) ? word + 'es' : /loaf$/i.test(word) ? word.replace(/loaf$/i, 'loaves') : /fish$/i.test(word) ? word : word + 's'
  }
  if (/o$/i.test(word)) return word + 'es'
  if (/\bof\b/.test(word)) return word.replace(/^(\S+)/, (w) => plural(w)) // "heap of 5" -> "heaps of 5"
  return word + 's'
}

export const unitWord = (label, quantity) => (Number(quantity) === 1 ? label : plural(label))

// One stored row per filled-in card. Only numbers, our own ids and labels, and (for an "Other"
// market) its short name: never any other text the student typed.
export function reportRows({ deviceId, market, otherName, when, lines }) {
  return lines.map((l) => ({
    device_id: deviceId ?? null,
    market_id: market,
    market_other: market === 'other' ? String(otherName || '').trim().slice(0, LIMITS.otherNameMax) || null : null,
    bought_when: when,
    ingredient: l.ingredient,
    unit_label: l.unit.label,
    quantity: Number(l.quantity),
    pieces_in_unit: l.unit.piecesOf ? Number(l.pieces) : null,
    price_ghs: Number(l.price),
    price_per_base: Number(l.ppb.toPrecision(6)),
    flagged: !!l.flagged,
  }))
}
