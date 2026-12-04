// Runs generatePlan off the main thread so the screen never freezes on slow phones.
import { generatePlan } from './generatePlan.js'

self.onmessage = (e) => {
  const { id, inputs, data, seed } = e.data
  try {
    self.postMessage({ id, plan: generatePlan(inputs, data, seed) })
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) })
  }
}
