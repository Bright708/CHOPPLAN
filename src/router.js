// A tiny hash router: nine screens do not need a routing library.
// Browser back/forward work, and answers live in the store, so going back never loses them.
import { useSyncExternalStore } from 'react'
import { DELIVERY_SCREENS, DELIVERY_ID_SCREENS } from './features/delivery/deliveryText.js' // delivery pilot, guarded in App.jsx

export const SCREENS = ['welcome', 'budget', 'cooking', 'avoid', 'week', 'market', 'feedback', 'prices', 'signin', ...DELIVERY_SCREENS]

// Signing in (delivery only). Remembers where the student came from, so they go back there after.
const SIGNIN_FROM_KEY = 'chopplan-signin-from'
export function openSignin() {
  try {
    sessionStorage.setItem(SIGNIN_FROM_KEY, current())
  } catch {
    // private mode: they go back to the welcome screen
  }
  go('signin')
}
export function signinFrom() {
  try {
    const from = sessionStorage.getItem(SIGNIN_FROM_KEY)
    return SCREENS.includes(from) && from !== 'signin' ? from : 'welcome'
  } catch {
    return 'welcome'
  }
}

// The price survey. Open to anyone with the link (#/prices); Back returns to where they were.
export function openPrices() {
  try {
    sessionStorage.setItem(PRICES_FROM_KEY, current())
  } catch {
    // private mode: Back goes to the welcome screen
  }
  go('prices')
}
const PRICES_FROM_KEY = 'chopplan-prices-from'
export function pricesFrom() {
  try {
    const from = sessionStorage.getItem(PRICES_FROM_KEY)
    return SCREENS.includes(from) && from !== 'prices' ? from : 'welcome'
  } catch {
    return 'welcome'
  }
}

// "Questions?": open the feedback screen, remembering where the student came from so Back
// returns there and the message can say which screen it was sent from.
const FROM_KEY = 'chopplan-feedback-from'
export function openFeedback() {
  try {
    sessionStorage.setItem(FROM_KEY, current())
  } catch {
    // private mode: Back just goes to the welcome screen
  }
  go('feedback')
}
export function feedbackFrom() {
  try {
    const from = sessionStorage.getItem(FROM_KEY)
    return SCREENS.includes(from) && from !== 'feedback' ? from : 'welcome'
  } catch {
    return 'welcome'
  }
}

// '#/market' is the screen 'market'. A screen listed in ID_SCREENS can also carry an id:
// '#/delivery/pay/5f0c...' is the screen 'delivery/pay' with the id '5f0c...'.
const ID_SCREENS = [...DELIVERY_ID_SCREENS]
export function parseHash(hash) {
  const path = (hash || '').replace(/^#\/?/, '')
  if (SCREENS.includes(path)) return { screen: path, id: '' }
  const cut = path.lastIndexOf('/')
  const base = path.slice(0, cut)
  const id = path.slice(cut + 1)
  if (cut > 0 && ID_SCREENS.includes(base) && /^[A-Za-z0-9-]{1,64}$/.test(id)) return { screen: base, id }
  return { screen: 'welcome', id: '' }
}
const current = () => parseHash(window.location.hash).screen
const currentId = () => parseHash(window.location.hash).id

function subscribe(cb) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useScreen() {
  return useSyncExternalStore(subscribe, current, () => 'welcome')
}

// The id in '#/delivery/pay/<id>', or '' when there is none.
export function useScreenId() {
  return useSyncExternalStore(subscribe, currentId, () => '')
}

export function go(name, { replace = false } = {}) {
  const hash = '#/' + name
  if (replace) window.location.replace(hash)
  else window.location.hash = hash
}
