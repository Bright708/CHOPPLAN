// Runs the planner off the main thread so the screen never freezes on slow phones.
import { generatePlan, cheapestPlan } from './generatePlan.js'

self.onmessage = (e) => {
  const { id, inputs, data, seed, cheapest } = e.data
  try {
    self.postMessage({ id, plan: (cheapest ? cheapestPlan : generatePlan)(inputs, data, seed) })
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) })
  }
}
