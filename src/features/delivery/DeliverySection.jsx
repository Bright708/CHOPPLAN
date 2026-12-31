import { useState } from 'react'
import { Spinner } from '../../components/ui.jsx'
import { useAuthStore } from '../../store/useAuthStore.js'
import { useDeliveryStore } from './useDeliveryStore.js'
import { CODE_ERRORS, sundayLabel } from './deliveryText.js'

// The delivery part of the market list. Signed out: nothing at all. Signed in without access:
// the "Pilot code" card. With access: the yellow "Get this delivered Sunday" card.
export default function DeliverySection() {
  const signedIn = useAuthStore((s) => s.status === 'signedIn')
  const status = useDeliveryStore((s) => s.status)
  const hasAccess = useDeliveryStore((s) => s.hasAccess)
  if (!signedIn || status !== 'ready') return null
  return hasAccess ? <DeliveryCard /> : <PilotCodeCard />
}

export function PilotCodeCard() {
  const redeem = useDeliveryStore((s) => s.redeem)
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function unlock(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    const res = await redeem(code)
    setBusy(false)
    if (!res.ok) setError(res.error)
  }

  return (
    <form onSubmit={unlock} noValidate className="mt-6 rounded-2xl border-2 border-line bg-white p-4" aria-labelledby="pilot-code-title">
      <h2 id="pilot-code-title" className="text-[17px] font-bold">Pilot code</h2>
      <p className="mt-1 text-[14px] leading-[1.4] text-green-soft">Got a code from us? Enter it to unlock delivery.</p>
      <div className="mt-3 flex gap-2.5">
        <label htmlFor="pilot-code" className="sr-only">Pilot code</label>
        <input
          id="pilot-code"
          type="text"
          value={code}
          onChange={(e) => {
            setCode(e.target.value)
            if (error) setError(null)
          }}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={30}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'pilot-code-error' : undefined}
          className="h-12 min-w-0 flex-1 rounded-full border-2 border-line-strong bg-white px-4 text-[17px] font-semibold uppercase placeholder:font-normal placeholder:normal-case placeholder:text-green-soft/70"
          placeholder="Your code"
        />
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="flex h-12 flex-none items-center justify-center gap-2 rounded-full bg-green px-5 text-[17px] font-bold text-white disabled:opacity-60"
        >
          {busy ? <Spinner light /> : null}
          Unlock
        </button>
      </div>
      {error && (
        <p id="pilot-code-error" role="alert" className="mt-2 text-[15px] font-semibold text-red-ink">
          {CODE_ERRORS[error] || CODE_ERRORS.other}
        </p>
      )}
    </form>
  )
}

// Filled in by Prompt 4 (the order form). For now: the card and the Sunday it is for.
export function DeliveryCard() {
  const settings = useDeliveryStore((s) => s.settings)
  return (
    <section className="mt-6 rounded-2xl bg-yellow p-4" aria-labelledby="delivery-title">
      <h2 id="delivery-title" className="text-[19px] font-extrabold tracking-heading">Get this delivered Sunday</h2>
      <p className="mt-1 text-[15px] leading-[1.4] text-yellow-ink">{sundayLabel(settings?.deliverySunday)}</p>
    </section>
  )
}
