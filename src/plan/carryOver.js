// What is left over at the end of a week carries to the next plan: the next time the student
// plans (on a later day, within CARRY_DAYS), those items are pre-ticked under "Already in your
// room?". They are suggestions: the student can untick anything they have finished.

export const CARRY_DAYS = 14

// Local calendar day, "2026-12-05".
export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

// Saved with a new plan: the chips for its leftovers (plan.leftovers).
export function carryOverFrom(plan, date = new Date()) {
  const chips = [...new Set((plan.leftovers || []).map((l) => l.chip))]
  return { savedAt: dayKey(date), chips, applied: false, ticked: [] }
}

// When the student starts planning again: tick last week's leftovers, once. Not on the day the
// list was made (nothing has been bought yet), and not after CARRY_DAYS.
export function applyCarryOver(carry, have = [], date = new Date()) {
  if (!carry || carry.applied || !carry.chips?.length) return null
  const age = daysBetween(carry.savedAt, dayKey(date))
  if (age < 1 || age > CARRY_DAYS) return null
  const ticked = carry.chips.filter((c) => !have.includes(c))
  return { carry: { ...carry, applied: true, ticked }, have: [...have, ...ticked] }
}
