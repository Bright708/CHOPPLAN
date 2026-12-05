import { generatePlan, cheapestPlan } from './generatePlan.js'

let worker = null
let nextId = 0
const pending = new Map()

function getWorker() {
  if (worker || typeof Worker === 'undefined') return worker
  try {
    worker = new Worker(new URL('./planner.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const { id, plan, error } = e.data
      const p = pending.get(id)
      if (!p) return
      pending.delete(id)
      error ? p.reject(new Error(error)) : p.resolve(plan)
    }
    worker.onerror = () => {
      for (const p of pending.values()) p.reject(new Error('The planner stopped unexpectedly.'))
      pending.clear()
      worker = null
    }
  } catch {
    worker = null
  }
  return worker
}

// Same result as generatePlan(inputs, data, seed), or with { cheapest: true } as
// cheapestPlan(inputs, data, seed), computed in a Web Worker when available.
export function planInBackground(inputs, data, seed, { cheapest = false } = {}) {
  const w = getWorker()
  if (!w) return Promise.resolve().then(() => (cheapest ? cheapestPlan : generatePlan)(inputs, data, seed))
  const id = ++nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w.postMessage({ id, inputs, data, seed, cheapest })
  })
}
