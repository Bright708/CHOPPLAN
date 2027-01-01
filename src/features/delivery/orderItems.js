// What a Sunday delivery carries: the whole week's market list (every trip), with the same food
// on two trips made one line. "Buy on the day you cook" food (no fridge) is left out: the
// student buys it fresh on the day.
import { makePriceBook, round2 } from '../../plan/pricing.js'
import { buyWords } from '../../plan/words.js'

// Returns [{ key, name, unit, quantity, est_price }] in market-list order.
//   name       the ingredient ("Tomatoes")
//   unit       what to buy, in the market list's words ("3 heaps of tomatoes (about 15)")
//   quantity   buying units (3 heaps)
//   est_price  what those cost at the plan's market, in cedis
export function deliveryItems(plan, data) {
  if (!plan?.shoppingList?.length) return []
  const priceOf = data ? makePriceBook(data, plan.market?.id) : null
  const lines = new Map()
  for (const it of plan.shoppingList) {
    const line = lines.get(it.ingredient)
    if (line) {
      line.quantity += it.count
      line.est_price = round2(line.est_price + it.cost)
      line.words.push(it.words)
    } else {
      lines.set(it.ingredient, { key: it.ingredient, name: it.ingredient, quantity: it.count, est_price: it.cost, words: [it.words] })
    }
  }
  return [...lines.values()].map(({ words, ...line }) => {
    const info = words.length > 1 ? priceOf?.(line.name) : null
    // Bought on two trips: say it once for the total ("3 heaps", not "1 heap + 2 heaps").
    const unit = words.length === 1 ? words[0] : info ? buyWords(line.quantity, info) : words.join(' + ')
    return { ...line, unit }
  })
}

// The estimated food total of the lines that are ticked.
export const foodTotal = (items, off = {}) => round2(items.reduce((s, i) => s + (off[i.key] ? 0 : i.est_price), 0))

// What place_delivery_order takes: every line, ticked or not.
export const orderLines = (items, off = {}) =>
  items.map((i) => ({ name: i.name, unit: i.unit, quantity: i.quantity, est_price: i.est_price, included: !off[i.key] }))
