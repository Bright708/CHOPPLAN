// Money and amounts for display.

// Whole cedis, rounded UP: the money to carry. A plan within budget never shows more than the budget.
export const cedisUp = (n) => Math.ceil(n - 1e-9)

// Item prices: "¢15" when whole, "¢13.23" otherwise.
export function itemPrice(n) {
  const r = Math.round(n * 100) / 100
  return '¢' + (Number.isInteger(r) ? r : r.toFixed(2))
}

// Ingredient amounts in a recipe: "240 g", "1.5 litres", "2".
export function amount(qty, unit) {
  const q = Math.round(qty * 100) / 100
  if (unit === 'g') return q >= 1000 ? `${+(q / 1000).toFixed(2)} kg` : `${q} g`
  if (unit === 'ml') return q >= 1000 ? `${+(q / 1000).toFixed(2)} litres` : `${q} ml`
  if (unit === 'piece') return String(q)
  return `${q} ${unit}`
}

export function peopleText(n) {
  return n === 1 ? '1 person' : n >= 4 ? '4 or more people' : `${n} people`
}

export function mealsText(meals) {
  const on = ['breakfast', 'lunch', 'dinner'].filter((k) => meals[k])
  if (on.length === 3) return '3 meals a day'
  if (on.length === 1) return `${on[0][0].toUpperCase()}${on[0].slice(1)} only`
  return `${on.map((k) => k[0].toUpperCase() + k.slice(1)).join(' and ')}`
}

// "Night market", "Madina market". Plans made before markets were Madina's.
export const marketName = (plan) => plan?.market?.name ?? 'Madina market'
