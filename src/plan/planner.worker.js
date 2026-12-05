// Runs the planner off the main thread so the screen never freezes on slow phones.
import { runPlanner } from './runPlanner.js'

self.onmessage = (e) => {
  const { id, ...job } = e.data
  try {
    self.postMessage({ id, plan: runPlanner(job) })
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) })
  }
}
