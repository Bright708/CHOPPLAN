import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { itemKey } from '../plan/generatePlan.js'
import { newSeed } from '../plan/random.js'
import { carryOverFrom, applyCarryOver } from '../plan/carryOver.js'
import { trackPlan } from '../lib/planEvents.js'
import { DEFAULT_MARKET } from '../data/markets.js'
import { track } from '../lib/track.js'

// default: the cheapest week in cash for the default answers (night market, 1 person, breakfast
// and dinner, gas burner, no fridge, nothing avoided, nothing already in the room): up to GH¢179.50
// with the night market's three trips and the heap prices Bright checked there, rounded up to
// 10, so nobody starts on an over-budget week. Students who also want lunch tap it on, and the
// Budget screen shows what that week starts at.
// Re-check it when prices change (defaultCase.test.js fails if it is wrong).
export const BUDGET = { min: 30, max: 600, step: 10, default: 180 }

// The same for all three meals (GH¢274.20): where a returning student on an old default budget
// moves to, since they keep the meals they chose.
export const THREE_MEALS_START = 280

const OLD_DEFAULTS = [150, 210, 220, 230]

export const defaultInputs = {
  market: DEFAULT_MARKET, // "Where do you shop?"
  budget: BUDGET.default,
  people: 1,
  meals: { breakfast: true, lunch: false, dinner: true },
  cooking: { gas: true, riceCooker: false, electric: false, fridge: false },
  avoid: [],
  other: '',
  have: [], // "Already in your room?" chips
}

// Saved answers from an older version of the app (see the notes above useStore's persist options).
export function migrateSaved(state, version) {
  let s = state
  // 6: selling units. Plans before it were priced by the kg: drop the plan, keep the answers.
  if (version < 6) {
    s = { ...s, plan: null, seed: null, day: 0, checked: {}, plansMade: s.plansMade ?? (s.plan ? 1 : 0) }
  }
  const budget = s.inputs?.budget
  const meals = { ...defaultInputs.meals, ...s.inputs?.meals }
  const start = meals.breakfast && !meals.lunch && meals.dinner ? BUDGET.default : THREE_MEALS_START
  s = {
    ...s,
    inputs: {
      ...defaultInputs,
      ...s.inputs,
      market: s.inputs?.market || DEFAULT_MARKET,
      budget: budget === undefined ? BUDGET.default : OLD_DEFAULTS.includes(budget) ? start : budget,
    },
  }
  if (s.plan && !s.plan.market) s = { ...s, plan: { ...s.plan, market: { id: 'madina', name: 'Madina market', shortName: 'Madina' } } }
  return s
}

export const useStore = create(
  persist(
    (set, get) => ({
      inputs: defaultInputs,
      plan: null,
      seed: null,
      day: 0,
      checked: {},
      tickCounted: false, // item_ticked was sent for this list
      seenWeekTips: false, // the one-time "how your week works" card
      plansMade: 0,
      // The seed for the next plan. The Budget screen's "This week starts at about…" is worked out
      // with it too, so that number is exactly what the plan comes to.
      planSeed: newSeed(),
      // Cheapest week for the current answers: { key, total }, or null while it is being worked out.
      minBudget: null,
      // Left over from the last plan, for "Already in your room?" next time (see carryOver.js).
      carryOver: null,

      dismissWeekTips: () => set({ seenWeekTips: true }),
      setMinBudget: (minBudget) => set({ minBudget }),
      // Called when the student starts planning: pre-tick last week's leftovers, once.
      applyCarryOver: () =>
        set((s) => {
          const next = applyCarryOver(s.carryOver, s.inputs.have || [])
          return next ? { carryOver: next.carry, inputs: { ...s.inputs, have: next.have } } : {}
        }),
      setBudget: (budget) =>
        set((s) => ({ inputs: { ...s.inputs, budget: Math.max(BUDGET.min, Math.min(BUDGET.max, budget)) } })),
      setMarket: (market) => set((s) => ({ inputs: { ...s.inputs, market } })),
      setPeople: (people) => set((s) => ({ inputs: { ...s.inputs, people } })),
      toggleMeal: (key) =>
        set((s) => {
          const meals = s.inputs.meals
          const on = Object.values(meals).filter(Boolean).length
          if (meals[key] && on === 1) return {} // at least one meal stays on
          return { inputs: { ...s.inputs, meals: { ...meals, [key]: !meals[key] } } }
        }),
      toggleCooking: (key) =>
        set((s) => ({ inputs: { ...s.inputs, cooking: { ...s.inputs.cooking, [key]: !s.inputs.cooking[key] } } })),
      toggleAvoid: (food) =>
        set((s) => {
          const avoid = s.inputs.avoid.includes(food)
            ? s.inputs.avoid.filter((f) => f !== food)
            : [...s.inputs.avoid, food]
          return { inputs: { ...s.inputs, avoid } }
        }),
      setOther: (other) => set((s) => ({ inputs: { ...s.inputs, other } })),
      toggleHave: (chip) =>
        set((s) => {
          const have = s.inputs.have || []
          return { inputs: { ...s.inputs, have: have.includes(chip) ? have.filter((c) => c !== chip) : [...have, chip] } }
        }),

      // The tips card shows on the first plan only.
      setPlan: (plan, seed) => {
        trackPlan(plan, get().carryOver)
        set((s) => ({
          plan,
          seed: seed ?? get().seed,
          day: 0,
          checked: {},
          plansMade: s.plansMade + 1,
          seenWeekTips: s.seenWeekTips || s.plansMade >= 1,
          carryOver: carryOverFrom(plan),
          tickCounted: false,
        }))
      },
      updatePlan: (plan) =>
        set((s) => {
          // keep ticks only for items that are still on the same trip's list
          const keep = new Set(plan.shoppingList.map(itemKey))
          const checked = Object.fromEntries(Object.entries(s.checked).filter(([k]) => keep.has(k)))
          return { plan, checked }
        }),
      setDay: (day) => set({ day }),
      // key: itemKey(item), so the same food on the Saturday and Wednesday trips ticks separately
      toggleChecked: (key) =>
        set((s) => {
          const ticking = !s.checked[key]
          // counted once per list: the first tick only
          if (ticking && !s.tickCounted) track('item_ticked')
          return { checked: { ...s.checked, [key]: ticking }, tickCounted: s.tickCounted || ticking }
        }),
    }),
    {
      name: 'chopplan',
      version: 6,
      // Before 4: keep the student's answers, drop the old plan (version 3 plans checked the
      // budget against a weekly share of oil and sugar instead of cash; older ones had no trips
      // or bought meals).
      // 5: markets. Everyone starts on the night market, where most students shop. The last plan
      // is kept: it was made with Madina prices, and says so.
      // Either way, a budget still on an old default (150, 210, 220, 230) moves to the starting
      // price for the student's meals: today's default for breakfast and dinner, otherwise the
      // three-meal one (THREE_MEALS_START).
      migrate: migrateSaved,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        inputs: s.inputs,
        plan: s.plan,
        seed: s.seed,
        day: s.day,
        checked: s.checked,
        tickCounted: s.tickCounted,
        seenWeekTips: s.seenWeekTips,
        plansMade: s.plansMade,
        planSeed: s.planSeed,
        carryOver: s.carryOver,
      }),
    },
  ),
)
