// No screen ever shows a weight or a volume: students buy by the heap, the cup and the piece.
import { describe, it, expect, beforeAll } from 'vitest'
import { renderToString } from 'react-dom/server'
import { useStore, defaultInputs } from '../store/useStore.js'
import { useData } from '../data/useData.js'
import { generatePlan } from '../plan/generatePlan.js'
import { loadSheetData, baseInputs } from '../plan/testData.js'
import { listText } from '../share.js'
import Welcome from './Welcome.jsx'
import Budget from './Budget.jsx'
import Cooking from './Cooking.jsx'
import Avoid from './Avoid.jsx'
import Week from './Week.jsx'
import Market from './Market.jsx'
import Feedback from './Feedback.jsx'
import PriceSurvey from './PriceSurvey.jsx'
import MealSheet from '../components/MealSheet.jsx'

const data = loadSheetData({ checked: true })

// "250 g", "1.5 kg", "350 ml", "2 litres", "grams", "kilos": as a unit, anywhere on the screen.
const WEIGHT = /(\d\s*(g|kg|ml|l)\b|\b(kg|ml|grams?|kilos?|kilograms?|litres?|liters?|millilitres?)\b)/i
const textOf = (html) => html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ')

const PLANS = [
  ['night market, no fridge', baseInputs({ market: 'night_market' })],
  ['Madina, fridge, 2 people', baseInputs({ market: 'madina', people: 2, cooking: { gas: true, riceCooker: true, electric: false, fridge: true } })],
  ['4 people, rice cooker only', baseInputs({ people: 4, cooking: { gas: false, riceCooker: true, electric: false, fridge: false } })],
]

// Rendering on the server reads a store's starting state, so the test writes into that too.
const set = (store, patch) => {
  store.setState(patch)
  Object.assign(store.getInitialState(), patch)
}

beforeAll(() => {
  set(useData, { status: 'ready', data, source: 'local-csv' })
})

describe('no grams, kilos, millilitres or litres on any screen', () => {
  it.each([
    ['Welcome', Welcome],
    ['Budget', Budget],
    ['Cooking', Cooking],
    ['Avoid', Avoid],
    ['Feedback', Feedback],
    ['PriceSurvey', PriceSurvey],
  ])('%s', (name, Screen) => {
    set(useStore, { inputs: defaultInputs, plan: null })
    const text = textOf(renderToString(<Screen />))
    expect(text.length).toBeGreaterThan(20)
    expect(text).not.toMatch(WEIGHT)
  })

  it.each(PLANS)('the week, the market list, every recipe sheet and the WhatsApp text: %s', (_, inputs) => {
    for (const seed of ['a', 'b']) {
      const plan = generatePlan(inputs, data, seed)
      set(useStore, { inputs, plan, checked: {} })
      for (const html of [renderToString(<Week />), renderToString(<Market />)]) {
        const text = textOf(html)
        expect(text).toMatch(/GH¢/)
        expect(text).not.toMatch(WEIGHT)
      }
      expect(listText(plan)).not.toMatch(WEIGHT)
      const meals = plan.days.flatMap((d) => Object.values(d.meals).filter(Boolean))
      for (const meal of meals) {
        const text = textOf(renderToString(<MealSheet meal={meal} onClose={() => {}} />))
        expect(text, meal.name).not.toMatch(WEIGHT)
        if (meal.kind === 'cooked') expect(text).toMatch(/What you need/)
      }
    }
  })

  it('the check itself catches weights', () => {
    for (const bad of ['250 g', '1.5kg', '350 ml', '2 litres', 'about 80 grams', 'per kg']) expect(bad).toMatch(WEIGHT)
    for (const ok of ['2 heaps of tomatoes (about 10)', '½ cup of rice', 'about 2 spoons', 'GH¢12', 'eggs', 'a little pepper', 'Gari & beans (gob3)']) {
      expect(ok).not.toMatch(WEIGHT)
    }
  })
})
