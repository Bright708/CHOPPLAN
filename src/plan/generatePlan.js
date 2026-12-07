// The plan generator. Pure functions: no React, no network, no Math.random (seeded only).
//
// generatePlan(inputs, data, seed) -> plan
// swapMeal(plan, dayIndex, slot, inputs, data) -> plan
//
// Internally a plan is just "choices": a recipe id per day for each meal slot. Everything
// else (leftover links, servings, market trips, totals) is derived from the choices by
// assemble(), so a swap can never leave the leftover links or totals out of step.
//
// Money is always what actually leaves the student's pocket: recipes are counted in cooking
// units (a tomato, a cup of rice), the market list in the buying units students pay for (a heap
// of 5 tomatoes), per shopping trip, rounded up to whole heaps; bought meals cost their outside
// price per person. The budget check uses that total.
import { isAllowed, haveIngredients, chipIngredients, chipShort, chipFor } from './filters.js'
import { makePriceBook, buyLine, canCarry, round2 } from './pricing.js'
import { makeRng, shuffle } from './random.js'
import { STALLS, DEFAULT_STALL } from '../data/stalls.js'
import { marketOf } from '../data/markets.js'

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

// How many alternative recipes the search tries per meal slot (the cheapest per serving).
const CANDIDATES_PER_SLOT = 8

// Soft rule: an item that costs more than this, bought for a single meal (a yam tuber for one
// plate of yam chips), is scored as if it cost this share more. The search can still keep it
// if nothing else is cheaper; it never raises cash to avoid it.
const SINGLE_USE_MIN_COST = 10
const SINGLE_USE_WEIGHT = 0.5
const singleUsePenalty = (meals, cost) => (meals === 1 && cost > SINGLE_USE_MIN_COST + 1e-9 ? SINGLE_USE_WEIGHT * cost : 0)

// Soft rule: tomatoes and pepper come in heaps you can't split, and spoil fast without a fridge.
// Pieces left over from a heap of food that keeps under a week are scored at this share of what
// they cost, so between weeks of the same cash the one that uses up whole heaps wins. Like the
// single-use rule, it never raises cash.
const SPARE_WEIGHT = 0.5
const SPOILS_FAST_DAYS = 7

// Left over at the end of the week, for "Left over for next week": at least half a buying unit.
const LEFTOVER_MIN_UNITS = 0.5

// Repeat rules, strictest first. Looser levels are only used when too few recipes pass the
// filters to fill the week (for example: rice cooker only). The avoid list is never loosened.
//   max:   most times one recipe is planned in a week
//   mains: most of the 14 lunch and dinner slots one recipe may fill, leftovers included
//   gap:   1 = not on two days in a row, 0 = not twice in one day, -1 = no limit
const LEVELS = [
  { max: 2, mains: 3, gap: 1 },
  { max: 3, mains: 3, gap: 0 },
  { max: DAYS, mains: 3, gap: 0 },
  { max: Infinity, mains: Infinity, gap: -1 },
]

// ---------------------------------------------------------------- shopping trips
//
// With a fridge: one trip. Without one: a trip on each of the market's fresh_trip_days. Madina
// is far, so two (Saturday and Wednesday); the night market is on campus and open every
// evening, so three smaller ones (Saturday, Tuesday and Thursday). The first trip also buys the
// dry food for the whole week; each trip covers fresh food until the next one. The plan's week
// repeats, so Saturday's trip feeds this weekend and the start of next week. Food is only put on
// a trip if it is still good on the day it is cooked; otherwise (and always for food that keeps
// 1 day, like fresh fish and chicken) it is bought on the day.
//
// Buckets: 0..T-1 = the trips in order (0 = the first trip, or the one trip with a fridge),
// T + d = bought on day d.
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
export const ONE_TRIP = { key: 'all', day: 'Market', note: '' }

// The trips for a market, from its ISO weekdays (1 = Monday ... 7 = Sunday), with which trip
// covers each day and how many days after that trip the day is.
export function tripPlan(market, fridge) {
  if (fridge) return { trips: [ONE_TRIP], tripOfDay: ALL_DAYS.map(() => 0), daysAfter: ALL_DAYS.map(() => 0) }
  const days = [...new Set((market?.freshTripDays?.length ? market.freshTripDays : [6, 3]).map((n) => (((n - 1) % 7) + 7) % 7))]
  const first = days[0]
  // in week order from the first trip, so "until the next one" reads right
  const order = [...days].sort((a, b) => ((a - first + 7) % 7) - ((b - first + 7) % 7))
  const tripOfDay = []
  const daysAfter = []
  for (const d of ALL_DAYS) {
    let best = 0
    for (let t = 1; t < order.length; t++) if ((d - order[t] + 7) % 7 < (d - order[best] + 7) % 7) best = t
    tripOfDay.push(best)
    daysAfter.push((d - order[best] + 7) % 7)
  }
  const trips = order.map((day, t) => {
    const next = order[(t + 1) % order.length]
    const lastDay = DAY_FULL[(next + 6) % 7]
    const note =
      t === 0
        ? order.length === 1
          ? 'Dry food and fresh food for the whole week.'
          : `Dry food for the whole week, and fresh food until ${lastDay}.`
        : next === (day + 1) % 7
          ? `Fresh food for ${DAY_FULL[day]}.`
          : `Fresh food for ${DAY_FULL[day]} to ${lastDay}.`
    return { key: DAY_KEYS[day], day: DAY_FULL[day], note }
  })
  return { trips, tripOfDay, daysAfter }
}

function bucketFor(info, d, tp) {
  const T = tp.trips.length
  if (tp.trips[0] === ONE_TRIP) return 0
  const keeps = info.keepsDays ?? Infinity
  if (keeps <= 1) return T + d
  if (keeps >= 7) return 0
  return tp.daysAfter[d] <= keeps - 1 ? tp.tripOfDay[d] : T + d
}

// ---------------------------------------------------------------- context

function makeContext(inputs, data) {
  const ingredientsOf = new Map()
  for (const i of data.ingredients) {
    if (!ingredientsOf.has(i.recipeId)) ingredientsOf.set(i.recipeId, [])
    ingredientsOf.get(i.recipeId).push(i)
  }
  // Prices and trip days for the market the student shops at, and no other.
  const market = marketOf(data, inputs.market)
  const priceOf = makePriceBook(data, market.id)
  const byId = new Map(data.recipes.map((r) => [r.id, r]))
  const names = (r) => (ingredientsOf.get(r.id) || []).map((i) => i.ingredient)
  const isBuy = (r) => r?.getIt === 'buy'
  // "Already in your room?": never bought, never priced, costs nothing this week.
  const have = haveIngredients(inputs.have)
  // A recipe can only be planned if its price is known: bought meals need "Price outside",
  // cooked meals need a price for every ingredient. Missing prices are never guessed.
  const priced = (r) =>
    isBuy(r)
      ? r.priceOutside !== null && r.priceOutside !== undefined
      : (ingredientsOf.get(r.id) || []).length > 0 && ingredientsOf.get(r.id).every((i) => have.has(i.ingredient) || priceOf(i.ingredient))
  const allowed = data.recipes.filter((r) => isAllowed(r, names(r), inputs) && priced(r))

  const people = Math.max(1, Math.min(4, Math.round(inputs.people || 1)))
  const costCache = new Map()
  const costPerServing = (id) => {
    if (!costCache.has(id)) {
      const r = byId.get(id)
      const c = isBuy(r)
        ? r.priceOutside
        : (ingredientsOf.get(id) || []).reduce((sum, i) => (have.has(i.ingredient) ? sum : sum + i.amount * priceOf(i.ingredient).unitPrice), 0)
      costCache.set(id, c)
    }
    return costCache.get(id)
  }

  const fridge = !!inputs.cooking?.fridge
  const tp = tripPlan(market, fridge)
  const nb = tp.trips.length + DAYS // buckets: the trips, then one per day
  const bucketCache = new Map()
  const bucketsOf = (ing) => {
    if (!bucketCache.has(ing)) {
      const info = priceOf(ing)
      bucketCache.set(ing, ALL_DAYS.map((d) => bucketFor(info, d, tp)))
    }
    return bucketCache.get(ing)
  }

  const meals = { breakfast: !!inputs.meals?.breakfast, lunch: !!inputs.meals?.lunch, dinner: !!inputs.meals?.dinner }
  const pools = {}
  for (const slot of SLOTS) pools[slot] = allowed.filter((r) => r.meals.includes(MEAL_TAG[slot])).map((r) => r.id)

  // Fast pricing for the search: every ingredient gets a number, every recipe a list of
  // (ingredient number, amount per serving), and each ingredient a trip/day bucket per day.
  const ingNames = [...new Set(data.ingredients.map((i) => i.ingredient))].filter((n) => !have.has(n) && priceOf(n))
  const ingIndex = new Map(ingNames.map((n, i) => [n, i]))
  const infos = ingNames.map((n) => priceOf(n))
  const bucketOfIng = new Int8Array(ingNames.length * DAYS)
  infos.forEach((info, i) => ALL_DAYS.forEach((d) => (bucketOfIng[i * DAYS + d] = bucketFor(info, d, tp))))
  const vecs = new Map()
  for (const r of allowed) {
    if (isBuy(r)) continue
    // one entry per ingredient, so a meal counts once for each thing it uses
    const merged = new Map()
    for (const i of ingredientsOf.get(r.id) || []) {
      if (ingIndex.has(i.ingredient)) merged.set(ingIndex.get(i.ingredient), (merged.get(ingIndex.get(i.ingredient)) || 0) + i.amount)
    }
    vecs.set(r.id, { idx: Int32Array.from(merged.keys()), qty: Float64Array.from(merged.values()) })
  }
  const size = ingNames.length * nb
  const boughtIds = new Set(data.recipes.filter(isBuy).map((r) => r.id))
  const n = ingNames.length
  // heaps of food that spoil within the week, without a fridge (see SPARE_WEIGHT)
  const spoils = Uint8Array.from(infos, (info) => (!inputs.cooking?.fridge && info.heap && (info.keepsDays ?? Infinity) < SPOILS_FAST_DAYS ? 1 : 0))
  const fast = {
    n, infos, bucketOfIng, vecs, size, spoils,
    scratch: new Float64Array(size),
    markIng: new Uint8Array(n),
    touchedIng: new Int32Array(n),
    cdelta: new Int16Array(n),
  }

  // Cash for one trip's (or one day's) amount of an ingredient: whole buying units at full price.
  const bucketCost = (info, amount) => (amount > 1e-9 ? Math.ceil(amount / info.per - 1e-9) * info.price : 0)
  // The spare-pieces score for one trip's amount of a heap that spoils fast (see SPARE_WEIGHT).
  const bucketSpare = (info, amount) =>
    amount > 1e-9 ? SPARE_WEIGHT * (Math.ceil(amount / info.per - 1e-9) * info.per - amount) * info.unitPrice : 0

  return {
    inputs,
    answersKey: answersKey(inputs, data),
    byId,
    ingredientsOf,
    priceOf,
    costPerServing,
    bucketsOf,
    bucketCost,
    bucketSpare,
    have,
    fast,
    // Alternatives the search tries for each slot: the cheapest by cost per serving, to keep
    // planning fast on mid-range phones.
    candidates: Object.fromEntries(
      SLOTS.map((s) => [s, [...pools[s]].sort((a, b) => costPerServing(a) - costPerServing(b) || (a < b ? -1 : 1)).slice(0, CANDIDATES_PER_SLOT)]),
    ),
    isBought: (id) => boughtIds.has(id),
    pools,
    meals,
    people,
    fridge,
    market,
    tp,
    nb,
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
  const { max, mains, gap } = LEVELS[level]
  const cooked = idx.cooked.get(id)
  const leftover = idx.leftover.get(id)
  // Other times this recipe is planned (the slot being replaced does not count).
  let count = 0
  let mainsElsewhere = 0
  if (cooked) {
    for (const u of cooked) {
      if (u.d === d && u.slot === slot) continue
      count++
      if (u.slot !== 'breakfast') mainsElsewhere++
    }
  }
  if (count >= max) return false
  // Leftovers that come from the slot being replaced do not count.
  const leftoverOk = (e) => !(slot === 'dinner' && e === d + 1) && !(slot === 'lunch' && e === d)
  if (leftover) for (const e of leftover) if (leftoverOk(e)) mainsElsewhere++
  const extra = slot === 'dinner' && cooksExtra(slot, ctx.byId.get(id), d, choices, ctx)
  // lunch and dinner slots this recipe would fill: elsewhere, here, and tomorrow's leftover
  if (mainsElsewhere + (slot === 'breakfast' ? 0 : 1) + (extra ? 1 : 0) > mains) return false
  if (gap < 0) return true
  // Compare every day this pot is eaten (today, and tomorrow if it feeds a leftover lunch)
  // with every other day the recipe is eaten. Leftovers count only at the strictest level.
  const near = (e) => Math.abs(e - d) <= gap || (level === 0 && extra && Math.abs(e - (d + 1)) <= gap)
  if (cooked) for (const u of cooked) if (!(u.d === d && u.slot === slot) && near(u.d)) return false
  if (level === 0 && leftover) for (const e of leftover) if (leftoverOk(e) && near(e)) return false
  return true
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
  // the same for every search step of one plan: work it out once
  ctx.orderCache ??= new Map()
  if (ctx.orderCache.has(seed)) return ctx.orderCache.get(seed)
  const rng = makeRng(seed, 'cheap')
  const tie = new Map(Object.values(ctx.pools).flat().map((id) => [id, rng()]))
  const sorted = Object.fromEntries(
    SLOTS.map((s) => [s, [...ctx.pools[s]].sort((a, b) => ctx.costPerServing(a) - ctx.costPerServing(b) || tie.get(a) - tie.get(b))]),
  )
  const order = (slot) => sorted[slot]
  ctx.orderCache.set(seed, order)
  return order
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
      if (ctx.have.has(i.ingredient)) continue // already in their room
      needed.set(i.ingredient, (needed.get(i.ingredient) || 0) + i.amount * servings)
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
  const sums = new Float64Array(ctx.nb)
  for (let d = 0; d < DAYS; d++) {
    const a = needsByDay[d].get(ing)
    if (a) sums[buckets[d]] += a
  }
  let cost = 0
  for (let b = 0; b < ctx.nb; b++) {
    cost += ctx.bucketCost(info, sums[b], b)
  }
  return cost
}

// Calls fn(vector, servings) for each meal cooked on day d (not leftovers, not bought meals).
function forEachCooked(choices, ctx, d, fn) {
  for (const slot of SLOTS) {
    const id = ownRecipe(choices, d, slot, ctx)
    if (!id || ctx.isBought(id)) continue
    fn(ctx.fast.vecs.get(id), servingsFor(slot, ctx.byId.get(id), d, choices, ctx))
  }
}

// Amount of each ingredient in each trip/day bucket, as one flat array (ingredient * ctx.nb + bucket).
function weekSums(choices, ctx) {
  const { size, bucketOfIng } = ctx.fast
  const nb = ctx.nb
  const sums = new Float64Array(size)
  for (let d = 0; d < DAYS; d++) {
    forEachCooked(choices, ctx, d, (v, servings) => {
      for (let k = 0; k < v.idx.length; k++) {
        const i = v.idx[k]
        sums[i * nb + bucketOfIng[i * DAYS + d]] += v.qty[k] * servings
      }
    })
  }
  return sums
}

// How many cooked meals use each ingredient (a dinner cooked for double counts once).
function mealCounts(choices, ctx) {
  const counts = new Int16Array(ctx.fast.n)
  for (let d = 0; d < DAYS; d++) {
    forEachCooked(choices, ctx, d, (v) => {
      for (let k = 0; k < v.idx.length; k++) counts[v.idx[k]]++
    })
  }
  return counts
}

// Cash for ingredient i over the whole week, from weekSums().
function ingredientCash(i, sums, ctx) {
  const info = ctx.fast.infos[i]
  let cost = 0
  for (let b = 0, key = i * ctx.nb; b < ctx.nb; b++, key++) if (sums[key] > 1e-9) cost += ctx.bucketCost(info, sums[key])
  return cost
}

// Spare pieces of heaps that spoil fast, over the whole week (see SPARE_WEIGHT).
function ingredientSpare(i, sums, ctx) {
  if (!ctx.fast.spoils[i]) return 0
  const info = ctx.fast.infos[i]
  let pen = 0
  for (let b = 0, key = i * ctx.nb; b < ctx.nb; b++, key++) if (sums[key] > 1e-9) pen += ctx.bucketSpare(info, sums[key])
  return pen
}

// The soft score for a whole week: single use (see SINGLE_USE_WEIGHT) plus spare pieces of
// heaps that spoil fast (see SPARE_WEIGHT).
function penaltyOf(choices, ctx) {
  const sums = weekSums(choices, ctx)
  const counts = mealCounts(choices, ctx)
  let pen = 0
  for (let i = 0; i < ctx.fast.n; i++) {
    if (counts[i] === 1) pen += singleUsePenalty(1, ingredientCash(i, sums, ctx))
    pen += ingredientSpare(i, sums, ctx)
  }
  return round2(pen)
}

// Same total as assemble(): the cash handed over this week (the market list at full prices,
// both trips and buys on the day, plus bought meals), without building lists and words.
function totalOf(choices, ctx) {
  const sums = weekSums(choices, ctx)
  const { infos } = ctx.fast
  let total = 0
  for (let key = 0; key < sums.length; key++) {
    if (sums[key] > 1e-9) total += ctx.bucketCost(infos[(key / ctx.nb) | 0], sums[key])
  }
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

// "Tomatoes and kontomire spoil fast without a fridge." For the trips after the first.
function freshTripNote(trip, items, ctx) {
  // Name the vegetables that spoil fastest (that is what the second trip is for).
  const veg = (i) => (i.stall === 'Vegetable stall' ? 0 : 1)
  const fresh = [...items]
    .sort((a, b) => veg(a) - veg(b) || (ctx.priceOf(a.ingredient).keepsDays ?? 99) - (ctx.priceOf(b.ingredient).keepsDays ?? 99))
    .slice(0, 2)
    .map((i) => i.ingredient.replace(/^fresh\s+/i, ''))
  if (!fresh.length) return `Nothing fresh to buy on this trip this week.`
  const names = fresh.map((n, i) => (i === 0 ? n[0].toUpperCase() + n.slice(1) : n.toLowerCase())).join(' and ')
  const verb = fresh.length === 1 && !/s$/i.test(fresh[0]) ? 'spoils' : 'spoil'
  return `${trip.note} ${names} ${verb} fast without a fridge.`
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
    const stall = info.item.stall || DEFAULT_STALL
    const sums = new Float64Array(ctx.nb)
    for (let d = 0; d < DAYS; d++) sums[buckets[d]] += needs[d].get(ing) || 0
    for (let b = 0; b < ctx.nb; b++) {
      if (sums[b] <= 1e-9) continue
      const line = { ...buyLine(ing, sums[b], info), stall }
      const T = ctx.tp.trips.length
      if (b < T) {
        shoppingList.push({ ...line, trip: ctx.tp.trips[b].key })
      } else {
        const d = b - T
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
  const trips = ctx.tp.trips.map((trip, t) => {
    const items = shoppingList.filter((i) => i.trip === trip.key)
    return { ...trip, note: t > 0 ? freshTripNote(trip, items, ctx) : trip.note, total: sum(items) }
  })
  // Cash at the market this week: every trip and buys on the day, at full prices.
  const marketTotal = round2(sum(shoppingList) + sum(dayBuys))
  boughtTotal = round2(boughtTotal)

  // Per ingredient: what is bought, what the week uses, and which cooked meals use it.
  const bought = new Map()
  for (const line of [...shoppingList, ...dayBuys]) {
    const b = bought.get(line.ingredient) || { amount: 0, needed: 0, cost: 0 }
    b.amount += line.count * ctx.priceOf(line.ingredient).per
    b.needed += line.needed
    b.cost += line.cost
    bought.set(line.ingredient, b)
  }
  const usedBy = new Map() // ingredient -> [meal]
  for (const day of days) {
    for (const meal of Object.values(day.meals)) {
      if (meal?.kind !== 'cooked') continue
      for (const ing of new Set((ctx.ingredientsOf.get(meal.recipeId) || []).map((i) => i.ingredient))) {
        if (!usedBy.has(ing)) usedBy.set(ing, [])
        usedBy.get(ing).push(meal)
      }
    }
  }

  // "You'll have yam left over. Boiled yam and egg stew uses it too." An item over
  // SINGLE_USE_MIN_COST that only one meal uses, with some of it left.
  for (const [ing, b] of bought) {
    const meals = usedBy.get(ing) || []
    const info = ctx.priceOf(ing)
    if (meals.length !== 1 || b.cost <= SINGLE_USE_MIN_COST + 1e-9) continue
    if (b.amount - b.needed < 0.05 * info.per) continue
    const meal = meals[0]
    const other = [...new Set(Object.values(ctx.pools).flat())]
      .filter((id) => id !== meal.recipeId && !ctx.isBought(id) && (ctx.ingredientsOf.get(id) || []).some((i) => i.ingredient === ing))
      .sort((x, y) => ctx.costPerServing(x) - ctx.costPerServing(y) || (x < y ? -1 : 1))[0]
    meal.singleUse = [...(meal.singleUse || []), { ingredient: ing, name: ing.toLowerCase(), alsoIn: other ? ctx.byId.get(other).name : null }]
  }

  // "Left over for next week: sugar, palm oil, tom brown." Food that keeps a month or more and
  // can be closed again (no opened tins or sachets), with at least half a buying unit left.
  const leftovers = [...bought]
    .filter(([ing, b]) => canCarry(ctx.priceOf(ing)) && b.amount - b.needed >= LEFTOVER_MIN_UNITS * ctx.priceOf(ing).per - 1e-9)
    .map(([ing]) => ({ ingredient: ing, chip: chipFor(ing), name: chipShort(chipFor(ing)) }))
    .sort((a, b) => a.name.localeCompare(b.name))

  // "Not on your list because you have it: oil, sugar." Only what this week would have used.
  const haveUsed = (ctx.inputs.have || [])
    .filter((chip) => chipIngredients(chip).some((i) => usedBy.has(i)))
    .map(chipShort)

  return {
    days,
    shoppingList,
    trips,
    dayBuys,
    marketTotal,
    boughtTotal,
    // The one number the budget is checked against: cash handed over this week.
    total: round2(marketTotal + boughtTotal),
    perServingTotal: round2(perServingTotal),
    haveUsed,
    leftovers,
    usedFallbackPrices: [...shoppingList, ...dayBuys].some((i) => i.estimated),
    // Every price on the list is the median of student reports at this market.
    allStudentPrices: shoppingList.length + dayBuys.length > 0 && [...shoppingList, ...dayBuys].every((i) => i.fromStudents),
    market: { id: ctx.market.id, name: ctx.market.name, shortName: ctx.market.shortName },
  }
}

// ---------------------------------------------------------------- the search

// Local search on cash: the market list (whole buying units at full price, per trip, plus buys
// on the day) plus bought meals. Pass over every meal slot; for each, try every valid
// alternative recipe and keep the change that scores best, if any helps. A change may never
// raise cash. The score is cash plus the soft penalties (SINGLE_USE_WEIGHT, SPARE_WEIGHT), so
// between changes that save the same, the one that stops buying a whole unit for one meal, or
// uses up a heap of tomatoes, wins. A
// changed dinner re-links tomorrow's leftover lunch. Every change must still pass every rule
// (avoid list, cooking setup, repeat and variety limits, bought-meal cap). Repeat passes until
// a pass changes nothing, the week reaches `target`, or MAX_PASSES.
//
// With tidyOnly, the week already fits: only changes that cut the soft penalties without raising
// cash are made (swap the yam chips out, give the yam a second meal, finish the heap).
//
// Changing one meal only touches that day and the next day's lunch (leftovers), so each trial
// re-counts just the ingredients those two days use.
const MAX_PASSES = 20

function improve(choices, ctx, seed, allowRelax, target, { tidyOnly = false } = {}) {
  const refill = cheapestOrder(ctx, seed)
  const { infos, bucketOfIng, scratch, markIng, touchedIng, cdelta, spoils } = ctx.fast
  let best = choices
  let bestTotal = totalOf(best, ctx)
  let state = null

  // Take the old days' meals out and put the new days' meals in, per ingredient and bucket.
  let nt = 0
  const addDay = (c, dd, sign) =>
    forEachCooked(c, ctx, dd, (v, servings) => {
      for (let k = 0; k < v.idx.length; k++) {
        const i = v.idx[k]
        if (!markIng[i]) { markIng[i] = 1; touchedIng[nt++] = i }
        scratch[i * ctx.nb + bucketOfIng[i * DAYS + dd]] += sign * v.qty[k] * servings
        cdelta[i] += sign
      }
    })
  // Change in cash and in the single-use penalty, re-pricing only the ingredients that moved.
  const settle = ({ sums, counts }) => {
    let cash = 0
    let pen = 0
    for (let t = 0; t < nt; t++) {
      const i = touchedIng[t]
      const info = infos[i]
      let before = 0
      let after = 0
      let spare = 0
      for (let b = 0, key = i * ctx.nb; b < ctx.nb; b++, key++) {
        const was = sums[key]
        const x = scratch[key]
        if (was === 0 && x === 0) continue
        before += ctx.bucketCost(info, was)
        after += ctx.bucketCost(info, was + x)
        if (spoils[i]) spare += ctx.bucketSpare(info, was + x) - ctx.bucketSpare(info, was)
        scratch[key] = 0
      }
      cash += after - before
      pen += singleUsePenalty(counts[i] + cdelta[i], after) - singleUsePenalty(counts[i], before) + spare
      cdelta[i] = 0
      markIng[i] = 0
    }
    nt = 0
    return { cash, pen }
  }
  const going = () => tidyOnly || bestTotal > target

  for (let pass = 0; pass < MAX_PASSES && going(); pass++) {
    let changed = false
    for (let d = 0; d < DAYS && going(); d++) {
      for (const slot of SLOTS) {
        if (!going()) break
        const current = best[slot][d]
        if (!current) continue
        if (!state) state = { idx: usageIndex(best, ctx), sums: weekSums(best, ctx), counts: mealCounts(best, ctx) }
        const { idx } = state
        // never make repeats worse than now, and never loosen them in a week that did not need it
        const limit = allowRelax ? levelOf(current, d, slot, best, ctx, idx) : 0
        const capNow = boughtCapOk(current, d, slot, best, ctx)
        const boughtBefore = dayBought(best, ctx, d) + (slot === 'dinner' && d < DAYS - 1 ? dayBought(best, ctx, d + 1) : 0)
        let move = null
        for (const cand of ctx.candidates[slot]) {
          if (cand === current) continue
          if (limit === 0 ? !allowedAt(cand, d, slot, best, ctx, 0, idx) : levelOf(cand, d, slot, best, ctx, idx) > limit) continue
          if (capNow && !boughtCapOk(cand, d, slot, best, ctx)) continue
          let change
          let trial = null
          if (slot === 'dinner') {
            // a dinner can change tomorrow's lunch (leftovers), so try it on a copy
            trial = cloneChoices(best)
            trial[slot][d] = cand
            const notes = { relaxed: false }
            renormalizeAfter(trial, ctx, refill, notes, d, slot)
            if (notes.relaxed && !allowRelax) continue
            const days = d < DAYS - 1 ? [d, d + 1] : [d]
            for (const dd of days) { addDay(best, dd, -1); addDay(trial, dd, 1) }
            change = settle(state)
            change.cash += dayBought(trial, ctx, d) + (d < DAYS - 1 ? dayBought(trial, ctx, d + 1) : 0) - boughtBefore
          } else {
            // breakfast and lunch touch nothing else: try it in place
            addDay(best, d, -1)
            best[slot][d] = cand
            addDay(best, d, 1)
            const boughtAfter = dayBought(best, ctx, d)
            best[slot][d] = current
            change = settle(state)
            change.cash += boughtAfter - boughtBefore
          }
          if (change.cash > 1e-6) continue // never raise cash
          if (tidyOnly && change.pen > -0.005) continue
          const score = change.cash + change.pen
          if (score < -0.005 && (!move || score < move.score)) move = { cand, trial, score }
        }
        if (move) {
          if (move.trial) best = move.trial
          else { best = cloneChoices(best); best[slot][d] = move.cand }
          bestTotal = totalOf(best, ctx)
          state = null
          changed = true
        }
      }
    }
    if (!changed) break
  }
  return best
}

// ---------------------------------------------------------------- public API

function finish(choices, ctx, seed, extra) {
  const a = assemble(choices, ctx)
  const emptySlots = SLOTS.filter((s) => ctx.meals[s] && ctx.pools[s].length === 0)
  const over = round2(a.total - ctx.budget)
  return {
    version: 5,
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
    searchedToBottom: false,
    ...extra,
  }
}

// How many extra starting weeks to try when the first one does not fit the budget.
const RESTARTS = 2
// After that, how many times to shake the best week (change a few meals at random) and
// search again. Buying in whole heaps, cups and sachets makes single swaps get stuck: a
// cheaper week often needs two meals to share an ingredient at once.
const KICKS = 24
// ...stopping early once this many shakes in a row found nothing cheaper.
const STALE_KICKS = 8
// The fixed anchor search (see search()).
const ANCHOR_RESTARTS = 6
const ANCHOR_KICKS = 150
const ANCHOR_STALE_KICKS = 48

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

// Cheaper in cash wins; at the same cash, the lower soft score (fewer whole units bought for a
// single meal, fewer spare pieces of heaps that spoil).
const better = (a, b) => a.total < b.total - 0.005 || (a.total <= b.total + 0.005 && a.pen < b.pen - 0.005)

const scoredWeek = (choices, relaxed, ctx) => ({ choices, total: totalOf(choices, ctx), pen: penaltyOf(choices, ctx), relaxed })

// A starting week from `order`, made cheaper as far as `target` needs.
function attemptFrom(ctx, seed, target, order) {
  const notes = { relaxed: false }
  return scoredWeek(improve(normalize(emptyChoices(), ctx, order, notes), ctx, seed, notes.relaxed, target), notes.relaxed, ctx)
}

// Other starting weeks, then shakes of the best week (change a few meals at random, search
// again), until a week reaches `target` or the effort runs out.
function searchMore(ctx, seed, target, best, effort, firstOrders) {
  for (const makeOrder of firstOrders) {
    if (best.total <= target) break
    const next = attemptFrom(ctx, seed, target, makeOrder())
    if (better(next, best)) best = next
  }
  const rng = makeRng(seed, 'kick')
  const refill = cheapestOrder(ctx, seed)
  for (let k = 0, stale = 0; k < effort.kicks && stale < effort.stale && best.total > target; k++) {
    stale++
    const shaken = kick(best.choices, ctx, rng, best.relaxed, refill)
    if (!shaken) continue
    const next = scoredWeek(improve(shaken, ctx, seed, best.relaxed, target), best.relaxed, ctx)
    if (better(next, best)) {
      best = next
      stale = 0
    }
  }
  return best
}

// The anchor: the same fixed search for everyone with these answers, run to the bottom. It does
// not depend on the seed or the budget, so it is worked out once and remembered (the Budget
// screen's background run pays for it). Remembering never changes a result.
const ANCHOR_SEED = 'anchor'
const anchorMemo = new Map()
const ANCHOR_MEMO_SIZE = 12

export function answersKey(inputs, data) {
  const { budget, ...answers } = inputs
  void budget
  const dataKey = `${data.recipes.length}:${data.ingredients.length}:${JSON.stringify(data.items ?? null).length}:${JSON.stringify(data.prices).length}:${JSON.stringify(data.markets ?? null)}`
  return JSON.stringify([answers, dataKey])
}

function anchorWeek(ctx) {
  const key = ctx.answersKey
  if (anchorMemo.has(key)) return anchorMemo.get(key)
  const effort = { kicks: ANCHOR_KICKS, stale: ANCHOR_STALE_KICKS }
  const start = attemptFrom(ctx, ANCHOR_SEED, -Infinity, cheapestOrder(ctx, ANCHOR_SEED))
  const orders = []
  for (let k = 1; k <= ANCHOR_RESTARTS; k++) orders.push(() => shuffledOrder(ctx, ANCHOR_SEED, 'restart' + k))
  const week = searchMore(ctx, ANCHOR_SEED, -Infinity, start, effort, orders)
  anchorMemo.set(key, week)
  if (anchorMemo.size > ANCHOR_MEMO_SIZE) anchorMemo.delete(anchorMemo.keys().next().value)
  return week
}

// The whole search, in this order, stopping as soon as a week reaches `target`:
//   1. the student's own shuffled week, made cheaper (roomy budgets stop here: weeks stay varied);
//   2. the anchor week, the same for everyone with these answers, so the cheapest week and the
//      "This week starts at about…" number hardly depend on the seed;
//   3. the student's own restarts and shakes, from the better of the two.
// With target -Infinity it runs to the bottom (cheapestPlan). Either way it ends with a tidy
// pass (see improve) that never raises cash. Because the order never depends on the target, a
// budget of at least the cheapest week always fits: the search meets that week on the way.
function search(ctx, seed, target) {
  let best = attemptFrom(ctx, seed, target, shuffledOrder(ctx, seed, 'fill'))
  if (best.total > target) {
    const anchored = anchorWeek(ctx)
    if (better(anchored, best)) best = anchored
  }
  if (best.total > target) {
    const orders = [() => cheapestOrder(ctx, seed)]
    for (let k = 1; k <= RESTARTS; k++) orders.push(() => shuffledOrder(ctx, seed, 'restart' + k))
    best = searchMore(ctx, seed, target, best, { kicks: KICKS, stale: STALE_KICKS }, orders)
  }
  const choices = improve(best.choices, ctx, seed, best.relaxed, target, { tidyOnly: true })
  const total = totalOf(choices, ctx)
  // Over the target here means the full search ran and this is the cheapest week it found.
  return { choices, total, relaxed: best.relaxed, searchedToBottom: total > target }
}

export function generatePlan(inputs, data, seed = 'chopplan') {
  const ctx = makeContext(inputs, data)
  const best = search(ctx, seed, ctx.budget)
  return finish(best.choices, ctx, seed, { repeatsRelaxed: best.relaxed, searchedToBottom: best.searchedToBottom })
}

// For tests: one starting week, and the same week after the local search ran to the bottom.
export function searchOnce(inputs, data, seed = 'chopplan') {
  const ctx = makeContext(inputs, data)
  const notes = { relaxed: false }
  const start = normalize(emptyChoices(), ctx, shuffledOrder(ctx, seed, 'fill'), notes)
  const before = finish(cloneChoices(start), ctx, seed, { repeatsRelaxed: notes.relaxed })
  const searched = improve(cloneChoices(start), ctx, seed, notes.relaxed, -Infinity)
  const after = finish(searched, ctx, seed, { repeatsRelaxed: notes.relaxed })
  const tidied = finish(improve(cloneChoices(searched), ctx, seed, notes.relaxed, -Infinity, { tidyOnly: true }), ctx, seed, { repeatsRelaxed: notes.relaxed })
  before.penalty = penaltyOf(start, ctx)
  after.penalty = penaltyOf(searched, ctx)
  tidied.penalty = penaltyOf(tidied.choices, ctx)
  return { before, after, tidied }
}

// The cheapest week in cash the search can find for these answers (budget ignored). With the
// same seed, generatePlan at a budget of at least this total always fits: it follows the same
// seeded search and stops as soon as it gets there, and the tidy pass never raises cash.
export function cheapestPlan(inputs, data, seed = 'chopplan') {
  const ctx = makeContext(inputs, data)
  const best = search(ctx, seed, -Infinity)
  return finish(best.choices, ctx, seed, { repeatsRelaxed: best.relaxed, searchedToBottom: true })
}

// For tests: the same meals, priced with other answers (for example more already in the room).
export function priceChoices(choices, inputs, data, seed = 'chopplan') {
  return finish(cloneChoices(choices), makeContext(inputs, data), seed, {})
}

// generatePlan at a budget below the cheapest week runs the whole search, the same as
// cheapestPlan (no week it visits fits, so it never stops early), and returns the same week.
// So a cheapest week already worked out can stand in for it: only the budget fields change.
export function rebudget(cheapest, inputs) {
  const budget = Number(inputs.budget) || 0
  const over = round2(cheapest.total - budget)
  return { ...cheapest, inputs: structuredClone(inputs), budget, overBudgetBy: over > 0 ? over : 0, searchedToBottom: true }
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
