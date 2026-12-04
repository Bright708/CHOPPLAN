// A tiny hash router: six screens do not need a routing library.
// Browser back/forward work, and answers live in the store, so going back never loses them.
import { useSyncExternalStore } from 'react'

export const SCREENS = ['welcome', 'budget', 'cooking', 'avoid', 'week', 'market']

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
