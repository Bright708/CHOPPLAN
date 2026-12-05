import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { itemKey } from '../plan/generatePlan.js'
import { newSeed } from '../plan/random.js'

// default: the cheapest week for the default answers (1 person, 3 meals, gas burner) across many
// seeds, rounded up to 10, so nobody starts on an over-budget week. Re-run it when prices change.
export const BUDGET = { min: 30, max: 600, step: 10, default: 210 }

export const defaultInputs = {
  budget: BUDGET.default,
  people: 1,
  meals: { breakfast: true, lunch: true, dinner: true },
  cooking: { gas: true, riceCooker: false, electric: false, fridge: false },
  avoid: [],
  other: '',
  have: [], // "Already in your room?" chips
}

export const useStore = create(
  persist(
    (set, get) => ({
      inputs: defaultInputs,
      plan: null,
      seed: null,
      day: 0,
      checked: {},
      seenWeekTips: false, // the one-time "how your week works" card
      plansMade: 0,
      // The seed for the next plan. The Budget screen's "This week starts at about…" is worked out
      // with it too, so that number is exactly what the plan comes to.
      planSeed: newSeed(),
      // Cheapest week for the current answers: { key, total }, or null while it is being worked out.
      minBudget: null,

      dismissWeekTips: () => set({ seenWeekTips: true }),
      setMinBudget: (minBudget) => set({ minBudget }),
      setBudget: (budget) =>
        set((s) => ({ inputs: { ...s.inputs, budget: Math.max(BUDGET.min, Math.min(BUDGET.max, budget)) } })),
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
      setPlan: (plan, seed) =>
        set((s) => ({
          plan,
          seed: seed ?? get().seed,
          day: 0,
          checked: {},
          plansMade: s.plansMade + 1,
          seenWeekTips: s.seenWeekTips || s.plansMade >= 1,
        })),
      updatePlan: (plan) =>
        set((s) => {
          // keep ticks only for items that are still on the same trip's list
          const keep = new Set(plan.shoppingList.map(itemKey))
          const checked = Object.fromEntries(Object.entries(s.checked).filter(([k]) => keep.has(k)))
          return { plan, checked }
        }),
      setDay: (day) => set({ day }),
      // key: itemKey(item), so the same food on the Saturday and Wednesday trips ticks separately
      toggleChecked: (key) => set((s) => ({ checked: { ...s.checked, [key]: !s.checked[key] } })),
    }),
    {
      name: 'chopplan',
      version: 3,
      // Plans before version 3 counted month-long food (oil, sugar) at its full price each week, and
      // version 1 plans had no trips or bought meals: keep the student's answers, drop the old plan.
      migrate: (state, version) =>
        version < 3
          ? {
              ...state,
              inputs: { ...defaultInputs, ...state.inputs },
              plan: null,
              seed: null,
              day: 0,
              checked: {},
              plansMade: state.plan ? 1 : 0,
            }
          : state,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        inputs: s.inputs,
        plan: s.plan,
        seed: s.seed,
        day: s.day,
        checked: s.checked,
        seenWeekTips: s.seenWeekTips,
        plansMade: s.plansMade,
        planSeed: s.planSeed,
      }),
    },
  ),
)
