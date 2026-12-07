// The planner behind planInBackground, in the worker or (without workers) on the main thread.
//
// It remembers the cheapest week for each set of answers and seed. The Budget, Cooking and
// Avoid screens work that out in the background while the student answers, so when "Plan my
// week" asks for a budget below it, the answer is already there (rebudget gives exactly what
// generatePlan would).
import { generatePlan, cheapestPlan, rebudget } from './generatePlan.js'

const cheapest = new Map()
const MAX_REMEMBERED = 20

function keyOf(inputs, data, seed) {
  const { budget, ...answers } = inputs
  void budget // the cheapest week does not depend on the budget
  const dataKey = `${data.recipes.length}:${data.ingredients.length}:${JSON.stringify(data.items ?? null).length}:${JSON.stringify(data.prices).length}:${JSON.stringify(data.markets ?? null)}`
  return JSON.stringify([answers, seed, dataKey])
}

export function runPlanner({ inputs, data, seed, cheapest: wantCheapest }) {
  const key = keyOf(inputs, data, seed)
  let known = cheapest.get(key)
  if (wantCheapest) {
    if (!known) {
      known = cheapestPlan(inputs, data, seed)
      cheapest.set(key, known)
      if (cheapest.size > MAX_REMEMBERED) cheapest.delete(cheapest.keys().next().value)
    }
    return known
  }
  if (known && Number(inputs.budget) < known.total - 0.005) return rebudget(known, inputs)
  return generatePlan(inputs, data, seed)
}
