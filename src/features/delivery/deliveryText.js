// Delivery pilot: words and plain rules. No React here, so the tests can check them directly.
// All delivery code lives in src/features/delivery/. To take the pilot out, remove this folder
// and the few lines marked "delivery" in App.jsx, router.js and Market.jsx.

// Screens that only students with pilot access may open (their components are in views.js).
// App.jsx sends anyone else back to the market list.
//   #/delivery/order        review the order
//   #/delivery/pay/<id>     pay for order <id>
//   #/delivery/status/<id>  where order <id> is
export const DELIVERY_SCREENS = ['delivery/order', 'delivery/pay', 'delivery/status']
export const DELIVERY_ID_SCREENS = ['delivery/pay', 'delivery/status']

export const isDeliveryScreen = (screen) => DELIVERY_SCREENS.includes(screen)

export const CODE_ERRORS = {
  empty: 'Enter your pilot code.',
  invalid_code: 'That code doesn’t work. Check it and try again.',
  code_full: 'That code has been used up.',
  offline: 'We couldn’t reach ChopPlan. Check your internet connection.',
  other: 'Something went wrong. Try again.',
}

// Errors from the database functions arrive as their message ('invalid_code', 'full', ...).
export function errorKey(error) {
  if (!error) return null
  const msg = (error.message || '').trim()
  if (/^[a-z_]+$/.test(msg)) return msg
  if (/fetch|network/i.test(msg) || error.name === 'TypeError') return 'offline'
  return 'other'
}

export const cleanPilotCode = (s) => (s || '').trim().toUpperCase().slice(0, 30)

// "Sunday 4 January" for a date string like '2027-01-04'.
export function sundayLabel(iso) {
  if (!iso) return 'Sunday'
  const d = new Date(iso + 'T12:00:00Z')
  if (Number.isNaN(d.getTime())) return 'Sunday'
  return `Sunday ${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}`
}

// Times from delivery_window() shown in Accra time, whatever the phone's own time zone is.
// The server decides when ordering opens and closes; these only put its answer into words.
//   accraTime('2027-01-02T23:59:59Z') → 'Saturday 11:59 pm'
//   accraDay('2027-01-01T00:00:00Z')  → 'Friday'
function accraParts(iso) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(d)
  const get = (type) => parts.find((p) => p.type === type)?.value || ''
  return { day: get('weekday'), hour: get('hour'), minute: get('minute'), period: get('dayPeriod').toLowerCase() }
}

export function accraTime(iso, fallback = 'Saturday 11:59 pm') {
  const p = accraParts(iso)
  return p ? `${p.day} ${p.hour}:${p.minute} ${p.period}` : fallback
}

export function accraDay(iso, fallback = 'Friday') {
  return accraParts(iso)?.day || fallback
}

// What place_delivery_order's errors say. Each is a plain sentence.
export const ORDER_ERRORS = {
  not_signed_in: 'You’ve been signed out. Sign in again to order.',
  no_access: 'Delivery isn’t unlocked on this account.',
  closed: 'Orders are closed right now. They open again on Friday.',
  full: 'This week is full. The last spot was taken before your order went in.',
  already_ordered: 'You already have an order for this Sunday.',
  bad_items: 'Tick at least one item to order.',
  bad_details: 'Check your hall, room and phone number.',
  offline: CODE_ERRORS.offline,
  other: CODE_ERRORS.other,
}

// GH¢176.30, or GH¢170 when it is whole.
export function money(n) {
  const r = Math.round((Number(n) || 0) * 100) / 100
  return 'GH¢' + (Number.isInteger(r) ? r : r.toFixed(2))
}

// A Ghana phone number typed any common way (024 123 4567, 0241234567, 233..., +233...) as
// +233 and 9 digits, the way orders save it. Anything else returns null.
export function orderPhone(s) {
  const d = (s || '').replace(/[\s\-().]/g, '')
  if (/^0\d{9}$/.test(d)) return '+233' + d.slice(1)
  if (/^233\d{9}$/.test(d)) return '+' + d
  if (/^\+233\d{9}$/.test(d)) return d
  return null
}

// +233241234567 or 0241234567 → "024 123 4567", for the phone box.
export function localPhone(s) {
  const p = orderPhone(s)
  if (!p) return s || ''
  const d = '0' + p.slice(4)
  return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`
}

// Where an order is, in a short sentence.
export const STATUS_TEXT = {
  awaiting_payment: 'Waiting for your payment.',
  payment_sent: 'We’re checking your payment.',
  paid: 'Paid.',
  shopping: 'We’re shopping for it.',
  on_the_way: 'On the way to you.',
  delivered: 'Delivered.',
  cancelled: 'Cancelled.',
}

// Sunday delivery times, as place_delivery_order names them.
export const SLOTS = [
  { id: '12-3', label: '12 – 3 pm' },
  { id: '3-6', label: '3 – 6 pm' },
]

// May this student see a delivery screen yet?
//   'checking' while sign-in or access is still loading, then 'yes' or 'no'.
export function accessState(authStatus, delivery) {
  if (authStatus === 'idle' || authStatus === 'loading') return 'checking'
  if (authStatus !== 'signedIn') return 'no'
  if (delivery.status === 'idle' || delivery.status === 'loading') return 'checking'
  return delivery.status === 'ready' && delivery.hasAccess ? 'yes' : 'no'
}
