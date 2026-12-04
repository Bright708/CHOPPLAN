import { useRef, useState } from 'react'
import { BackButton, Spinner } from '../components/ui.jsx'
import { useStore } from '../store/useStore.js'
import { groupByStall } from '../plan/generatePlan.js'
import { cedisUp, itemPrice } from '../format.js'
import { saveListImage, whatsAppUrl } from '../share.js'
import Logo from '../components/Logo.jsx'

export default function Market() {
  const plan = useStore((s) => s.plan)
  const checked = useStore((s) => s.checked)
  const toggleChecked = useStore((s) => s.toggleChecked)
  const exportRef = useRef(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  const groups = groupByStall(plan.shoppingList)
  const total = plan.shoppingList.length
  const done = plan.shoppingList.filter((i) => checked[i.ingredient]).length
  const pct = total ? Math.round((done / total) * 100) : 0

  async function save() {
    setSaving(true)
    setSaveError(null)
    try {
      await saveListImage(exportRef.current)
    } catch {
      setSaveError('Could not save the image. Try again, or take a screenshot.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center justify-between px-6 pt-5">
        <BackButton to="week" />
        <span className="text-[15px] font-semibold text-green-soft">Madina market</span>
      </div>
      <div className="flex flex-none items-end justify-between gap-3 px-6 pt-3.5">
        <h1 className="text-[30px] font-extrabold leading-[1.05] tracking-heading">Market list</h1>
        <div className="text-right tabular-nums">
          <div className="text-[28px] font-extrabold leading-none">GH¢{cedisUp(plan.total)}</div>
          {plan.usedFallbackPrices && <div className="text-[14px] text-green-soft">example prices</div>}
        </div>
      </div>
      <div className="mx-6 mt-3.5 flex flex-none items-center gap-3">
        <div
          className="h-2.5 flex-1 rounded-[5px] bg-fill"
          role="progressbar"
          aria-label="Bought so far"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <div className="h-2.5 rounded-[5px] bg-leaf" style={{ width: `${pct}%` }} />
        </div>
        <span className="whitespace-nowrap text-[15px] font-bold tabular-nums" aria-live="polite">
          {done === total ? 'All in the bag' : `${done} of ${total} in the bag`}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-3 pt-2">
        {groups.map((g) => (
          <section key={g.name} className="mt-4" aria-labelledby={`stall-${g.name}`}>
            <div className="flex items-center gap-2.5">
              <span className="h-3.5 w-3.5 flex-none rounded-full" style={{ background: g.color }} aria-hidden="true" />
              <h2 id={`stall-${g.name}`} className="text-[19px] font-extrabold tracking-normal">{g.name}</h2>
              <span className="ml-auto text-[15px] tabular-nums text-green-soft">GH¢{cedisUp(g.total)}</span>
            </div>
            {g.items.map((it) => {
              const on = !!checked[it.ingredient]
              return (
                <button
                  key={it.ingredient}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggleChecked(it.ingredient)}
                  className="flex min-h-[50px] w-full items-center gap-3.5 border-b border-line bg-transparent p-0 text-left"
                >
                  <span
                    className="box flex h-7 w-7 flex-none items-center justify-center rounded-full border-[2.5px]"
                    style={{ borderColor: on ? '#0F4D3A' : '#C9D6D0', background: on ? '#FFD23F' : '#FFFFFF' }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0F4D3A" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: on ? 1 : 0 }}>
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span className={`flex-1 text-[17px] ${on ? 'text-done line-through' : 'font-medium'}`}>
                    {it.ingredient}, {it.label}
                  </span>
                  <span className="text-[17px] font-bold tabular-nums">{itemPrice(it.cost)}</span>
                </button>
              )
            })}
          </section>
        ))}
        {plan.usedFallbackPrices && (
          <p className="mt-5 text-[14px] leading-[1.4] text-green-soft">
            Some prices are examples until we check them at Madina. Carry a little extra.
          </p>
        )}
      </div>

      {saveError && <p role="alert" className="flex-none px-6 pb-1 text-[15px] font-semibold text-red-ink">{saveError}</p>}
      <div className="flex flex-none gap-2.5 border-t border-line px-6 pb-7 pt-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="flex h-btn flex-1 items-center justify-center gap-2 rounded-full border-2 border-line-strong bg-white text-[17px] font-bold"
        >
          {saving ? <><Spinner /> Saving…</> : 'Save image'}
        </button>
        <a
          href={whatsAppUrl(plan)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-btn flex-[1.4] items-center justify-center rounded-full bg-green text-[17px] font-bold text-white no-underline"
        >
          Send on WhatsApp
        </a>
      </div>

      <ExportCard ref={exportRef} plan={plan} groups={groups} />
    </div>
  )
}

// Off-screen copy of the full list, drawn into the PNG (the on-screen list scrolls and has ticks).
function ExportCard({ ref, plan, groups }) {
  return (
    <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, pointerEvents: 'none' }}>
      <div ref={ref} style={{ width: 390, background: '#FFFFFF', color: '#0F4D3A', fontFamily: "'Bricolage Grotesque', sans-serif", padding: '24px 24px 28px' }}>
        <div style={{ background: '#FFD23F', borderRadius: 20, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Logo style={{ fontSize: 22 }} />
          <span style={{ fontSize: 14, fontWeight: 600 }}>Madina market</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 18 }}>
          <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.05, whiteSpace: 'nowrap' }}>Market list</div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap' }}>GH¢{cedisUp(plan.total)}</div>
            {plan.usedFallbackPrices && <div style={{ fontSize: 13, color: '#3F6457' }}>example prices</div>}
          </div>
        </div>
        {groups.map((g) => (
          <div key={g.name} style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 12, height: 12, borderRadius: 6, background: g.color }} />
              <span style={{ fontSize: 18, fontWeight: 800, whiteSpace: 'nowrap' }}>{g.name}</span>
              <span style={{ marginLeft: 'auto', fontSize: 14, color: '#3F6457' }}>GH¢{cedisUp(g.total)}</span>
            </div>
            {g.items.map((it) => (
              <div key={it.ingredient} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 38, borderBottom: '1px solid #E3EAE6', fontSize: 16 }}>
                <span style={{ width: 18, height: 18, borderRadius: 9, border: '2px solid #C9D6D0', flex: 'none' }} />
                <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3, padding: '6px 0' }}>{it.ingredient}, {it.label}</span>
                <span style={{ fontWeight: 700 }}>{itemPrice(it.cost)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
