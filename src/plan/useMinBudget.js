import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { useData } from '../data/useData.js'
import { planInBackground } from './planInBackground.js'

export const roundUpTen = (n) => Math.ceil(n / 10 - 1e-9) * 10

// Everything the cheapest week depends on. The budget is not part of it: the cheapest week is
// the same whatever the budget, so changing the budget never waits on the planner.
function keyOf(inputs, seed) {
  const { market, people, meals, cooking, avoid, other, have } = inputs
  return JSON.stringify({ market, people, meals, cooking, avoid, other, have: have || [], seed })
}

// The cheapest real week for the answers given so far (the defaults until the student changes
// them), worked out in the background 250 ms after the answers stop changing. Uses the seed the
// next plan will use, so a plan made at this budget comes to exactly this total.
// Returns the total in cedis, or null while it is being worked out.
export function useMinBudget() {
  const inputs = useStore((s) => s.inputs)
  const planSeed = useStore((s) => s.planSeed)
  const minBudget = useStore((s) => s.minBudget)
  const setMinBudget = useStore((s) => s.setMinBudget)
  const { status, data } = useData()
  const key = keyOf(inputs, planSeed)
  const known = minBudget?.key === key

  useEffect(() => {
    if (status !== 'ready' || known) return
    let alive = true
    const timer = setTimeout(() => {
      planInBackground(inputs, data, planSeed, { cheapest: true })
        .then((plan) => alive && setMinBudget({ key, total: plan.total }))
        .catch(() => {}) // the note just stays as it is; planning itself reports errors
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // inputs and data are captured through `key` and `status`; the budget is left out on purpose
  }, [key, status, known])

  return known ? minBudget.total : null
}
