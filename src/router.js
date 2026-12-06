// A tiny hash router: seven screens do not need a routing library.
// Browser back/forward work, and answers live in the store, so going back never loses them.
import { useSyncExternalStore } from 'react'

export const SCREENS = ['welcome', 'budget', 'cooking', 'avoid', 'week', 'market', 'feedback']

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

function current() {
  const name = window.location.hash.replace(/^#\/?/, '')
  return SCREENS.includes(name) ? name : 'welcome'
}

function subscribe(cb) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useScreen() {
  return useSyncExternalStore(subscribe, current, () => 'welcome')
}

export function go(name, { replace = false } = {}) {
  const hash = '#/' + name
  if (replace) window.location.replace(hash)
  else window.location.hash = hash
}
