// Delivery pilot: words and plain rules. No React here, so the tests can check them directly.
// All delivery code lives in src/features/delivery/. To take the pilot out, remove this folder
// and the few lines marked "delivery" in App.jsx, router.js and Market.jsx.

// Screens that only students with pilot access may open. Prompt 4 adds the order screens here
// (and their components in views.js); App.jsx sends anyone else back to the market list.
export const DELIVERY_SCREENS = []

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

// May this student see a delivery screen yet?
//   'checking' while sign-in or access is still loading, then 'yes' or 'no'.
export function accessState(authStatus, delivery) {
  if (authStatus === 'idle' || authStatus === 'loading') return 'checking'
  if (authStatus !== 'signedIn') return 'no'
  if (delivery.status === 'idle' || delivery.status === 'loading') return 'checking'
  return delivery.status === 'ready' && delivery.hasAccess ? 'yes' : 'no'
}
