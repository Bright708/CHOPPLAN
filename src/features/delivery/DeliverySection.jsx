import { useMemo, useState } from 'react'
import { Spinner } from '../../components/ui.jsx'
import { useAuthStore } from '../../store/useAuthStore.js'
import { useDeliveryStore } from './useDeliveryStore.js'
import { CODE_ERRORS, STATUS_TEXT, accraDay, accraTime, sundayLabel } from './deliveryText.js'
import { deliveryItems, foodTotal } from './orderItems.js'
import { useStore } from '../../store/useStore.js'
import { useData } from '../../data/useData.js'
import { cedisUp } from '../../format.js'
import { go } from '../../router.js'

// The delivery part of the market list. Signed out: nothing at all. Signed in without access:
// the "Pilot code" card. With access, it depends on delivery_window() (the server's answer):
//   open    → the yellow "Get this delivered Sunday" card
//   not_yet → "Orders open again on Friday"
//   full    → "This week is full", with "Tell me next week"
//   paused  → "Orders are paused"
// A student who already has an order for that Sunday sees it instead ("Your order CP-0001").
export default function DeliverySection() {
  const signedIn = useAuthStore((s) => s.status === 'signedIn')
  const status = useDeliveryStore((s) => s.status)
  const hasAccess = useDeliveryStore((s) => s.hasAccess)
  if (!signedIn || status !== 'ready') return null
  return hasAccess ? <WindowCard /> : <PilotCodeCard />
}

function WindowCard() {
  const reason = useDeliveryStore((s) => s.window?.reason)
  const hasOrder = useDeliveryStore((s) => Boolean(s.myOrder))
  if (hasOrder) return <OrderCard />
  if (reason === 'open') return <DeliveryCard />
  if (reason === 'full') return <FullCard />
  if (reason === 'paused') return <PausedCard />
  return <ClosedCard />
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

// Artboard 1: the yellow card while orders are open.
export function DeliveryCard() {
  const win = useDeliveryStore((s) => s.window)
  const feeWaived = useDeliveryStore((s) => s.settings?.feeWaived)
  const plan = useStore((s) => s.plan)
  const data = useData((s) => s.data)
  const items = useMemo(() => deliveryItems(plan, data), [plan, data])
  const total = foodTotal(items)
  return (
    <section className="mt-6 flex flex-col gap-2.5 rounded-[18px] bg-yellow p-[18px] shadow-[0_6px_0_#0F4D3A]" aria-labelledby="delivery-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="delivery-title" className="text-[20px] font-extrabold tracking-heading text-green">Get this delivered Sunday</h2>
        <span className="whitespace-nowrap rounded-full bg-green px-2 py-1 text-[12px] font-bold text-yellow">Pilot</span>
      </div>
      <p className="text-[15px] leading-[1.4] text-ink">
        {`We shop this list at the market and bring it to your hall.${feeWaived ? ' First delivery is free.' : ''}`}
      </p>
      {items.length > 0 && (
        <p className="flex items-baseline gap-2 text-[15px] text-ink">
          About <strong className="text-[24px] font-extrabold tabular-nums text-green">{`GH¢${cedisUp(total)}`}</strong> for the food
        </p>
      )}
      <a
        href="#/delivery/order"
        onClick={(e) => { e.preventDefault(); go('delivery/order') }}
        className="flex h-btn items-center justify-center rounded-full bg-green text-[17px] font-bold text-white no-underline"
      >
        Order this list
      </a>
      {win?.reason === 'open' && (
        <p className="text-[13px] leading-[1.4] text-muted">
          {`Orders close ${accraTime(win.closesAt)}. ${win.spotsLeft} of ${win.spotsTotal} spots left.`}
        </p>
      )}
    </section>
  )
}

// The yellow card once they have ordered for this Sunday.
export function OrderCard() {
  const order = useDeliveryStore((s) => s.myOrder)
  return (
    <section className="mt-6 flex flex-col gap-2.5 rounded-[18px] bg-yellow p-[18px] shadow-[0_6px_0_#0F4D3A]" aria-labelledby="delivery-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="delivery-title" className="text-[20px] font-extrabold tracking-heading text-green">{`Your order ${order.order_code}`}</h2>
        <span className="whitespace-nowrap rounded-full bg-green px-2 py-1 text-[12px] font-bold text-yellow">Pilot</span>
      </div>
      <p className="text-[15px] leading-[1.4] text-ink">
        {`${STATUS_TEXT[order.status] || ''} Delivery on ${sundayLabel(order.delivery_sunday)}.`.trim()}
      </p>
      <a
        href={`#/delivery/status/${order.id}`}
        onClick={(e) => { e.preventDefault(); go(`delivery/status/${order.id}`) }}
        className="flex h-btn items-center justify-center rounded-full bg-green text-[17px] font-bold text-white no-underline"
      >
        See status
      </a>
    </section>
  )
}

// Artboard 5, top card: outside Friday and Saturday.
export function ClosedCard() {
  const opensAt = useDeliveryStore((s) => s.window?.opensAt)
  const day = accraDay(opensAt)
  return (
    <section className="mt-6 flex flex-col gap-3 rounded-[20px] border-2 border-line bg-white p-5" aria-labelledby="delivery-closed-title">
      <h2 id="delivery-closed-title" className="text-[24px] font-extrabold leading-[1.2] tracking-heading">
        {`Orders open again on ${day}`}
      </h2>
      <p className="text-[15px] leading-[1.45] text-green-soft">
        Send your list on Friday or Saturday and we deliver it on Sunday. Your market list will be ready to order.
      </p>
      <div className="mt-1 grid grid-cols-3 gap-2">
        <WeekStep when="Fri – Sat" what="Order" now />
        <WeekStep when="Sun am" what="We shop" />
        <WeekStep when="Sun pm" what="Delivered" />
      </div>
    </section>
  )
}

function WeekStep({ when, what, now = false }) {
  return (
    <div className={`flex flex-col gap-0.5 rounded-[14px] px-2.5 py-3 ${now ? 'bg-yellow-pale' : 'bg-fill'}`}>
      <strong className="text-[15px] font-bold text-green">{when}</strong>
      <span className="text-[13px] text-green-soft">{what}</span>
    </div>
  )
}

// Artboard 5, bottom card: every spot for this Sunday is taken.
export function FullCard() {
  const total = useDeliveryStore((s) => s.window?.spotsTotal)
  const onWaitlist = useDeliveryStore((s) => s.onWaitlist)
  const joinWaitlist = useDeliveryStore((s) => s.joinWaitlist)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function join() {
    if (busy) return
    setBusy(true)
    setError(null)
    const res = await joinWaitlist()
    setBusy(false)
    if (!res.ok) setError(res.error)
  }

  return (
    <section className="mt-6 flex flex-col gap-3 rounded-[20px] bg-green p-5 text-white" aria-labelledby="delivery-full-title">
      <h2 id="delivery-full-title" className="text-[24px] font-extrabold leading-[1.2] tracking-heading">This week is full</h2>
      <p className="text-[15px] leading-[1.45] text-white/80">
        {`All ${total} pilot spots are taken. Join the list and we’ll message you first when next week opens.`}
      </p>
      {onWaitlist ? (
        <p role="status" className="flex h-btn items-center justify-center rounded-full bg-white/10 text-[17px] font-bold">
          You’re on the list
        </p>
      ) : (
        <button
          type="button"
          onClick={join}
          disabled={busy}
          aria-busy={busy}
          className="flex h-btn items-center justify-center gap-2 rounded-full bg-yellow text-[17px] font-extrabold text-green disabled:opacity-60"
        >
          {busy ? <Spinner /> : null}
          Tell me next week
        </button>
      )}
      {error && (
        <p role="alert" className="text-[15px] font-semibold text-yellow">
          {CODE_ERRORS[error] || CODE_ERRORS.other}
        </p>
      )}
    </section>
  )
}

// Not in the artboards: an admin has switched ordering off.
export function PausedCard() {
  return (
    <section className="mt-6 flex flex-col gap-3 rounded-[20px] border-2 border-line bg-white p-5" aria-labelledby="delivery-paused-title">
      <h2 id="delivery-paused-title" className="text-[24px] font-extrabold leading-[1.2] tracking-heading">Orders are paused</h2>
      <p className="text-[15px] leading-[1.45] text-green-soft">
        We’ve stopped taking orders for now. Your market list will be ready to order when we open again.
      </p>
    </section>
  )
}
