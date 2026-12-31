import { createClient } from '@supabase/supabase-js'

// The Supabase client for signing in (used only by the delivery feature). The recipe and price
// data keep their own read-only client in src/data/loadData.js.
//
// It keeps the session in localStorage under its own key, so it never touches the planner's
// saved answers ('chopplan') and does not clash with the data client. It is only created once
// someone starts signing in, or has a saved session: people who never sign in load nothing new.
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const AUTH_STORAGE_KEY = 'chopplan-auth'
export const authConfigured = Boolean(url && anonKey)

let client = null
export function authClient() {
  if (!authConfigured) return null
  client ??= createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false, // codes are typed in, never links
      storageKey: AUTH_STORAGE_KEY,
    },
  })
  return client
}

// Is there a saved session to restore? Read straight from storage, without creating the client.
export function hasSavedSession() {
  try {
    return Boolean(globalThis.localStorage?.getItem(AUTH_STORAGE_KEY))
  } catch {
    return false
  }
}
