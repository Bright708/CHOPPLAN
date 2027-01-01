import { useEffect, useState } from 'react'
import { Spinner } from '../../components/ui.jsx'
import { go, useScreenId } from '../../router.js'
import { useDeliveryStore } from './useDeliveryStore.js'
import { STATUS_TEXT, money, sundayLabel } from './deliveryText.js'

// Stand-in for #/delivery/pay/<id> and #/delivery/status/<id> until the pay (artboard 3) and
// status (artboard 4) pages are built: the order's code, what to pay and where it is.
export default function OrderPlaceholder() {
  const id = useScreenId()
  const loadOrder = useDeliveryStore((s) => s.loadOrder)
  const [order, setOrder] = useState(undefined) // undefined while loading, null if not theirs

  useEffect(() => {
    let live = true
    setOrder(undefined)
    loadOrder(id).then((o) => live && setOrder(o ?? null), () => live && setOrder(null))
    return () => {
      live = false
    }
  }, [id, loadOrder])

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-page pb-6 font-dm text-ink">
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
        <h1 className="text-[22px] font-extrabold tracking-normal">{order ? `Order ${order.order_code}` : 'Your order'}</h1>
      </header>

      {order === undefined && (
        <div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading">
          <Spinner />
        </div>
      )}
      {order === null && <p className="mx-4 mt-2 text-[15px] text-muted">We couldn’t find this order.</p>}
      {order && (
        <section className="mx-4 mt-2 flex flex-col gap-2 rounded-[18px] bg-white p-4">
          <p className="text-[15px]">{STATUS_TEXT[order.status]}</p>
          <p className="text-[15px] text-muted">{`Delivery on ${sundayLabel(order.delivery_sunday)}, ${order.slot === '12-3' ? '12 – 3 pm' : '3 – 6 pm'}, to ${order.hall}, ${order.room}.`}</p>
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-[16px] font-bold">You pay</span>
            <span className="text-[28px] font-extrabold tabular-nums text-green">{money(order.amount_due)}</span>
          </p>
          <p className="text-[14px] text-muted">Paying with MoMo comes in the next update of the pilot.</p>
        </section>
      )}
    </div>
  )
}
