import { useEffect, useMemo, useState } from 'react'
import { Spinner } from '../../components/ui.jsx'
import { useStore } from '../../store/useStore.js'
import { useData } from '../../data/useData.js'
import { useAuthStore } from '../../store/useAuthStore.js'
import { go } from '../../router.js'
import { itemPrice } from '../../format.js'
import { useDeliveryStore } from './useDeliveryStore.js'
import { ORDER_ERRORS, SLOTS, localPhone, money } from './deliveryText.js'
import { deliveryItems, foodTotal, orderLines } from './orderItems.js'
import { DETAIL_ERRORS, checkDetails, rememberDetails, startingDetails } from './orderDetails.js'
import { HALLS, OTHER } from './halls.ts'

// Artboard 2, #/delivery/order: tick what to buy, say where to bring it, see the total, then
// "Continue to payment" places the order and opens #/delivery/pay/<id>.
export default function ReviewOrder() {
  const plan = useStore((s) => s.plan)
  const data = useData((s) => s.data)
  const profilePhone = useAuthStore((s) => s.profile?.phone)
  const settings = useDeliveryStore((s) => s.settings)
  const win = useDeliveryStore((s) => s.window)
  const myOrder = useDeliveryStore((s) => s.myOrder)
  const placeOrder = useDeliveryStore((s) => s.placeOrder)

  const items = useMemo(() => deliveryItems(plan, data), [plan, data])
  const [off, setOff] = useState({}) // key → true when unticked
  const [form, setForm] = useState(() => startingDetails(profilePhone))
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState(null)

  // Their profile can arrive after the page opens: use its phone if the box is still empty.
  useEffect(() => {
    if (profilePhone) setForm((f) => (f.phone ? f : { ...f, phone: localPhone(profilePhone) }))
  }, [profilePhone])

  // Nothing to order here: no plan yet, already ordered, or orders aren't open (the market
  // list card says why).
  const leave = !plan ? 'market' : myOrder ? `delivery/status/${myOrder.id}` : win && win.reason !== 'open' ? 'market' : null
  useEffect(() => {
    if (leave && !sending) go(leave, { replace: true })
  }, [leave, sending])

  const food = foodTotal(items, off)
  const ticked = items.filter((i) => !off[i.key]).length
  const fee = settings?.deliveryFee ?? 0
  const waived = Boolean(settings?.feeWaived)
  const pay = food + (waived ? 0 : fee)

  const change = (field) => (e) => {
    const value = e.target.value
    setForm((f) => ({ ...f, [field]: value }))
    if (errors[field] || (field === 'hall' && errors.hallOther)) setErrors((er) => ({ ...er, [field]: undefined, hallOther: field === 'hall' ? undefined : er.hallOther }))
  }

  async function send(e) {
    e.preventDefault()
    if (sending) return
    setSendError(null)
    if (ticked === 0) return setSendError('bad_items')
    const checked = checkDetails(form)
    if (!checked.ok) {
      setErrors(checked.errors)
      const firstBad = ['hall', 'hallOther', 'room', 'phone', 'slot'].find((k) => checked.errors[k])
      document.getElementById(`order-${firstBad}`)?.focus()
      return
    }
    setSending(true)
    const res = await placeOrder(orderLines(items, off), checked.value)
    if (res.ok) {
      rememberDetails(checked.value)
      go(`delivery/pay/${res.order.id}`)
      return
    }
    setSending(false)
    setSendError(res.error)
  }

  if (leave && !sending) return null

  const field = 'h-[46px] w-full min-w-0 rounded-xl border-[1.5px] border-line-dash bg-[#F7FAF8] px-3 text-[16px] text-ink'
  const bad = 'border-red-ink'

  return (
    <form onSubmit={send} noValidate className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-page pb-6 font-dm text-ink">
      <header className="flex items-center gap-2.5 px-4 pb-2 pt-[18px]">
        <a
          href="#/market"
          onClick={(e) => { e.preventDefault(); go('market') }}
          aria-label="Back to market list"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-white"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0F4D3A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </a>
        <h1 className="text-[22px] font-extrabold tracking-normal">Review your order</h1>
      </header>
      <p className="mx-4 mb-3 text-[14px] text-muted">Untick anything you already have at home.</p>

      <section aria-label="Items" className="mx-4 rounded-[18px] bg-white px-3.5 py-1">
        {items.map((it) => {
          const on = !off[it.key]
          return (
            <label key={it.key} className="flex min-h-[52px] cursor-pointer items-center gap-3 border-b border-line py-1.5 last:border-b-0">
              <input
                type="checkbox"
                checked={on}
                onChange={() => setOff((o) => ({ ...o, [it.key]: on }))}
                className="m-0 h-[22px] w-[22px] flex-none accent-green"
              />
              <span className={`flex min-w-0 flex-1 flex-col gap-px ${on ? '' : 'opacity-[0.45]'}`}>
                <span className="text-[15px] font-bold">{it.name}</span>
                <span className="text-[13px] text-muted">{it.unit}</span>
              </span>
              <span className={`text-[15px] font-bold tabular-nums text-green ${on ? '' : 'line-through opacity-[0.45]'}`}>{itemPrice(it.est_price)}</span>
            </label>
          )
        })}
      </section>

      <section aria-labelledby="order-where" className="mx-4 mt-4 flex flex-col gap-3 rounded-[18px] bg-white p-4">
        <h2 id="order-where" className="text-[17px] font-extrabold tracking-normal">Where should we bring it?</h2>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="order-hall" className="text-[14px] font-bold">Hall or hostel</label>
          <select
            id="order-hall"
            value={form.hall}
            onChange={change('hall')}
            aria-invalid={errors.hall ? true : undefined}
            aria-describedby={errors.hall ? 'order-hall-error' : undefined}
            className={`${field} px-2.5 ${errors.hall ? bad : ''}`}
          >
            <option value="" disabled>Choose one</option>
            {HALLS.map((h) => <option key={h} value={h}>{h}</option>)}
            <option value={OTHER}>{OTHER}</option>
          </select>
          {errors.hall && <FieldError id="order-hall-error" text={DETAIL_ERRORS.hall} />}
          {form.hall === OTHER && (
            <>
              <label htmlFor="order-hallOther" className="sr-only">Name of your hall or hostel</label>
              <input
                id="order-hallOther"
                type="text"
                value={form.hallOther}
                onChange={change('hallOther')}
                maxLength={60}
                autoComplete="off"
                placeholder="Name of your hall or hostel"
                aria-invalid={errors.hallOther ? true : undefined}
                aria-describedby={errors.hallOther ? 'order-hallOther-error' : undefined}
                className={`${field} ${errors.hallOther ? bad : ''}`}
              />
              {errors.hallOther && <FieldError id="order-hallOther-error" text={DETAIL_ERRORS.hallOther} />}
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="order-room" className="text-[14px] font-bold">Room / block</label>
            <input
              id="order-room"
              type="text"
              value={form.room}
              onChange={change('room')}
              maxLength={20}
              autoComplete="off"
              placeholder="Block C, 214"
              aria-invalid={errors.room ? true : undefined}
              aria-describedby={errors.room ? 'order-room-error' : undefined}
              className={`${field} ${errors.room ? bad : ''}`}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor="order-phone" className="text-[14px] font-bold">Phone</label>
            <input
              id="order-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              value={form.phone}
              onChange={change('phone')}
              maxLength={16}
              placeholder="024 000 0000"
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? 'order-phone-error' : undefined}
              className={`${field} ${errors.phone ? bad : ''}`}
            />
          </div>
        </div>
        {errors.room && <FieldError id="order-room-error" text={DETAIL_ERRORS.room} />}
        {errors.phone && <FieldError id="order-phone-error" text={DETAIL_ERRORS.phone} />}

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" aria-describedby={errors.slot ? 'order-slot-error' : undefined}>
          <legend className="mb-1.5 p-0 text-[14px] font-bold">Sunday delivery time</legend>
          <div className="grid grid-cols-2 gap-2">
            {SLOTS.map((s, i) => {
              const on = form.slot === s.id
              return (
                <label
                  key={s.id}
                  className={`flex min-h-[52px] cursor-pointer items-center justify-center gap-2 rounded-xl text-[15px] font-bold ${on ? 'border-2 border-green bg-page' : 'border-[1.5px] border-line-dash'}`}
                >
                  <input
                    id={i === 0 ? 'order-slot' : undefined}
                    type="radio"
                    name="slot"
                    value={s.id}
                    checked={on}
                    onChange={change('slot')}
                    className="m-0 h-5 w-5 accent-green"
                  />
                  {s.label}
                </label>
              )
            })}
          </div>
          {errors.slot && <FieldError id="order-slot-error" text={DETAIL_ERRORS.slot} />}
        </fieldset>
      </section>

      <section aria-label="Total" className="mx-4 mt-4 flex flex-col gap-2.5 rounded-[18px] bg-green p-4 text-white">
        <div className="flex justify-between gap-3 text-[15px]">
          <span>{`Food (${ticked} ${ticked === 1 ? 'item' : 'items'})`}</span>
          <span className="font-bold tabular-nums">{money(food)}</span>
        </div>
        <div className="flex justify-between gap-3 text-[15px]">
          <span>Delivery</span>
          {waived ? (
            <span className="text-right">
              <s className="text-[#9FC2B4]">{money(fee)}</s> <strong className="text-yellow">Free, first order</strong>
            </span>
          ) : (
            <span className="font-bold tabular-nums">{money(fee)}</span>
          )}
        </div>
        <div className="h-px bg-[#2E6B57]" />
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[16px] font-bold">You pay</span>
          <span className="text-[28px] font-extrabold tabular-nums text-yellow">{money(pay)}</span>
        </div>
        <p className="text-[13px] leading-[1.45] text-[#CFE3DA]">
          Market prices move. If we spend less, we send your change back on MoMo. If something costs more, we message you before buying it.
        </p>
      </section>

      <div className="mx-4 mt-4">
        {sendError && (
          <p role="alert" className="mb-3 text-[15px] font-semibold text-red-ink">
            {ORDER_ERRORS[sendError] || ORDER_ERRORS.other}
          </p>
        )}
        <button
          type="submit"
          disabled={sending}
          aria-busy={sending}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[14px] bg-yellow text-[17px] font-extrabold text-green shadow-[0_4px_0_#0F4D3A] disabled:opacity-60"
        >
          {sending ? <Spinner /> : null}
          {sending ? 'Sending your order…' : 'Continue to payment'}
        </button>
      </div>
    </form>
  )
}

function FieldError({ id, text }) {
  return (
    <p id={id} className="text-[14px] font-semibold text-red-ink">
      {text}
    </p>
  )
}
