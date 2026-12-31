import { useEffect, useRef, useState } from 'react'
import { BackButton, Spinner } from '../components/ui.jsx'
import { useStore } from '../store/useStore.js'
import { groupByStall, tripItems, itemKey, DAY_FULL } from '../plan/generatePlan.js'
import { cedisUp, itemPrice } from '../format.js'
import { listImageFile, saveListImage, whatsAppUrl } from '../share.js'
import Logo from '../components/Logo.jsx'
import { track } from '../lib/track.js'
import { marketName } from '../format.js'
import { openPrices } from '../router.js'
import DeliverySection from '../features/delivery/DeliverySection.jsx'

export default function Market() {
  const plan = useStore((s) => s.plan)
  const checked = useStore((s) => s.checked)
  const toggleChecked = useStore((s) => s.toggleChecked)
  const exportRef = useRef(null)
  const [tripIndex, setTripIndex] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  const trips = plan.trips
  const trip = trips[Math.min(tripIndex, trips.length - 1)]
  const tabs = trips.length > 1
  const items = tripItems(plan, trip.key)
  const groups = groupByStall(items)
  const total = items.length
  const done = items.filter((i) => checked[itemKey(i)]).length
  const pct = total ? Math.round((done / total) * 100) : 0
  const dayBuys = plan.dayBuys ?? []

  // Draw the picture as soon as the list is on screen, so tapping "Save image" can hand it to the
  // phone straight away (phones only open the share sheet straight after a tap).
  const imageRef = useRef(null) // Promise<File>
  useEffect(() => {
    track('market_list_opened', { trips: plan.trips.length })
  }, []) // once per visit to the screen
  useEffect(() => {
    imageRef.current = null
    const timer = setTimeout(() => {
      if (!exportRef.current) return
      const drawing = listImageFile(exportRef.current)
      drawing.catch(() => {
        if (imageRef.current === drawing) imageRef.current = null // try again on tap
      })
      imageRef.current = drawing
    }, 600)
    return () => clearTimeout(timer)
  }, [plan])
  const [preview, setPreview] = useState(null) // object URL of the picture to press and hold
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  async function save() {
    track('list_saved_image')
    setSaving(true)
    setSaveError(null)
    try {
      const file = await (imageRef.current ?? (imageRef.current = listImageFile(exportRef.current)))
      const result = await saveListImage(file)
      if (result === 'show') setPreview(URL.createObjectURL(file))
    } catch {
      imageRef.current = null
      setSaveError('Could not save the image. Try again, or take a screenshot.')
    } finally {
      setSaving(false)
    }
  }

  // Trip tabs: arrow keys move between trips, as a tab list should.
  function onTabKey(e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const next = (tripIndex + (e.key === 'ArrowRight' ? 1 : -1) + trips.length) % trips.length
    setTripIndex(next)
    document.getElementById(`trip-tab-${next}`)?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center justify-between px-6 pt-5">
        <BackButton to="week" />
        <span className="text-[15px] font-semibold text-green-soft">{marketName(plan)}</span>
      </div>
      <div className="flex flex-none items-end justify-between gap-3 px-6 pt-3.5">
        <h1 className="text-[30px] font-extrabold leading-[1.05] tracking-heading">Market list</h1>
        <div className="text-right tabular-nums">
          <div className="text-[28px] font-extrabold leading-none">GH¢{cedisUp(plan.marketTotal)}</div>
          {plan.usedFallbackPrices && <div className="text-[14px] text-green-soft">(some prices are estimates)</div>}
        </div>
      </div>

      {tabs && (
        <div role="tablist" aria-label="Shopping trip" className={`mx-6 mt-4 grid flex-none gap-1.5 rounded-[30px] bg-fill p-1 ${trips.length > 2 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {trips.map((t, i) => {
            const on = t.key === trip.key
            return (
              <button
                key={t.key}
                id={`trip-tab-${i}`}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls="trip-panel"
                tabIndex={on ? 0 : -1}
                onClick={() => setTripIndex(i)}
                onKeyDown={onTabKey}
                className={`flex h-[52px] flex-col items-center justify-center rounded-[26px] ${on ? 'bg-green text-white' : 'text-green-soft'}`}
              >
                <span className="text-[16px] font-extrabold leading-tight">{t.day}</span>
                <span className="text-[14px] leading-tight tabular-nums">GH¢{cedisUp(t.total)}</span>
              </button>
            )
          })}
        </div>
      )}
      {tabs && <p className="mx-6 mt-2.5 flex-none text-[15px] leading-[1.35] text-green-soft">{trip.note}</p>}

      <div className="mx-6 mt-3 flex flex-none items-center gap-3">
        <div
          className="h-2.5 flex-1 rounded-[5px] bg-fill"
          role="progressbar"
          aria-label={tabs ? `Bought so far on ${trip.day}` : 'Bought so far'}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <div className="h-2.5 rounded-[5px] bg-leaf" style={{ width: `${pct}%` }} />
        </div>
        <span className="whitespace-nowrap text-[15px] font-bold tabular-nums" aria-live="polite">
          {total > 0 && done === total ? 'All in the bag' : `${done} of ${total} in the bag`}
        </span>
      </div>

      <div
        id="trip-panel"
        role={tabs ? 'tabpanel' : undefined}
        aria-labelledby={tabs ? `trip-tab-${tripIndex}` : undefined}
        className="min-h-0 flex-1 overflow-y-auto px-6 pb-3 pt-2"
      >
        {groups.length === 0 && (
          <p className="mt-4 text-[16px] leading-[1.4] text-green-soft">Nothing to buy on this trip.</p>
        )}
        {groups.map((g) => (
          <section key={g.name} className="mt-4" aria-labelledby={`stall-${g.name}`}>
            <div className="flex items-center gap-2.5">
              <span className="h-3.5 w-3.5 flex-none rounded-full" style={{ background: g.color }} aria-hidden="true" />
              <h2 id={`stall-${g.name}`} className="text-[19px] font-extrabold tracking-normal">{g.name}</h2>
              <span className="ml-auto text-[15px] tabular-nums text-green-soft">GH¢{cedisUp(g.total)}</span>
            </div>
            {g.items.map((it) => {
              const key = itemKey(it)
              const on = !!checked[key]
              return (
                <button
                  key={key}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggleChecked(key)}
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
                  <span className="flex-1 py-1">
                    <span className={`block text-[17px] leading-[1.3] ${on ? 'text-done line-through' : 'font-medium'}`}>{it.words}</span>
                    {it.spare > 0 && (
                      <span className="block text-[14px] leading-[1.3] text-green-soft">About {it.spare} left over</span>
                    )}
                    {it.lastsWeeks && (
                      <span className="block text-[14px] leading-[1.3] text-green-soft">Lasts about {it.lastsWeeks} weeks</span>
                    )}
                  </span>
                  <span className="text-[17px] font-bold tabular-nums">{itemPrice(it.cost)}</span>
                </button>
              )
            })}
          </section>
        ))}
        {plan.haveUsed?.length > 0 && (
          <p className="mt-3 text-[15px] leading-[1.4] text-green-soft">
            Not on your list because you have it: {plan.haveUsed.join(', ')}.
          </p>
        )}

        {dayBuys.length > 0 && (
          <section className="mt-6 rounded-2xl bg-red-pale p-4 text-red-buy" aria-labelledby="day-buys">
            <div className="flex items-baseline gap-2">
              <h2 id="day-buys" className="text-[17px] font-extrabold">Buy on the day you cook</h2>
              <span className="ml-auto text-[15px] tabular-nums">GH¢{cedisUp(dayBuys.reduce((s, b) => s + b.cost, 0))}</span>
            </div>
            <p className="mt-1 text-[14px] leading-[1.4]">These don&rsquo;t keep without a fridge. They&rsquo;re in your total, not on a trip.</p>
            <ul className="mt-2">
              {dayBuys.map((b) => (
                <li key={`${b.day}:${b.ingredient}`} className="flex gap-3 py-1 text-[16px] leading-[1.3]">
                  <span className="w-[86px] flex-none font-semibold">{DAY_FULL[b.day]}</span>
                  <span className="flex-1">{b.words}</span>
                  <span className="font-bold tabular-nums">{itemPrice(b.cost)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {plan.usedFallbackPrices ? (
          <p className="mt-5 text-[14px] leading-[1.4] text-green-soft">
            Some prices are estimates.{' '}
            <a href="#/prices" onClick={(e) => { e.preventDefault(); openPrices() }} className="font-semibold text-green underline underline-offset-2">
              Help fix them
            </a>
          </p>
        ) : plan.allStudentPrices ? (
          <p className="mt-5 text-[14px] leading-[1.4] text-green-soft">Prices from students who shopped here in the last 30 days.</p>
        ) : null}
        {plan.boughtTotal > 0 && (
          <p className="mt-2 text-[14px] leading-[1.4] text-green-soft">
            Meals you buy from sellers (about GH¢{cedisUp(plan.boughtTotal)} this week) are not on this list.
          </p>
        )}
        {plan.leftovers?.length > 0 && (
          <p className="mt-2 text-[15px] leading-[1.4] text-green-soft">
            Left over for next week: {plan.leftovers.map((l) => l.name).join(', ')}.
          </p>
        )}
        <a
          href="#/prices"
          onClick={(e) => { e.preventDefault(); openPrices() }}
          className="mt-3 inline-flex min-h-11 items-center text-[15px] font-semibold text-green underline underline-offset-2"
        >
          Paid different prices? Tell us
        </a>
        {/* delivery pilot: nothing at all unless signed in */}
        <DeliverySection />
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
          onClick={() => track('list_shared_whatsapp')}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-btn flex-[1.4] items-center justify-center rounded-full bg-green text-[17px] font-bold text-white no-underline"
        >
          Send on WhatsApp
        </a>
      </div>

      <ExportCard ref={exportRef} plan={plan} />

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-picture-title"
          className="fixed inset-0 z-50 flex flex-col bg-black/60 p-4"
          onKeyDown={(e) => e.key === 'Escape' && setPreview(null)}
        >
          <div className="mx-auto flex max-h-full w-full max-w-[420px] flex-col rounded-[24px] bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 id="save-picture-title" className="text-[17px] font-bold">Press and hold the picture to save it</h2>
              <button
                type="button"
                autoFocus
                onClick={() => setPreview(null)}
                className="h-11 flex-none rounded-full bg-green px-5 text-[16px] font-bold text-white"
              >
                Done
              </button>
            </div>
            <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
              <img src={preview} alt="Your market list" className="w-full" />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Off-screen copy of the whole list (every trip, and food bought on the day), drawn into the PNG.
function ExportCard({ ref, plan }) {
  const tabs = plan.trips.length > 1
  return (
    <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, pointerEvents: 'none' }}>
      <div ref={ref} style={{ width: 390, background: '#FFFFFF', color: '#0F4D3A', fontFamily: "'Bricolage Grotesque', sans-serif", padding: '24px 24px 28px' }}>
        <div style={{ background: '#FFD23F', borderRadius: 20, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Logo style={{ fontSize: 22 }} />
          <span style={{ fontSize: 14, fontWeight: 600 }}>{marketName(plan)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 18 }}>
          <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.05, whiteSpace: 'nowrap' }}>Market list</div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1, whiteSpace: 'nowrap' }}>GH¢{cedisUp(plan.marketTotal)}</div>
            {plan.usedFallbackPrices && <div style={{ fontSize: 13, color: '#3F6457' }}>(some prices are estimates)</div>}
          </div>
        </div>
        {plan.trips.map((t) => (
          <div key={t.key}>
            {tabs && (
              <div style={{ marginTop: 20, background: '#0F4D3A', color: '#FFFFFF', borderRadius: 14, padding: '8px 14px', display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 17, fontWeight: 800, whiteSpace: 'nowrap' }}>{t.day}</span>
                <span style={{ fontSize: 15, whiteSpace: 'nowrap' }}>GH¢{cedisUp(t.total)}</span>
              </div>
            )}
            {groupByStall(tripItems(plan, t.key)).map((g) => (
              <div key={g.name} style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 12, height: 12, borderRadius: 6, background: g.color }} />
                  <span style={{ fontSize: 18, fontWeight: 800, whiteSpace: 'nowrap' }}>{g.name}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 14, color: '#3F6457' }}>GH¢{cedisUp(g.total)}</span>
                </div>
                {g.items.map((it) => (
                  <div key={it.ingredient} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 38, borderBottom: '1px solid #E3EAE6', fontSize: 16 }}>
                    <span style={{ width: 18, height: 18, borderRadius: 9, border: '2px solid #C9D6D0', flex: 'none' }} />
                    <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3, padding: '6px 0' }}>{it.words}</span>
                    <span style={{ fontWeight: 700 }}>{itemPrice(it.cost)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
        {(plan.dayBuys ?? []).length > 0 && (
          <div style={{ marginTop: 20, background: '#FDE4E1', color: '#A3281A', borderRadius: 14, padding: '12px 14px' }}>
            <div style={{ fontSize: 17, fontWeight: 800, whiteSpace: 'nowrap' }}>Buy on the day you cook</div>
            {plan.dayBuys.map((b) => (
              <div key={`${b.day}:${b.ingredient}`} style={{ display: 'flex', gap: 10, fontSize: 15, lineHeight: 1.3, padding: '4px 0' }}>
                <span style={{ width: 86, fontWeight: 600 }}>{DAY_FULL[b.day]}</span>
                <span style={{ flex: 1 }}>{b.words}</span>
                <span style={{ fontWeight: 700 }}>{itemPrice(b.cost)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
