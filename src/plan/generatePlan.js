// The plan generator. Pure functions: no React, no network, no Math.random (seeded only).
//
// generatePlan(inputs, data, seed) -> plan
// swapMeal(plan, dayIndex, slot, inputs, data) -> plan
//
// Internally a plan is just "choices": a recipe id per day for each meal slot. Everything
// else (leftover links, servings, market trips, totals) is derived from the choices by
// assemble(), so a swap can never leave the leftover links or totals out of step.
//
// Money is always what actually leaves the student's pocket: market items are counted in the
// small units students buy ("6 tomatoes"), per shopping trip, rounded up; bought meals cost
// their outside price per person. The budget check uses that total.
import { isAllowed } from './filters.js'
import { makePriceBook, buyLine, round2 } from './pricing.js'
import { makeRng, shuffle } from './random.js'
import { stallOf, STALLS, DEFAULT_STALL } from '../data/stalls.js'

export const SLOTS = ['breakfast', 'lunch', 'dinner']
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const MAX_SWAPS = 3
const DAYS = 7
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
const MEAL_TAG = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }

// Bought meals per day before the planner prefers cooking. Only exceeded when nothing cooked
// fits (for example, with nothing to cook on).
const BOUGHT_PER_DAY = 1

// Repeat rules, strictest first. Looser levels are only used when too few recipes pass the
// filters to fill the week (for example: rice cooker only). The avoid list is never loosened.
//   max: most times one recipe is planned in a week
//   gap: 1 = not on two days in a row, 0 = not twice in one day, -1 = no limit
const LEVELS = [
  { max: 2, gap: 1 },
  { max: 3, gap: 0 },
  { max: DAYS, gap: 0 },
  { max: Infinity, gap: -1 },
]

// ---------------------------------------------------------------- shopping trips
//
// With a fridge: one trip. Without one: a Saturday trip (food that keeps a week, plus fresh
// food for Saturday to Tuesday) and a Wednesday trip (fresh food for Wednesday to Friday).
// The plan's week repeats, so Saturday's trip feeds this Saturday and Sunday and next Monday
// and Tuesday. Food is only put on a trip if it is still good on the day it is cooked;
// otherwise (and always for food that keeps 1 day, like fresh fish and chicken) it is bought
// on the day.
//
// Buckets: 0 = Saturday trip (or the one trip), 1 = Wednesday trip, 2 + d = bought on day d.
const TRIP_OF_DAY = [0, 0, 1, 1, 1, 0, 0] // Mon..Sun
const DAYS_AFTER_TRIP = [2, 3, 0, 1, 2, 0, 1] // Mon is 2 days after Saturday, Thu 1 after Wednesday
const BUCKETS = 2 + DAYS
export const TRIPS = {
  all: { key: 'all', day: 'Market', note: '' },
  sat: { key: 'sat', day: 'Saturday', note: 'Dry food for the whole week, and fresh food until Tuesday.' },
  wed: { key: 'wed', day: 'Wednesday', note: 'Fresh food for Wednesday to Friday.' },
}

function bucketFor(info, d, fridge) {
  if (fridge) return 0
  const keeps = info.keepsDays ?? Infinity
  if (keeps <= 1) return 2 + d
  if (keeps >= 7) return 0
  return DAYS_AFTER_TRIP[d] <= keeps - 1 ? TRIP_OF_DAY[d] : 2 + d
}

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
  const isBuy = (r) => r?.getIt === 'buy'
  // A recipe can only be planned if its price is known: bought meals need "Price outside",
  // cooked meals need a price for every ingredient. Missing prices are never guessed.
  const priced = (r) =>
    isBuy(r)
      ? r.priceOutside !== null && r.priceOutside !== undefined
      : (ingredientsOf.get(r.id) || []).length > 0 && ingredientsOf.get(r.id).every((i) => priceOf(i.ingredient))
  const allowed = data.recipes.filter((r) => isAllowed(r, names(r), inputs) && priced(r))

  const people = Math.max(1, Math.min(4, Math.round(inputs.people || 1)))
  const costCache = new Map()
  const costPerServing = (id) => {
    if (!costCache.has(id)) {
      const r = byId.get(id)
      const c = isBuy(r)
        ? r.priceOutside
        : (ingredientsOf.get(id) || []).reduce((sum, i) => sum + i.qtyPerServing * priceOf(i.ingredient).unitPrice, 0)
      costCache.set(id, c)
    }
    return costCache.get(id)
  }

  const fridge = !!inputs.cooking?.fridge
  const bucketCache = new Map()
  const bucketsOf = (ing) => {
    if (!bucketCache.has(ing)) {
      const info = priceOf(ing)
      bucketCache.set(ing, ALL_DAYS.map((d) => bucketFor(info, d, fridge)))
    }
    return bucketCache.get(ing)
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
    bucketsOf,
    isBought: (id) => isBuy(byId.get(id)),
    pools,
    meals,
    people,
    fridge,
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

// The recipe actually eaten in a slot, or null for an empty slot or a leftover lunch.
function ownRecipe(choices, d, slot, ctx) {
  if (!ctx.meals[slot]) return null
  if (slot === 'lunch' && isLeftoverLunch(choices, d, ctx)) return null
  return choices[slot][d]
}

// Where each recipe is planned, and where it is eaten as a leftover lunch. Built once and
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
// Leftovers never count towards how many times a recipe is planned, but at the strictest level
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

// Does putting `id` in (d, slot) keep the day within BOUGHT_PER_DAY bought meals?
function boughtCapOk(id, d, slot, choices, ctx) {
  if (!ctx.isBought(id)) return true
  let others = 0
  for (const s of SLOTS) {
    if (s === slot) continue
    const other = ownRecipe(choices, d, s, ctx)
    if (other && ctx.isBought(other)) others++
  }
  return others < BOUGHT_PER_DAY
}

// First candidate that passes the strictest possible repeat level, keeping to the bought-meal
// cap when anything at that level allows it.
function pickFrom(candidates, d, slot, choices, ctx, exclude = null) {
  const idx = usageIndex(choices, ctx)
  for (let level = 0; level < LEVELS.length; level++) {
    const ok = candidates.filter((c) => c !== exclude && allowedAt(c, d, slot, choices, ctx, level, idx))
    const id = ok.find((c) => boughtCapOk(c, d, slot, choices, ctx)) ?? ok[0]
    if (id) return { id, level }
  }
  return null
}

// Fill every empty slot that needs a recipe, and clear lunches that are now leftovers.
// orderFor(slot, d) gives the candidate order (shuffled when generating, cheapest when saving money).
function normalize(choices, ctx, orderFor, notes) {
  for (let d = 0; d < DAYS; d++) normalizeDay(choices, ctx, orderFor, notes, d)
  return choices
}

function normalizeDay(choices, ctx, orderFor, notes, d) {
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

// After changing one filled slot of a normalized week, only the next day's lunch can need
// fixing (a dinner that now does or does not make leftovers).
function renormalizeAfter(choices, ctx, orderFor, notes, d, slot) {
  if (slot === 'dinner' && d < DAYS - 1) normalizeDay(choices, ctx, orderFor, notes, d + 1)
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

// ---------------------------------------------------------------- money

// A dinner that makes leftovers is cooked for double when tomorrow's lunch will eat them.
function cooksExtra(slot, r, d, choices, ctx) {
  return slot === 'dinner' && ctx.linkLeftovers && d < DAYS - 1 && r.makesLeftovers && !choices.noLeftover[d + 1]
}

const servingsFor = (slot, r, d, choices, ctx) => ctx.people * (cooksExtra(slot, r, d, choices, ctx) ? 2 : 1)

// Ingredient amounts for the meals cooked on day d (bought meals need nothing from the market).
function dayNeeds(choices, ctx, d) {
  const needed = new Map()
  for (const slot of SLOTS) {
    const id = ownRecipe(choices, d, slot, ctx)
    if (!id || ctx.isBought(id)) continue
    const r = ctx.byId.get(id)
    const servings = servingsFor(slot, r, d, choices, ctx)
    for (const i of ctx.ingredientsOf.get(id) || []) {
      needed.set(i.ingredient, (needed.get(i.ingredient) || 0) + i.qtyPerServing * servings)
    }
  }
  return needed
}

// Money spent on bought meals on day d.
function dayBought(choices, ctx, d) {
  let sum = 0
  for (const slot of SLOTS) {
    const id = ownRecipe(choices, d, slot, ctx)
    if (id && ctx.isBought(id)) sum += ctx.costPerServing(id) * ctx.people
  }
  return sum
}

// Market cost of one ingredient for the week: each trip (and each buy-on-the-day) is counted
// and rounded up on its own.
function ingredientCost(ing, needsByDay, ctx) {
  const info = ctx.priceOf(ing)
  const buckets = ctx.bucketsOf(ing)
  const sums = new Float64Array(BUCKETS)
  for (let d = 0; d < DAYS; d++) {
    const a = needsByDay[d].get(ing)
    if (a) sums[buckets[d]] += a
  }
  let cost = 0
  for (let b = 0; b < BUCKETS; b++) {
    if (sums[b] > 1e-9) cost += Math.ceil(sums[b] / info.smallAmount - 1e-9) * info.smallPrice
  }
  return cost
}

// Same total as assemble(), without building lists and words.
function totalOf(choices, ctx) {
  const needs = ALL_DAYS.map((d) => dayNeeds(choices, ctx, d))
  const ings = new Set(needs.flatMap((m) => [...m.keys()]))
  let total = 0
  for (const ing of ings) total += ingredientCost(ing, needs, ctx)
  for (const d of ALL_DAYS) total += dayBought(choices, ctx, d)
  return round2(total)
}

// ---------------------------------------------------------------- assemble

function mealFor(slot, d, choices, ctx) {
  if (slot === 'lunch' && isLeftoverLunch(choices, d, ctx)) {
    const prev = ctx.byId.get(choices.dinner[d - 1])
    return {
      slot, recipeId: prev.id, name: prev.name, kind: 'leftover', leftoverFrom: d - 1,
      servings: ctx.people, minutes: 0, cooksWith: prev.cooksWith, cookExtra: false, noCooking: false, cost: 0,
    }
  }
  const r = ctx.byId.get(choices[slot][d])
  if (!r) return null
  if (ctx.isBought(r.id)) {
    return {
      slot, recipeId: r.id, name: r.name, kind: 'bought', leftoverFrom: null,
      servings: ctx.people, minutes: 0, cooksWith: r.cooksWith, cookExtra: false, noCooking: true,
      pricePerPerson: r.priceOutside,
      cost: round2(r.priceOutside * ctx.people),
    }
  }
  const cookExtra = cooksExtra(slot, r, d, choices, ctx)
  const servings = ctx.people * (cookExtra ? 2 : 1)
  return {
    slot, recipeId: r.id, name: r.name, kind: 'cooked', leftoverFrom: null,
    servings, minutes: r.minutes, cooksWith: r.cooksWith, cookExtra,
    noCooking: r.cooksWith === 'No cooking',
    cost: round2(ctx.costPerServing(r.id) * servings),
  }
}

const stallRank = new Map(STALLS.map((s, i) => [s.name, i]))
const byStall = (a, b) => stallRank.get(a.stall) - stallRank.get(b.stall) || a.ingredient.localeCompare(b.ingredient)

// "Tomatoes and kontomire spoil fast without a fridge."
function wednesdayNote(items, ctx) {
  // Name the vegetables that spoil fastest (that is what the second trip is for).
  const veg = (i) => (i.stall === 'Vegetable stall' ? 0 : 1)
  const fresh = [...items]
    .sort((a, b) => veg(a) - veg(b) || (ctx.priceOf(a.ingredient).keepsDays ?? 99) - (ctx.priceOf(b.ingredient).keepsDays ?? 99))
    .slice(0, 2)
    .map((i) => i.ingredient.replace(/^fresh\s+/i, ''))
  if (!fresh.length) return 'Nothing fresh to buy for Wednesday to Friday this week.'
  const names = fresh.map((n, i) => (i === 0 ? n[0].toUpperCase() + n.slice(1) : n.toLowerCase())).join(' and ')
  const verb = fresh.length === 1 && !/s$/i.test(fresh[0]) ? 'spoils' : 'spoil'
  return `${TRIPS.wed.note} ${names} ${verb} fast without a fridge.`
}

function assemble(choices, ctx) {
  const days = []
  let perServingTotal = 0
  let boughtTotal = 0
  for (let d = 0; d < DAYS; d++) {
    const meals = {}
    for (const slot of SLOTS) {
      const meal = ctx.meals[slot] ? mealFor(slot, d, choices, ctx) : null
      meals[slot] = meal
      if (meal?.kind === 'cooked') perServingTotal += meal.cost
      if (meal?.kind === 'bought') boughtTotal += meal.cost
    }
    days.push({ index: d, name: DAY_NAMES[d], meals })
  }

  const needs = ALL_DAYS.map((d) => dayNeeds(choices, ctx, d))
  const ings = [...new Set(needs.flatMap((m) => [...m.keys()]))]
  const shoppingList = []
  const dayBuys = []
  for (const ing of ings) {
    const info = ctx.priceOf(ing)
    const buckets = ctx.bucketsOf(ing)
    const stall = stallOf[ing] || DEFAULT_STALL
    const sums = new Float64Array(BUCKETS)
    for (let d = 0; d < DAYS; d++) sums[buckets[d]] += needs[d].get(ing) || 0
    for (let b = 0; b < BUCKETS; b++) {
      if (sums[b] <= 1e-9) continue
      const line = { ...buyLine(ing, sums[b], info), stall }
      if (b < 2) {
        shoppingList.push({ ...line, trip: ctx.fridge ? 'all' : b === 0 ? 'sat' : 'wed' })
      } else {
        const d = b - 2
        // Show it on the first meal that day that uses it.
        const forSlot = SLOTS.find((s) => {
          const id = ownRecipe(choices, d, s, ctx)
          return id && !ctx.isBought(id) && (ctx.ingredientsOf.get(id) || []).some((i) => i.ingredient === ing)
        })
        dayBuys.push({ ...line, day: d, slot: forSlot })
      }
    }
  }
  shoppingList.sort(byStall)
  dayBuys.sort((a, b) => a.day - b.day || byStall(a, b))

  const sum = (list) => round2(list.reduce((s, i) => s + i.cost, 0))
  const trips = (ctx.fridge ? ['all'] : ['sat', 'wed']).map((key) => {
    const items = shoppingList.filter((i) => i.trip === key)
    return { ...TRIPS[key], note: key === 'wed' ? wednesdayNote(items, ctx) : TRIPS[key].note, total: sum(items) }
  })
  const marketTotal = round2(sum(shoppingList) + sum(dayBuys))
  boughtTotal = round2(boughtTotal)
  return {
    days,
    shoppingList,
    trips,
    dayBuys,
    marketTotal,
    boughtTotal,
    total: round2(marketTotal + boughtTotal),
    perServingTotal: round2(perServingTotal),
    usedFallbackPrices: [...shoppingList, ...dayBuys].some((i) => i.estimated),
  }
}

// ---------------------------------------------------------------- budget

// While over budget, make the one change that saves the most money: swap a meal for a
// cheaper recipe that still passes every filter, without loosening the repeat rules or the
// bought-meal cap. Repeat until the plan fits or no single change helps. Totals are the real,
// rounded totals (trips, buys on the day, bought meals).
//
// Changing one meal only touches that day and the next day's lunch (leftovers), so each trial
// re-counts just the ingredients those two days use.
function fitBudget(choices, ctx, seed, allowRelax) {
  const refill = cheapestOrder(ctx, seed)
  let best = choices
  let bestTotal = totalOf(best, ctx)
  const bucketCost = (info, amount) => (amount > 1e-9 ? Math.ceil(amount / info.smallAmount - 1e-9) * info.smallPrice : 0)
  for (let guard = 0; guard < 80 && bestTotal > ctx.budget; guard++) {
    const idx = usageIndex(best, ctx)
    const baseNeeds = ALL_DAYS.map((d) => dayNeeds(best, ctx, d))
    const baseBought = ALL_DAYS.map((d) => dayBought(best, ctx, d))
    // How much of each ingredient each trip (or day) buys now.
    const baseSums = new Map()
    const sumsOf = (ing) => {
      let s = baseSums.get(ing)
      if (!s) {
        s = new Float64Array(BUCKETS)
        const buckets = ctx.bucketsOf(ing)
        for (let d = 0; d < DAYS; d++) s[buckets[d]] += baseNeeds[d].get(ing) || 0
        baseSums.set(ing, s)
      }
      return s
    }
    let move = null
    for (let d = 0; d < DAYS; d++) {
      const days = d < DAYS - 1 ? [d, d + 1] : [d]
      for (const slot of SLOTS) {
        const current = best[slot][d]
        if (!current) continue
        // never make repeats worse than now, and never loosen them in a week that did not need it
        const limit = allowRelax ? levelOf(current, d, slot, best, ctx, idx) : 0
        const capNow = boughtCapOk(current, d, slot, best, ctx)
        for (const cand of ctx.pools[slot]) {
          if (cand === current) continue
          if (limit === 0 ? !allowedAt(cand, d, slot, best, ctx, 0, idx) : levelOf(cand, d, slot, best, ctx, idx) > limit) continue
          if (capNow && !boughtCapOk(cand, d, slot, best, ctx)) continue
          const trial = cloneChoices(best)
          trial[slot][d] = cand
          const notes = { relaxed: false }
          renormalizeAfter(trial, ctx, refill, notes, d, slot)
          if (notes.relaxed && !allowRelax) continue
          // Change in each trip's amounts, from just the two days that changed.
          const change = new Map() // ing -> Map(bucket -> amount change)
          let delta = 0
          for (const dd of days) {
            const before = baseNeeds[dd]
            const after = dayNeeds(trial, ctx, dd)
            const add = (ing, amt) => {
              if (!amt) return
              const b = ctx.bucketsOf(ing)[dd]
              if (!change.has(ing)) change.set(ing, new Map())
              const m = change.get(ing)
              m.set(b, (m.get(b) || 0) + amt)
            }
            for (const [ing, amt] of after) add(ing, amt - (before.get(ing) || 0))
            for (const [ing, amt] of before) if (!after.has(ing)) add(ing, -amt)
            delta += dayBought(trial, ctx, dd) - baseBought[dd]
          }
          for (const [ing, byBucket] of change) {
            const info = ctx.priceOf(ing)
            const sums = sumsOf(ing)
            for (const [b, amt] of byBucket) delta += bucketCost(info, sums[b] + amt) - bucketCost(info, sums[b])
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
    version: 2,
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
// After that, how many times to shake the best week (change a few meals at random) and
// make it cheaper again. Buying in whole cups, sachets and loaves makes single swaps get
// stuck: a cheaper week often needs two meals to share an ingredient at once.
const KICKS = 48

// Change 2 or 3 random meals to other recipes that pass every filter, without loosening the
// repeat rules or the bought-meal cap, then let normalize() fix the leftover links.
function kick(choices, ctx, rng, allowRelax, refill) {
  const trial = cloneChoices(choices)
  const filled = []
  for (let d = 0; d < DAYS; d++) for (const slot of SLOTS) if (trial[slot][d]) filled.push([d, slot])
  const moves = 2 + Math.floor(rng() * 2)
  for (let k = 0; k < moves && filled.length; k++) {
    const [d, slot] = filled[Math.floor(rng() * filled.length)]
    const current = trial[slot][d]
    if (!current) continue
    const idx = usageIndex(trial, ctx)
    const limit = allowRelax ? levelOf(current, d, slot, trial, ctx, idx) : 0
    const capNow = boughtCapOk(current, d, slot, trial, ctx)
    const options = ctx.pools[slot].filter(
      (c) =>
        c !== current &&
        (limit === 0 ? allowedAt(c, d, slot, trial, ctx, 0, idx) : levelOf(c, d, slot, trial, ctx, idx) <= limit) &&
        (!capNow || boughtCapOk(c, d, slot, trial, ctx)),
    )
    if (!options.length) continue
    trial[slot][d] = options[Math.floor(rng() * options.length)]
    const notes = { relaxed: false }
    normalize(trial, ctx, refill, notes)
    if (notes.relaxed && !allowRelax) return null
  }
  return trial
}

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
  const rng = makeRng(seed, 'kick')
  const refill = cheapestOrder(ctx, seed)
  for (let k = 0; k < KICKS && best.total > ctx.budget && best.total <= ctx.budget * 1.25; k++) {
    const shaken = kick(best.choices, ctx, rng, best.relaxed, refill)
    if (!shaken) continue
    const choices = fitBudget(shaken, ctx, seed, best.relaxed)
    const total = totalOf(choices, ctx)
    if (total < best.total) best = { choices, total, relaxed: best.relaxed }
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

  // Every alternative at the strictest repeat level that has any, in shuffled order; within
  // that, keep to the bought-meal cap when any alternative allows it.
  const idx = usageIndex(base, ctx)
  let options = []
  for (let level = 0; level < LEVELS.length && options.length === 0; level++) {
    options = order.filter((c) => c !== exclude && allowedAt(c, dayIndex, slot, base, ctx, level, idx))
  }
  if (options.length === 0) throw new Error('No other meal fits here.')
  const capped = options.filter((c) => boughtCapOk(c, dayIndex, slot, base, ctx))
  if (capped.length) options = capped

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

// Market list items grouped by stall, in stall order. "Meat" only appears if the plan needs it.
export function groupByStall(items) {
  return STALLS.map((s) => {
    const list = items.filter((i) => i.stall === s.name)
    return { ...s, items: list, total: round2(list.reduce((a, i) => a + i.cost, 0)) }
  }).filter((g) => g.items.length > 0)
}

// Items on one trip ('sat', 'wed' or 'all').
export const tripItems = (plan, key) => plan.shoppingList.filter((i) => i.trip === key)

// Key for ticking an item off: the same ingredient on two trips is two separate ticks.
export const itemKey = (item) => `${item.trip}:${item.ingredient}`
