// Amounts the way a student says them. Never grams, kilos, millilitres or litres.
//
//   market list:  "2 heaps of tomatoes (about 10)", "4 cups of rice", "6 eggs"
//   recipe sheet: "1¼ tomatoes", "½ cup of rice", "a little pepper", "about 2 spoons"

// "2 heaps of tomatoes (about 10)": the count in the buying unit, plus the pieces for heaps.
export function buyWords(count, info) {
  const { item, per, heap } = info
  const words = `${count} ${count === 1 ? item.buyOne : item.buyMany}`
  return heap ? `${words} (about ${Math.round(count * per)})` : words
}

// The one display-only conversion left: oil is cooked by the spoon. A small bottle of oil holds
// about 23 cooking spoons.
export const SPOONS_PER_SMALL_BOTTLE = 23
export const isOil = (item) => /\bbottles? of .*\boil\b/i.test(item?.cookOne || '')

const QUARTERS = { 0: '', 1: '¼', 2: '½', 3: '¾' }

// 1.25 -> "1¼", 0.5 -> "½", 2 -> "2". Rounded to the nearest quarter.
export function quarters(n) {
  const q = Math.round(n * 4)
  const whole = Math.floor(q / 4)
  const part = QUARTERS[q % 4]
  return whole ? `${whole}${part}` : part || '0'
}

// The thing itself, for "a little ...": "cup of rice" -> "rice", "pepper" -> "pepper".
const thing = (cookOne) => cookOne.replace(/^.*?\bof\s+/i, '')

// A recipe amount for the recipe sheet. `amount` is in the ingredient's cooking unit, already
// multiplied by the servings.
export function cookWords(amount, item) {
  if (isOil(item)) {
    const spoons = Math.max(1, Math.round(amount * SPOONS_PER_SMALL_BOTTLE))
    return `about ${spoons} ${spoons === 1 ? 'spoon' : 'spoons'}`
  }
  const q = Math.round(amount * 4) / 4
  // Under a quarter of a heap (or nothing to count at all): "a little pepper".
  const heapPart = item.buyOne !== item.cookOne && item.perBuyUnit > 0 && amount < item.perBuyUnit / 4 - 1e-9
  if (q === 0 || heapPart) return `a little ${thing(item.cookOne)}`
  return `${quarters(q)} ${q <= 1 ? item.cookOne : item.cookMany}`
}
