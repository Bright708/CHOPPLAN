import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { itemKey } from '../plan/generatePlan.js'

export const BUDGET = { min: 30, max: 600, step: 10, default: 150 }

export const defaultInputs = {
  budget: BUDGET.default,
  people: 1,
  meals: { breakfast: true, lunch: true, dinner: true },
  cooking: { gas: true, riceCooker: false, electric: false, fridge: false },
  avoid: [],
  other: '',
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

      dismissWeekTips: () => set({ seenWeekTips: true }),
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

      setPlan: (plan, seed) => set({ plan, seed: seed ?? get().seed, day: 0, checked: {} }),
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
      version: 2,
      // Version 1 plans had no trips or bought meals: keep the student's answers, drop the old plan.
      migrate: (state, version) =>
        version < 2 ? { ...state, plan: null, seed: null, day: 0, checked: {} } : state,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        inputs: s.inputs,
        plan: s.plan,
        seed: s.seed,
        day: s.day,
        checked: s.checked,
        seenWeekTips: s.seenWeekTips,
      }),
    },
  ),
)
