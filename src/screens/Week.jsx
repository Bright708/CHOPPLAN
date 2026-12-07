import { useCallback, useState } from 'react'
import { BackButton, PrimaryButton } from '../components/ui.jsx'
import MealSheet from '../components/MealSheet.jsx'
import WeekTips from '../components/WeekTips.jsx'
import { useStore, BUDGET } from '../store/useStore.js'
import { planInBackground } from '../plan/planInBackground.js'
import { roundUpTen } from '../plan/useMinBudget.js'
import { useData } from '../data/useData.js'
import { swapMeal, canSwap, DAY_NAMES } from '../plan/generatePlan.js'
import { cedisUp, mealsText, peopleText } from '../format.js'
import { go, openFeedback } from '../router.js'
import { track } from '../lib/track.js'

const SLOTS = [
  { key: 'breakfast', label: 'Morning', dot: '#FFD23F', meal: 'breakfast' },
  { key: 'lunch', label: 'Afternoon', dot: '#EF4130', meal: 'lunch' },
  { key: 'dinner', label: 'Evening', dot: '#0F4D3A', meal: 'dinner' },
]

const TAG_STYLES = {
  bought: 'inline-flex h-[30px] items-center rounded-[15px] bg-red-pale px-3 text-[14px] font-bold text-red-buy',
  special: 'inline-flex h-[30px] items-center rounded-[15px] bg-yellow-pale px-3 text-[14px] font-bold text-yellow-ink',
  plain: 'text-[15px] text-green-soft',
}

function tagFor(meal) {
  if (meal.kind === 'bought') return { text: `Buy it, about GH¢${cedisUp(meal.cost)}`, style: 'bought' }
  if (meal.kind === 'leftover') return { text: 'Leftover', style: 'special' }
  if (meal.cookExtra) return { text: 'Cook extra for tomorrow', style: 'special' }
  if (meal.noCooking) return { text: 'No cooking', style: 'plain' }
  return { text: `${meal.minutes} min`, style: 'plain' }
}

export default function Week() {
  const plan = useStore((s) => s.plan)
  const day = useStore((s) => s.day)
  const setDay = useStore((s) => s.setDay)
  const updatePlan = useStore((s) => s.updatePlan)
  const seenWeekTips = useStore((s) => s.seenWeekTips)
  const dismissWeekTips = useStore((s) => s.dismissWeekTips)
  const setBudget = useStore((s) => s.setBudget)
  const setPlan = useStore((s) => s.setPlan)
  const { status, data } = useData()
  const [open, setOpen] = useState(null) // { slot }
  const [swapError, setSwapError] = useState(null)
  const close = useCallback(() => setOpen(null), [])

  const inputs = plan.inputs
  const slots = SLOTS.filter((s) => inputs.meals[s.key])
  const swapsLeft = plan.maxSwaps - plan.swapsUsed
  // Everything is cash handed over this week. The header is the market (the Market list's
  // total) plus sellers, as shown under the bar, so the three numbers always add up.
  const atMarket = cedisUp(plan.marketTotal)
  const fromSellers = cedisUp(plan.boughtTotal)
  const total = atMarket + fromSellers
  const over = plan.overBudgetBy > 0
  // The budget that fits this week: the cheapest week for these answers, rounded up to 10.
  const fitsAt = Math.min(BUDGET.max, roundUpTen(plan.total))
  const [replanning, setReplanning] = useState(false)
  // Two-part bar: market (yellow) and sellers (pale red), as shares of the budget, or of the
  // total when the week costs more than the budget.
  const scale = Math.max(plan.budget, plan.total) || 1
  const marketPct = (plan.marketTotal / scale) * 100
  const sellersPct = (plan.boughtTotal / scale) * 100

  // "Use GH¢X": set the budget and plan again with the same seed and answers.
  async function useBudget() {
    if (replanning || status !== 'ready') return
    setReplanning(true)
    setSwapError(null)
    try {
      setBudget(fitsAt)
      const next = { ...inputs, budget: fitsAt }
      setPlan(await planInBackground(next, data, plan.seed), plan.seed)
    } catch (e) {
      setSwapError(e.message)
    } finally {
      setReplanning(false)
    }
  }

  function swap(slot) {
    setSwapError(null)
    try {
      updatePlan(swapMeal(plan, day, slot, inputs, data))
      track('swap_used', { slot })
    } catch (e) {
      setSwapError(e.message)
    }
  }

  // Day tabs: arrow keys move between days, as a tab list should.
  function onTabKey(e) {
    const next = e.key === 'ArrowRight' ? day + 1 : e.key === 'ArrowLeft' ? day - 1 : null
    if (next === null) return
    e.preventDefault()
    const d = (next + 7) % 7
    setDay(d)
    document.getElementById(`day-tab-${d}`)?.focus()
  }

  const today = plan.days[day]
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-7">
      <div className="flex-none rounded-b-[36px] bg-green px-6 pb-6 pt-5 text-white">
        <div className="flex items-center justify-between gap-3">
          <BackButton to="avoid" light />
          <span className="text-right text-[15px] font-semibold text-yellow">
            {mealsText(inputs.meals)}, {peopleText(inputs.people)}
          </span>
        </div>
        <div className="mt-4 flex items-end justify-between gap-3">
          <h1 className="text-[34px] font-extrabold leading-none tracking-tightest">Your week</h1>
          <button
            type="button"
            onClick={() => go('budget')}
            className="-mb-1.5 flex h-11 items-center rounded-full bg-white/15 px-4 text-[15px] font-bold text-white"
          >
            Edit plan
          </button>
        </div>
        <p className="mt-2.5 text-[17px] tabular-nums">
          GH¢{total} of your GH¢{plan.budget}
          {plan.usedFallbackPrices && <span className="opacity-75"> (some prices are estimates)</span>}
        </p>
        <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-[5px] bg-white/20" aria-hidden="true">
          <div className="h-2.5 bg-yellow" style={{ width: `${marketPct}%` }} />
          <div className="h-2.5 bg-red-soft" style={{ width: `${sellersPct}%` }} />
        </div>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-[15px] tabular-nums">
          <span>
            <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-yellow" aria-hidden="true" />
            GH¢{atMarket} at the market
          </span>
          {plan.boughtTotal > 0 && (
            <span>
              <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-red-soft" aria-hidden="true" />
              GH¢{fromSellers} from sellers
            </span>
          )}
        </p>
        {over && (
          <div role="status" className="mt-4 rounded-2xl bg-red-pale p-4 text-[15px] leading-[1.4] text-red-ink">
            <p className="font-bold">This week needs GH¢{cedisUp(plan.overBudgetBy)} more than your budget.</p>
            <p className="mt-1">
              {plan.searchedToBottom
                ? 'This is the cheapest week we could make. Turn a meal off or raise your budget to fit.'
                : 'We couldn’t fit this week into your budget. Turn a meal off or raise your budget to fit.'}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-5">
              {fitsAt > plan.budget && (
                <button
                  type="button"
                  onClick={useBudget}
                  disabled={replanning || status !== 'ready'}
                  aria-busy={replanning}
                  className="min-h-11 font-bold underline underline-offset-4"
                >
                  {replanning ? 'Planning…' : `Use GH¢${fitsAt}`}
                </button>
              )}
              <button type="button" onClick={() => go('budget')} className="min-h-11 font-bold underline underline-offset-4">
                Change my plan
              </button>
            </div>
          </div>
        )}
      </div>

      {!seenWeekTips && (
        <WeekTips
          hasLeftovers={plan.days.some((d) => d.meals.dinner?.cookExtra)}
          swaps={plan.maxSwaps}
          onDismiss={dismissWeekTips}
        />
      )}

      <div role="tablist" aria-label="Day of the week" className="grid flex-none grid-cols-7 gap-1 px-3 pb-1 pt-4 min-[390px]:gap-1.5 min-[390px]:px-4">
        {DAY_NAMES.map((name, i) => {
          const on = i === day
          return (
            <button
              key={name}
              id={`day-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="day-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => setDay(i)}
              onKeyDown={onTabKey}
              className={`h-[52px] rounded-[26px] border-2 p-0 text-[15px] ${on ? 'border-green bg-yellow font-extrabold' : 'border-transparent bg-fill font-semibold text-green-soft'}`}
            >
              {name}
            </button>
          )
        })}
      </div>

      <div id="day-panel" role="tabpanel" aria-labelledby={`day-tab-${day}`} className="flex flex-none flex-col px-6 pt-3">
        {slots.map((s, k) => {
          const meal = today.meals[s.key]
          const last = k === slots.length - 1
          return (
            <div key={s.key} className="flex gap-4">
              <div className="flex w-[18px] flex-col items-center pt-1.5" aria-hidden="true">
                <span className="h-[18px] w-[18px] flex-none rounded-full border-[3px] border-green" style={{ background: s.dot }} />
                {!last && <span className="mt-1 w-[3px] flex-1 bg-line" />}
              </div>
              <div className="min-w-0 flex-1 pb-5">
                <div className="text-[15px] font-semibold text-green-soft">{s.label}</div>
                {meal ? (
                  <MealRow
                    meal={meal}
                    slotLabel={s.label}
                    onOpen={() => setOpen({ slot: s.key })}
                    onSwap={() => swap(s.key)}
                    swapDisabled={!canSwap(plan) || status !== 'ready'}
                  />
                ) : (
                  <p className="mt-0.5 text-[17px] leading-[1.35]">
                    Nothing fits here with what you cook with and what you avoid.
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <p className="mx-6 flex-none text-[15px] text-green-soft" aria-live="polite">
        {swapsLeft === 0 ? 'No free swaps left this week.' : `${swapsLeft} free swap${swapsLeft === 1 ? '' : 's'} left this week.`}
      </p>
      {swapError && (
        <p role="alert" className="mx-6 mt-1 text-[15px] font-semibold text-red-ink">{swapError}</p>
      )}
      {plan.repeatsRelaxed && (
        <p className="mx-6 mt-2 flex-none text-[15px] leading-[1.4] text-green-soft">
          Only a few recipes fit what you cook with, so some meals come round more often.
        </p>
      )}

      <div className="mt-auto flex-none px-6 pt-4">
        <PrimaryButton onClick={() => go('market')}>See my market list</PrimaryButton>
        <button type="button" onClick={openFeedback} className="mx-auto mt-1 block min-h-11 px-3 text-[14px] font-semibold text-green underline underline-offset-2">Questions or ideas? Message us</button>
      </div>

      {open && today.meals[open.slot] && (
        <MealSheet
          meal={today.meals[open.slot]}
          buyToday={(plan.dayBuys ?? []).filter((b) => b.day === day && b.slot === open.slot)}
          onClose={close}
        />
      )}
    </div>
  )
}

function MealRow({ meal, slotLabel, onOpen, onSwap, swapDisabled }) {
  const tag = tagFor(meal)
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        className="-mb-2.5 -mt-2 block min-h-11 w-full py-2.5 text-left text-[21px] font-extrabold leading-[1.15] tracking-[-0.01em]"
      >
        {meal.name}
      </button>
      <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
        <span className={TAG_STYLES[tag.style]}>{tag.text}</span>
        {/* 44px tall tap target around the 36px pill from the design */}
        <button
          type="button"
          onClick={onSwap}
          disabled={swapDisabled}
          aria-label={`Swap ${slotLabel.toLowerCase()} meal`}
          className="group -my-1 flex h-11 items-center disabled:cursor-not-allowed"
        >
          <span className="inline-flex h-9 items-center gap-1.5 rounded-[18px] border-2 border-line-strong bg-white px-3 text-[15px] font-bold group-disabled:opacity-45">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h13l-3-3M20 16H7l3 3" />
            </svg>
            Swap
          </span>
        </button>
      </div>
    </>
  )
}
