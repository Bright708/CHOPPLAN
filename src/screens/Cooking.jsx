import { PrimaryButton, StepHeader, Screen } from '../components/ui.jsx'
import { useStore } from '../store/useStore.js'
import { go } from '../router.js'
import { useData } from '../data/useData.js'
import { marketOf, marketPhrase, tripCountWords } from '../data/markets.js'
import { useMinBudget } from '../plan/useMinBudget.js'

const TOOLS = [
  { id: 'gas', label: 'Gas burner', note: 'One or two rings', icon: 'M12 3c2 3 4 4.5 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-4 0-7zM4 21h16' },
  { id: 'riceCooker', label: 'Rice cooker', note: 'Good for one-pot meals', icon: 'M5 10h14v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-7zM7 10a5 5 0 0 1 10 0M12 5V3' },
  { id: 'electric', label: 'Electric stove', note: 'Hot plate or coil', icon: 'M4 6h16v13H4zM8 12.5a1.5 1.5 0 1 0 .01 0M16 12.5a1.5 1.5 0 1 0 .01 0M4 9h16' },
  { id: 'fridge', label: 'Fridge', note: 'Yours or a shared one', icon: 'M7 3h10v18H7zM7 10h10M10 6v2M10 13v3' },
]

export default function Cooking() {
  const cooking = useStore((s) => s.inputs.cooking)
  const toggleCooking = useStore((s) => s.toggleCooking)
  const canCook = cooking.gas || cooking.riceCooker || cooking.electric
  const data = useData((s) => s.data)
  const market = marketOf(data, useStore((s) => s.inputs.market))
  // Keep the cheapest week for these answers worked out, so planning below it is instant.
  useMinBudget()

  return (
    <Screen className="px-6 pb-8 pt-5">
      <StepHeader back="budget" step={2} />
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">What do you cook with?</h1>
      <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">
        Switch on everything you have in your room. We only plan meals you can actually make.
      </p>

      <div className="mt-[26px] flex flex-col">
        {TOOLS.map((t) => {
          const on = !!cooking[t.id]
          return (
            <button
              key={t.id}
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={t.label}
              aria-describedby={`tool-note-${t.id}`}
              onClick={() => toggleCooking(t.id)}
              className="flex items-center gap-4 border-b-[1.5px] border-line bg-transparent py-4 text-left"
            >
              <span className={`flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full ${on ? 'bg-yellow' : 'bg-fill'}`}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={t.icon} />
                </svg>
              </span>
              <span className="flex flex-1 flex-col gap-0.5">
                <span className="text-[19px] font-bold">{t.label}</span>
                <span id={`tool-note-${t.id}`} className="text-[15px] text-green-soft">{t.note}</span>
              </span>
              <span className={`relative h-8 w-[54px] flex-none rounded-2xl ${on ? 'bg-green' : 'bg-line-strong'}`}>
                <span className="knob absolute left-1 top-1 h-6 w-6 rounded-xl bg-white" style={{ transform: `translateX(${on ? 22 : 0}px)` }} />
              </span>
            </button>
          )
        })}
      </div>

      <div className="mt-[22px] flex items-start gap-3">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0F4D3A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-px flex-none">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5v.5" />
        </svg>
        <p className="text-[15px] leading-[1.45] text-green-soft" aria-live="polite">
          {!canCook
            ? 'Nothing to cook on? We can still plan no-cook meals like kenkey and fish, but there are only a few.'
            : cooking.fridge
              ? 'With a fridge, you can buy everything in one market trip.'
              : `No fridge? We split your market list into ${tripCountWords(market)} to ${marketPhrase(market)}, so tomatoes and greens are still fresh when you cook them.`}
        </p>
      </div>

      <PrimaryButton className="mt-auto" onClick={() => go('avoid')}>Next</PrimaryButton>
    </Screen>
  )
}
