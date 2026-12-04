// The plan generator. Pure functions: no React, no network, no Math.random (seeded only).
//
// generatePlan(inputs, data, seed) -> plan
// swapMeal(plan, dayIndex, slot, inputs, data) -> plan
//
// Internally a plan is just "choices": a recipe id per day for each meal slot. Everything
// else (leftover links, servings, the market list, totals) is derived from the choices by
// assemble(), so a swap can never leave the leftover links or totals out of step.
import { isAllowed } from './filters.js'
import { makePriceBook, buyIngredient, buyCost, round2 } from './pricing.js'
import { makeRng, shuffle } from './random.js'
import { stallOf, STALLS, DEFAULT_STALL } from '../data/stalls.js'

export const SLOTS = ['breakfast', 'lunch', 'dinner']
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const MAX_SWAPS = 3
const DAYS = 7
const MEAL_TAG = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }

// Repeat rules, strictest first. Looser levels are only used when too few recipes pass the
// filters to fill the week (for example: rice cooker only). The avoid list is never loosened.
//   max: most times one recipe is cooked in a week
//   gap: 1 = not on two days in a row, 0 = not twice in one day, -1 = no limit
const LEVELS = [
  { max: 2, gap: 1 },
  { max: 3, gap: 0 },
  { max: DAYS, gap: 0 },
  { max: Infinity, gap: -1 },
]

// ---------------------------------------------------------------- context

function makeContext(inputs, data) {
  const ingredientsOf = new Map()
  for (const i of data.ingredients) {
    if (!ingredientsOf.has(i.recipeId)) ingredientsOf.set(i.recipeId, [])
    ingredientsOf.get(i.recipeId).push(i)
  }
  const priceOf = makePriceBook(data.prices)
  const byId = new Map(data.recipes.map((r) => [r.id, r]))
  const names = (r) => (ingredientsOf.get(r.id) || []).map((i) => i.ingredient)
  const allowed = data.recipes.filter((r) => isAllowed(r, names(r), inputs))

  const costCache = new Map()
  const costPerServing = (id) => {
    if (!costCache.has(id)) {
      const c = (ingredientsOf.get(id) || []).reduce((sum, i) => sum + i.qtyPerServing * priceOf(i.ingredient).unitPrice, 0)
      costCache.set(id, c)
    }
    return costCache.get(id)
  }

  const meals = { breakfast: !!inputs.meals?.breakfast, lunch: !!inputs.meals?.lunch, dinner: !!inputs.meals?.dinner }
  const pools = {}
  for (const slot of SLOTS) pools[slot] = allowed.filter((r) => r.meals.includes(MEAL_TAG[slot])).map((r) => r.id)

  return {
    inputs,
    byId,
    ingredientsOf,
    priceOf,
    costPerServing,
    pools,
    meals,
    people: Math.max(1, Math.min(4, Math.round(inputs.people || 1))),
    budget: Number(inputs.budget) || 0,
    linkLeftovers: meals.lunch && meals.dinner,
  }
}

// ---------------------------------------------------------------- choices

const emptyChoices = () => ({
  breakfast: Array(DAYS).fill(null),
  lunch: Array(DAYS).fill(null),
  dinner: Array(DAYS).fill(null),
  noLeftover: Array(DAYS).fill(false), // set when a student swaps away a leftover lunch
})

const cloneChoices = (c) => ({
  breakfast: [...c.breakfast],
  lunch: [...c.lunch],
  dinner: [...c.dinner],
  noLeftover: [...c.noLeftover],
})

function isLeftoverLunch(choices, d, ctx) {
  if (!ctx.linkLeftovers || d === 0 || choices.noLeftover[d]) return false
  const prev = choices.dinner[d - 1]
  return !!prev && !!ctx.byId.get(prev)?.makesLeftovers
}

// Where each recipe is cooked, and where it is eaten as a leftover lunch. Built once and
// reused, because the budget search asks "may this recipe go here?" hundreds of times.
function usageIndex(choices, ctx) {
  const cooked = new Map() // id -> [{ d, slot }]
  const leftover = new Map() // id -> [day eaten as leftover]
  for (let d = 0; d < DAYS; d++) {
    for (const slot of SLOTS) {
      if (!ctx.meals[slot]) continue
      if (slot === 'lunch' && isLeftoverLunch(choices, d, ctx)) {
        const src = choices.dinner[d - 1]
        if (!leftover.has(src)) leftover.set(src, [])
        leftover.get(src).push(d)
        continue
      }
      const id = choices[slot][d]
      if (!id) continue
      if (!cooked.has(id)) cooked.set(id, [])
      cooked.get(id).push({ d, slot })
    }
  }
  return { cooked, leftover }
}

// May recipe `id` go in (d, slot) at this repeat level? The slot's current occupant is ignored.
// Leftovers never count towards how many times a recipe is cooked, but at the strictest level
// they do count as eating it: no cooking jollof the day after eating jollof leftovers.
function allowedAt(id, d, slot, choices, ctx, level, idx = usageIndex(choices, ctx)) {
  const { max, gap } = LEVELS[level]
  const cookedDays = (idx.cooked.get(id) || []).filter((u) => !(u.d === d && u.slot === slot)).map((u) => u.d)
  if (cookedDays.length >= max) return false
  if (gap < 0) return true
  if (level > 0) return !cookedDays.some((e) => Math.abs(e - d) <= gap)
  // Leftovers that come from the slot being replaced do not count.
  const leftoverDays = (idx.leftover.get(id) || []).filter(
    (e) => !(slot === 'dinner' && e === d + 1) && !(slot === 'lunch' && e === d),
  )
  // Compare every day this pot is eaten (today, and tomorrow if it feeds a leftover lunch)
  // with every other day the recipe is eaten.
  const eaten = [...cookedDays, ...leftoverDays]
  const r = ctx.byId.get(id)
  const mine = slot === 'dinner' && r && cooksExtra(slot, r, d, choices, ctx) ? [d, d + 1] : [d]
  return !eaten.some((e) => mine.some((m) => Math.abs(e - m) <= gap))
}

// Strictest repeat level at which a recipe may sit in this slot.
function levelOf(id, d, slot, choices, ctx, idx = usageIndex(choices, ctx)) {
  for (let level = 0; level < LEVELS.length; level++) if (allowedAt(id, d, slot, choices, ctx, level, idx)) return level
  return LEVELS.length
}

// First candidate that passes the strictest possible repeat level.
function pickFrom(candidates, d, slot, choices, ctx, exclude = null) {
  const idx = usageIndex(choices, ctx)
  for (let level = 0; level < LEVELS.length; level++) {
    const id = candidates.find((c) => c !== exclude && allowedAt(c, d, slot, choices, ctx, level, idx))
    if (id) return { id, level }
  }
  return null
}

// Fill every empty slot that needs a cooked recipe, and clear lunches that are now leftovers.
// orderFor(slot, d) gives the candidate order (shuffled when generating, cheapest when saving money).
function normalize(choices, ctx, orderFor, notes) {
  for (let d = 0; d < DAYS; d++) {
    for (const slot of ['dinner', 'lunch', 'breakfast']) {
      if (!ctx.meals[slot]) { choices[slot][d] = null; continue }
      if (slot === 'lunch' && isLeftoverLunch(choices, d, ctx)) { choices.lunch[d] = null; continue }
      if (choices[slot][d]) continue
      const picked = pickFrom(orderFor(slot, d), d, slot, choices, ctx)
      if (picked) {
        choices[slot][d] = picked.id
        if (notes && picked.level > 0) notes.relaxed = true
      }
    }
  }
  return choices
}

const shuffledOrder = (ctx, seed, tag) => {
  const rngs = Object.fromEntries(SLOTS.map((s) => [s, makeRng(seed, `${tag}:${s}`)]))
  return (slot) => shuffle(ctx.pools[slot], rngs[slot])
}

const cheapestOrder = (ctx, seed) => {
  const rng = makeRng(seed, 'cheap')
  const tie = new Map(Object.values(ctx.pools).flat().map((id) => [id, rng()]))
  const sorted = Object.fromEntries(
    SLOTS.map((s) => [s, [...ctx.pools[s]].sort((a, b) => ctx.costPerServing(a) - ctx.costPerServing(b) || tie.get(a) - tie.get(b))]),
  )
  return (slot) => sorted[slot]
}

// ---------------------------------------------------------------- assemble

// A dinner that makes leftovers is cooked for double when tomorrow's lunch will eat them.
function cooksExtra(slot, r, d, choices, ctx) {
  return slot === 'dinner' && ctx.linkLeftovers && d < DAYS - 1 && r.makesLeftovers && !choices.noLeftover[d + 1]
}

function mealFor(slot, id, d, choices, ctx) {
  const r = ctx.byId.get(id)
  if (slot === 'lunch' && isLeftoverLunch(choices, d, ctx)) {
    const prev = ctx.byId.get(choices.dinner[d - 1])
    return {
      slot, recipeId: prev.id, name: prev.name, kind: 'leftover', leftoverFrom: d - 1,
      servings: ctx.people, minutes: 0, cooksWith: prev.cooksWith, cookExtra: false, noCooking: false, cost: 0,
    }
  }
  if (!r) return null
  const cookExtra = cooksExtra(slot, r, d, choices, ctx)
  const servings = ctx.people * (cookExtra ? 2 : 1)
  return {
    slot, recipeId: r.id, name: r.name, kind: 'cooked', leftoverFrom: null,
    servings, minutes: r.minutes, cooksWith: r.cooksWith, cookExtra,
    noCooking: r.cooksWith === 'No cooking',
    cost: round2(ctx.costPerServing(r.id) * servings),
  }
}

function assemble(choices, ctx) {
  const days = []
  const needed = new Map()
  let perServingTotal = 0
  for (let d = 0; d < DAYS; d++) {
    const meals = {}
    for (const slot of SLOTS) {
      if (!ctx.meals[slot]) { meals[slot] = null; continue }
      const leftover = slot === 'lunch' && isLeftoverLunch(choices, d, ctx)
      const id = choices[slot][d]
      const meal = leftover || id ? mealFor(slot, id, d, choices, ctx) : null
      meals[slot] = meal
      if (meal && meal.kind === 'cooked') {
        perServingTotal += ctx.costPerServing(meal.recipeId) * meal.servings
        for (const i of ctx.ingredientsOf.get(meal.recipeId) || []) {
          needed.set(i.ingredient, (needed.get(i.ingredient) || 0) + i.qtyPerServing * meal.servings)
        }
      }
    }
    days.push({ index: d, name: DAY_NAMES[d], meals })
  }

  const stallRank = new Map(STALLS.map((s, i) => [s.name, i]))
  const shoppingList = [...needed.entries()]
    .map(([ingredient, amount]) => ({
      ...buyIngredient(ingredient, amount, ctx.priceOf),
      stall: stallOf[ingredient] || DEFAULT_STALL,
    }))
    .sort((a, b) => stallRank.get(a.stall) - stallRank.get(b.stall) || a.ingredient.localeCompare(b.ingredient))

  const total = round2(shoppingList.reduce((s, i) => s + i.cost, 0))
  return {
    days,
    shoppingList,
    total,
    perServingTotal: round2(perServingTotal),
    usedFallbackPrices: shoppingList.some((i) => i.usedFallback),
  }
}

// Ingredient amounts needed for the cooked meals on the given days (all days by default).
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

function neededOn(choices, ctx, days = ALL_DAYS) {
  const needed = new Map()
  for (const d of days) {
    for (const slot of SLOTS) {
      if (!ctx.meals[slot]) continue
      if (slot === 'lunch' && isLeftoverLunch(choices, d, ctx)) continue
      const r = ctx.byId.get(choices[slot][d])
      if (!r) continue
      const servings = ctx.people * (cooksExtra(slot, r, d, choices, ctx) ? 2 : 1)
      for (const i of ctx.ingredientsOf.get(r.id) || []) {
        needed.set(i.ingredient, (needed.get(i.ingredient) || 0) + i.qtyPerServing * servings)
      }
    }
  }
  return needed
}

// Same total as assemble(), without building labels and lists.
function totalOf(choices, ctx) {
  let total = 0
  for (const [ingredient, amount] of neededOn(choices, ctx)) total += buyCost(ingredient, amount, ctx.priceOf)
  return round2(total)
}

// ---------------------------------------------------------------- budget

// While over budget, make the one change that saves the most money: swap a cooked meal for a
// cheaper recipe that still passes every filter, without loosening the repeat rules. Repeat
// until the plan fits or no single change helps. Totals are the real, rounded market totals.
//
// Changing one meal only touches that day and the next day's lunch (leftovers), so each trial
// is priced from just those days' ingredients instead of re-pricing the whole week.
function fitBudget(choices, ctx, seed, allowRelax) {
  const refill = cheapestOrder(ctx, seed)
  let best = choices
  let bestTotal = totalOf(best, ctx)
  for (let guard = 0; guard < 80 && bestTotal > ctx.budget; guard++) {
    const idx = usageIndex(best, ctx)
    const baseNeeded = neededOn(best, ctx)
    const baseCost = new Map([...baseNeeded].map(([ing, amt]) => [ing, buyCost(ing, amt, ctx.priceOf)]))
    for (const pool of Object.values(ctx.pools)) {
      for (const id of pool) for (const i of ctx.ingredientsOf.get(id) || []) if (!baseCost.has(i.ingredient)) baseCost.set(i.ingredient, 0)
    }
    let move = null
    for (let d = 0; d < DAYS; d++) {
      const days = d < DAYS - 1 ? [d, d + 1] : [d]
      const oldPart = neededOn(best, ctx, days)
      for (const slot of SLOTS) {
        const current = best[slot][d]
        if (!current) continue
        // never make repeats worse than now, and never loosen them in a week that did not need it
        const limit = allowRelax ? levelOf(current, d, slot, best, ctx, idx) : 0
        for (const cand of ctx.pools[slot]) {
          if (cand === current) continue
          if (limit === 0 ? !allowedAt(cand, d, slot, best, ctx, 0, idx) : levelOf(cand, d, slot, best, ctx, idx) > limit) continue
          const trial = cloneChoices(best)
          trial[slot][d] = cand
          const notes = { relaxed: false }
          normalize(trial, ctx, refill, notes)
          if (notes.relaxed && !allowRelax) continue
          const newPart = neededOn(trial, ctx, days)
          let delta = 0
          const change = (ing, amt) => {
            delta += (amt > 1e-9 ? buyCost(ing, amt, ctx.priceOf) : 0) - baseCost.get(ing)
          }
          for (const [ing, oldAmt] of oldPart) change(ing, baseNeeded.get(ing) - oldAmt + (newPart.get(ing) || 0))
          for (const [ing, newAmt] of newPart) {
            if (!oldPart.has(ing)) change(ing, (baseNeeded.get(ing) || 0) + newAmt)
          }
          if (delta < -0.005 && (!move || delta < move.delta)) move = { choices: trial, delta }
        }
      }
    }
    if (!move) break
    best = move.choices
    bestTotal = totalOf(best, ctx)
  }
  return best
}

// ---------------------------------------------------------------- public API

function finish(choices, ctx, seed, extra) {
  const a = assemble(choices, ctx)
  const emptySlots = SLOTS.filter((s) => ctx.meals[s] && ctx.pools[s].length === 0)
  const over = round2(a.total - ctx.budget)
  return {
    version: 1,
    seed,
    inputs: structuredClone(ctx.inputs),
    choices,
    ...a,
    budget: ctx.budget,
    overBudgetBy: over > 0 ? over : 0,
    emptySlots,
    swapsUsed: 0,
    swapsLeft: MAX_SWAPS,
    maxSwaps: MAX_SWAPS,
    repeatsRelaxed: false,
    ...extra,
  }
}

// How many extra starting plans to try when the first one cannot be brought within budget.
const RESTARTS = 6

export function generatePlan(inputs, data, seed = 'chopplan') {
  const ctx = makeContext(inputs, data)

  // Start from a varied, shuffled week and make it cheaper only as far as the budget needs.
  // If that cannot fit, also try a cheapest-first week and a few other shuffles (all seeded),
  // and keep the first that fits, or else the cheapest found.
  const attempt = (order) => {
    const notes = { relaxed: false }
    const choices = fitBudget(normalize(emptyChoices(), ctx, order, notes), ctx, seed, notes.relaxed)
    return { choices, total: totalOf(choices, ctx), relaxed: notes.relaxed }
  }
  let best = attempt(shuffledOrder(ctx, seed, 'fill'))
  const others = [() => cheapestOrder(ctx, seed)]
  for (let k = 1; k <= RESTARTS; k++) others.push(() => shuffledOrder(ctx, seed, 'restart' + k))
  for (const makeOrder of others) {
    if (best.total <= ctx.budget) break
    if (best.total > ctx.budget * 1.25) break // too far over for another start to close the gap
    const next = attempt(makeOrder())
    if (next.total < best.total) best = next
  }
  return finish(best.choices, ctx, seed, { repeatsRelaxed: best.relaxed })
}

// Candidate recipes for a swap, in a stable shuffled order for this plan and swap number.
function swapCandidates(plan, d, slot, ctx) {
  const rng = makeRng(plan.seed, `swap:${plan.swapsUsed}:${d}:${slot}`)
  return shuffle(ctx.pools[slot], rng)
}

export function canSwap(plan) {
  return plan.swapsUsed < MAX_SWAPS
}

export function swapMeal(plan, dayIndex, slot, inputs, data) {
  if (!canSwap(plan)) throw new Error('No free swaps left this week.')
  const ctx = makeContext(inputs, data)
  const current = plan.days[dayIndex]?.meals?.[slot]
  if (!current) throw new Error('There is no meal to swap here.')

  const base = cloneChoices(plan.choices)
  if (slot === 'lunch' && current.kind === 'leftover') base.noLeftover[dayIndex] = true
  base[slot][dayIndex] = null
  const exclude = current.recipeId

  const order = swapCandidates(plan, dayIndex, slot, ctx)
  const refill = shuffledOrder(ctx, `${plan.seed}:${plan.swapsUsed}`, 'swap-refill')

  // Every alternative at the strictest repeat level that has any, in shuffled order.
  const idx = usageIndex(base, ctx)
  let options = []
  for (let level = 0; level < LEVELS.length && options.length === 0; level++) {
    options = order.filter((c) => c !== exclude && allowedAt(c, dayIndex, slot, base, ctx, level, idx))
  }
  if (options.length === 0) throw new Error('No other meal fits here.')

  const trials = options.map((id) => {
    const c = cloneChoices(base)
    c[slot][dayIndex] = id
    normalize(c, ctx, refill)
    return { choices: c, total: totalOf(c, ctx) }
  })
  // Keep the plan inside the budget if any swap can; otherwise take the cheapest swap.
  const pick =
    trials.find((t) => t.total <= ctx.budget) ?? trials.reduce((a, b) => (b.total < a.total ? b : a))

  const swapsUsed = plan.swapsUsed + 1
  return finish(pick.choices, ctx, plan.seed, {
    swapsUsed,
    swapsLeft: MAX_SWAPS - swapsUsed,
    repeatsRelaxed: plan.repeatsRelaxed,
  })
}

// Market list grouped by stall, in stall order. "Meat" only appears if the plan needs it.
export function groupByStall(shoppingList) {
  return STALLS.map((s) => {
    const items = shoppingList.filter((i) => i.stall === s.name)
    return { ...s, items, total: round2(items.reduce((a, i) => a + i.cost, 0)) }
  }).filter((g) => g.items.length > 0)
}
