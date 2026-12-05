import { useEffect, useMemo, useState } from 'react'
import { PrimaryButton, StepHeader, Screen, Spinner } from '../components/ui.jsx'
import { useStore } from '../store/useStore.js'
import { useData } from '../data/useData.js'
import { planInBackground } from '../plan/planInBackground.js'
import { otherTerms, haveChipList, HAVE_CHIPS } from '../plan/filters.js'
import { makePriceBook, canCarry } from '../plan/pricing.js'
import { useMinBudget } from '../plan/useMinBudget.js'
import { go } from '../router.js'

const FOODS = [
  ['Pork', '#F2A7A0'], ['Beef and goat', '#9C3B2E'], ['Chicken', '#F4D7A1'], ['Fish', '#7FA7C2'], ['Eggs', '#FFFFFF'],
  ['Beans', '#C9A27A'], ['Okro', '#3E9B5F'], ['Kontomire', '#1F7A4A'], ['Spicy pepper', '#EF4130'],
]

export default function Avoid() {
  const inputs = useStore((s) => s.inputs)
  const toggleAvoid = useStore((s) => s.toggleAvoid)
  const setOther = useStore((s) => s.setOther)
  const toggleHave = useStore((s) => s.toggleHave)
  const planSeed = useStore((s) => s.planSeed)
  const setPlan = useStore((s) => s.setPlan)
  const { status, data, error: dataError, retry } = useData()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // Foods typed into "Something else?" count too, and any word no recipe uses is pointed out,
  // so typing never looks like it did nothing.
  const typed = otherTerms(inputs.other)
  const unknown =
    status === 'ready'
      ? typed.filter(
          (t) =>
            !data.ingredients.some((i) => i.ingredient.toLowerCase().includes(t)) &&
            !data.recipes.some((r) => r.name.toLowerCase().includes(t)),
        )
      : []
  const n = inputs.avoid.length + typed.length - unknown.length

  // Already in your room: the common 8, then (behind More) everything else that can carry over.
  const have = inputs.have || []
  const chips = useMemo(() => {
    if (status !== 'ready') return { common: HAVE_CHIPS.map((h) => h.chip), more: [] }
    const priceOf = makePriceBook(data.prices)
    return haveChipList(data.ingredients.map((i) => i.ingredient), (name) => canCarry(priceOf(name)))
  }, [status, data])
  const [showMore, setShowMore] = useState(false)
  const moreOpen = showMore || chips.more.some((c) => have.includes(c))
  const carryOver = useStore((s) => s.carryOver)
  const fromLastWeek = (carryOver?.ticked || []).some((c) => have.includes(c))
  const applyCarryOver = useStore((s) => s.applyCarryOver)
  useEffect(() => {
    applyCarryOver()
  }, [applyCarryOver])
  // Keep the cheapest week for these answers worked out, so planning below it is instant.
  useMinBudget()

  async function plan() {
    if (status !== 'ready' || busy) return
    setBusy(true)
    setError(null)
    try {
      // the same seed the Budget screen used for “This week starts at about…”
      const seed = planSeed
      const result = await planInBackground(inputs, data, seed)
      setPlan(result, seed)
      go('week')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const waiting = status === 'loading' || status === 'idle'
  return (
    <Screen className="px-6 pb-8 pt-5">
      <StepHeader back="cooking" step={3} />
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">Anything you don't eat?</h1>
      <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">Tap a food to take it off your plate. Skip this if you eat everything.</p>

      <div className="mt-[26px] flex flex-wrap gap-2.5">
        {FOODS.map(([food, color]) => {
          const off = inputs.avoid.includes(food)
          return (
            <button
              key={food}
              type="button"
              aria-pressed={off}
              onClick={() => toggleAvoid(food)}
              className={`chip flex h-12 items-center gap-2 rounded-3xl border-2 pl-3 pr-[18px] text-[17px] font-semibold ${off ? 'border-red bg-red-pale text-red-ink' : 'border-line-strong bg-white'}`}
            >
              <span
                aria-hidden="true"
                className="h-[22px] w-[22px] flex-none rounded-full border-2"
                style={{ background: color, borderColor: off ? '#A4231A' : '#0F4D3A', opacity: off ? 0.45 : 1 }}
              />
              <span style={off ? { textDecoration: 'line-through', textDecorationThickness: '2px' } : undefined}>{food}</span>
            </button>
          )
        })}
      </div>

      <label className="mt-[26px] flex flex-col gap-2 text-[17px] font-bold">
        Something else?
        <input
          type="text"
          value={inputs.other}
          onChange={(e) => setOther(e.target.value)}
          placeholder="Type a food, like garden eggs"
          autoComplete="off"
          enterKeyHint="done"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          className="h-[54px] rounded-2xl border-2 border-line-strong bg-white px-4 text-[17px] font-normal placeholder:text-green-soft/70"
        />
      </label>

      <p className="mt-[18px] text-[16px] font-semibold" aria-live="polite">
        {n === 0
          ? 'You eat everything. Easy to plan for.'
          : n === 1
            ? 'We’ll leave 1 food out of your week.'
            : `We’ll leave ${n} foods out of your week.`}
      </p>
      {unknown.length > 0 && (
        <p className="mt-1.5 text-[15px] leading-[1.4] text-green-soft" aria-live="polite">
          None of our recipes use {unknown.map((t) => `“${t}”`).join(' or ')}, so that changes nothing. Check the spelling, or try another word.
        </p>
      )}

      <h2 id="have-title" className="mt-[26px] text-[17px] font-bold">Already in your room?</h2>
      <div role="group" aria-labelledby="have-title" className="mt-2.5 flex flex-wrap gap-2.5">
        {(moreOpen ? [...chips.common, ...chips.more] : chips.common).map((chip) => {
          const on = have.includes(chip)
          return (
            <button
              key={chip}
              type="button"
              aria-pressed={on}
              onClick={() => toggleHave(chip)}
              className={`chip flex h-12 items-center gap-2 rounded-3xl border-2 pl-3 pr-[18px] text-[17px] font-semibold ${on ? 'border-[#3E9B5F] bg-[#E3F1E8]' : 'border-line-strong bg-white'}`}
            >
              <span
                aria-hidden="true"
                className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-2"
                style={{ background: on ? '#3E9B5F' : '#FFFFFF', borderColor: on ? '#3E9B5F' : '#0F4D3A' }}
              >
                {on && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
              {chip}
            </button>
          )
        })}
        {!moreOpen && chips.more.length > 0 && (
          <button
            type="button"
            aria-expanded={false}
            onClick={() => setShowMore(true)}
            className="chip flex h-12 items-center rounded-3xl border-2 border-line-strong bg-white px-[18px] text-[17px] font-semibold"
          >
            More
          </button>
        )}
      </div>
      {fromLastWeek && (
        <p className="mt-2.5 text-[15px] leading-[1.4] text-green-soft">
          Ticked from last week&rsquo;s list. Untick anything you&rsquo;ve finished.
        </p>
      )}

      {(status === 'error' || error) && (
        <div role="alert" className="mt-4 rounded-2xl bg-red-pale p-4 text-[15px] leading-snug text-red-ink">
          <p className="font-bold">{status === 'error' ? 'We couldn’t load the recipes.' : 'We couldn’t plan your week.'}</p>
          <p className="mt-1">{status === 'error' ? 'Check your internet connection. Your answers are saved.' : error}</p>
          {status === 'error' && (
            <>
              <button type="button" onClick={retry} className="mt-1 min-h-11 font-bold underline underline-offset-4">
                Try again
              </button>
              <p className="text-[13px] opacity-80">{dataError}</p>
            </>
          )}
        </div>
      )}

      <PrimaryButton className="mt-auto" onClick={plan} disabled={busy || status !== 'ready'} aria-busy={busy || waiting}>
        {busy ? (
          <>
            <Spinner light /> Planning your week…
          </>
        ) : waiting ? (
          <>
            <Spinner light /> Getting recipes…
          </>
        ) : (
          'Plan my week'
        )}
      </PrimaryButton>
    </Screen>
  )
}
