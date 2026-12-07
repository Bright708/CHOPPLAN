import { useEffect } from 'react'
import Bowl from '../components/Bowl.jsx'
import { PrimaryButton, StepHeader, Screen } from '../components/ui.jsx'
import { useStore, BUDGET } from '../store/useStore.js'
import { go } from '../router.js'
import { useMinBudget, roundUpTen } from '../plan/useMinBudget.js'
import { useData } from '../data/useData.js'
import { DEFAULT_MARKETS, marketLabel } from '../data/markets.js'

const PEOPLE = [['Me', 1, 'Just me'], ['2', 2, '2 people'], ['3', 3, '3 people'], ['4+', 4, '4 or more people']]
const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']]

export function bowlNote(b) {
  return b < 100 ? 'Tight, but we can make it work' : b < 190 ? 'Enough for simple, filling meals' : 'Room for chicken and fish too'
}

export default function Budget() {
  const { budget, people, meals, market } = useStore((s) => s.inputs)
  const setMarket = useStore((s) => s.setMarket)
  const markets = useData((s) => s.data?.markets) ?? DEFAULT_MARKETS
  const setBudget = useStore((s) => s.setBudget)
  const setPeople = useStore((s) => s.setPeople)
  const toggleMeal = useStore((s) => s.toggleMeal)
  const count = Object.values(meals).filter(Boolean).length
  // Starting a new plan: pre-tick what was left over last week (it changes the cheapest week).
  const applyCarryOver = useStore((s) => s.applyCarryOver)
  useEffect(() => {
    applyCarryOver()
  }, [applyCarryOver])
  // The cheapest week for these answers, worked out in the background.
  const minBudget = useMinBudget()
  const startsAt = minBudget === null ? null : Math.min(BUDGET.max, roundUpTen(minBudget))
  const short = minBudget !== null && budget < minBudget

  return (
    <Screen className="px-6 pb-8 pt-5">
      <StepHeader back="welcome" step={1} />
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">How much can you spend on food this week?</h1>

      <Bowl budget={budget} label="Market bowl that fills as your budget grows" className="budget-bowl mt-2 block flex-none self-center" />

      <div className="mt-1.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setBudget(budget - BUDGET.step)}
          disabled={budget <= BUDGET.min}
          aria-label="Lower budget by 10 cedis"
          className="h-14 w-14 flex-none rounded-full bg-fill text-[30px] font-bold disabled:opacity-40"
        >
          −
        </button>
        <div className="text-center">
          <div className="text-[54px] font-extrabold leading-none tracking-number tabular-nums" aria-live="polite">
            GH¢{budget}
          </div>
          {short ? (
            <div className="mt-1.5 text-[15px] text-green-soft" aria-live="polite">
              This week starts at about GH¢{startsAt}
              <button
                type="button"
                onClick={() => setBudget(startsAt)}
                className="-my-3 ml-1.5 inline-flex min-h-11 items-center font-bold text-green underline underline-offset-4"
              >
                Use GH¢{startsAt}
              </button>
            </div>
          ) : (
            <div className="mt-1.5 text-[15px] text-green-soft">{bowlNote(budget)}</div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setBudget(budget + BUDGET.step)}
          disabled={budget >= BUDGET.max}
          aria-label="Raise budget by 10 cedis"
          className="h-14 w-14 flex-none rounded-full bg-fill text-[30px] font-bold disabled:opacity-40"
        >
          +
        </button>
      </div>

      <div className="mt-[26px]">
        <div id="where-shop" className="text-[17px] font-bold">Where do you shop?</div>
        <div role="group" aria-labelledby="where-shop" className="mt-2.5 flex rounded-3xl bg-fill p-1">
          {markets.map((m) => {
            const on = (market ?? markets[0].id) === m.id
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={on}
                onClick={() => setMarket(m.id)}
                className={`h-11 flex-1 rounded-[22px] px-2 text-[15px] ${on ? 'bg-green font-bold text-white' : 'bg-transparent font-semibold'}`}
              >
                {marketLabel(m)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-[22px] flex items-center justify-between gap-3">
        <span id="cooking-for" className="text-[17px] font-bold">Cooking for</span>
        <div role="group" aria-labelledby="cooking-for" className="flex rounded-3xl bg-fill p-1">
          {PEOPLE.map(([label, n, spoken]) => {
            const on = people === n
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                aria-label={spoken}
                onClick={() => setPeople(n)}
                className={`h-11 min-w-[46px] rounded-[22px] px-1 text-[15px] ${on ? 'bg-green font-bold text-white' : 'bg-transparent font-semibold'}`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-[22px]">
        <div id="meals-to-plan" className="text-[17px] font-bold">Meals to plan</div>
        <div role="group" aria-labelledby="meals-to-plan" className="mt-2.5 grid grid-cols-3 gap-2">
          {MEALS.map(([key, label]) => {
            const on = meals[key]
            const last = on && count === 1
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                aria-disabled={last || undefined}
                title={last ? 'Keep at least one meal' : undefined}
                onClick={() => toggleMeal(key)}
                className={`h-12 rounded-2xl border-2 text-[16px] font-bold ${on ? 'border-green bg-yellow' : 'border-dashed border-line-dash bg-white text-green-soft'}`}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div className="mt-2 text-[14px] text-green-soft">
          {count === 3 ? 'Lunch is usually last night’s leftovers, so it costs less.' : 'Your budget only covers the meals you picked.'}
        </div>
      </div>

      <PrimaryButton className="mt-auto" onClick={() => go('cooking')}>Next</PrimaryButton>
    </Screen>
  )
}
