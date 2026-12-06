import { track, band, shortByBand } from './track.js'

// The coarse facts about a new plan that go with "plan_made". Counts and bands only: the
// "Something else?" text is never read here.
export function planProps(plan) {
  const inputs = plan.inputs || {}
  const meals = inputs.meals || {}
  const cooking = inputs.cooking || {}
  const bought = (plan.days || []).reduce(
    (n, d) => n + Object.values(d.meals || {}).filter((m) => m?.kind === 'bought').length,
    0,
  )
  return {
    people: inputs.people,
    meals: (meals.breakfast ? 'B' : '') + (meals.lunch ? 'L' : '') + (meals.dinner ? 'D' : ''),
    budget_band: band(plan.budget ?? inputs.budget ?? 0),
    cash_band: band(plan.total ?? 0),
    fridge: !!cooking.fridge,
    cookers: ['gas', 'riceCooker', 'electric'].filter((k) => cooking[k]).length,
    avoid_count: (inputs.avoid || []).length,
    have_count: (inputs.have || []).length,
    bought_meals: bought,
  }
}

// How many of last week's pre-ticked leftovers the student kept ticked for this plan.
export function leftoversKept(plan, carryOver) {
  if (!carryOver?.applied || !carryOver.ticked?.length) return 0
  const have = plan.inputs?.have || []
  return carryOver.ticked.filter((c) => have.includes(c)).length
}

// Called once for every new plan (not for swaps).
export function trackPlan(plan, carryOver) {
  try {
    track('plan_made', planProps(plan))
    if (plan.overBudgetBy > 0) track('plan_over_budget', { short_by_band: shortByBand(plan.overBudgetBy) })
    const kept = leftoversKept(plan, carryOver)
    if (kept > 0) track('plan_again_with_leftovers', { count: kept })
  } catch {
    // never break planning for a count
  }
}
