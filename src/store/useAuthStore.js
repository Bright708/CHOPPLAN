import { create } from 'zustand'
import { authClient, hasSavedSession } from '../lib/supabase.js'
import { authErrorKind, cleanName, cleanPhone } from '../auth/authText.js'

// Who is signed in, for the delivery feature only. Kept apart from useStore on purpose: signing
// in or out never touches the weekly plan, the market list or the planner's answers.
// Not persisted here: Supabase keeps the session itself (see src/lib/supabase.js).
//
// Every action returns { ok: true } or { ok: false, error } where error is a key of ERROR_TEXT.
export function createAuthStore(getClient = authClient, savedSession = hasSavedSession) {
  let listening = false
  const now = () => Date.now()

  return create((set, get) => {
    // Follow sign-ins, sign-outs and token refreshes, also from other tabs.
    function listen(client) {
      if (listening) return
      listening = true
      client.auth.onAuthStateChange((event, session) => {
        if (session) {
          const changedUser = get().session?.user?.id !== session.user.id
          set({ status: 'signedIn', session })
          // Supabase asks not to await its own calls inside this callback.
          if (changedUser || !get().profile) setTimeout(() => get().loadProfile(), 0)
        } else {
          set({ status: 'signedOut', session: null, profile: null })
        }
      })
    }

    return {
      status: 'idle', // idle | loading | signedIn | signedOut
      session: null,
      profile: null, // { id, full_name, phone, is_admin, created_at }
      email: '', // the address the last code went to
      codeSentAt: null,

      // On page load: restore a saved session, if there is one.
      init: async () => {
        if (get().status !== 'idle') return
        const client = getClient()
        if (!client || !savedSession()) {
          set({ status: 'signedOut' })
          return
        }
        set({ status: 'loading' })
        listen(client)
        const { data, error } = await client.auth.getSession()
        const session = error ? null : data?.session || null
        set({ status: session ? 'signedIn' : 'signedOut', session })
        if (session) await get().loadProfile()
      },

      // Step 1: email a 6-digit code. Creates the account the first time.
      signIn: async (email) => {
        const client = getClient()
        if (!client) return { ok: false, error: 'notReady' }
        listen(client)
        const address = email.trim().toLowerCase()
        try {
          const { error } = await client.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } })
          if (error) return { ok: false, error: authErrorKind(error) }
        } catch (e) {
          return { ok: false, error: authErrorKind(e) || 'offline' }
        }
        set({ email: address, codeSentAt: now() })
        return { ok: true }
      },

      // Step 2: check the code. On success the session and profile are set.
      verifyCode: async (code) => {
        const client = getClient()
        if (!client) return { ok: false, error: 'notReady' }
        const { email, codeSentAt } = get()
        try {
          const { data, error } = await client.auth.verifyOtp({ email, token: code, type: 'email' })
          if (error) return { ok: false, error: authErrorKind(error, { sentAt: codeSentAt, now: now(), verifying: true }) }
          set({ status: 'signedIn', session: data.session, codeSentAt: null })
        } catch (e) {
          return { ok: false, error: authErrorKind(e) || 'offline' }
        }
        await get().loadProfile()
        return { ok: true }
      },

      loadProfile: async () => {
        const client = getClient()
        const id = get().session?.user?.id
        if (!client || !id) return
        const { data, error } = await client
          .from('profiles')
          .select('id, full_name, phone, is_admin, created_at')
          .eq('id', id)
          .maybeSingle()
        if (!error && get().session?.user?.id === id) set({ profile: data })
      },

      // First name and phone, asked once after the first sign-in.
      saveProfile: async ({ firstName, phone }) => {
        const name = cleanName(firstName)
        if (!name) return { ok: false, error: 'name' }
        const number = cleanPhone(phone)
        if (!number) return { ok: false, error: 'phone' }
        const client = getClient()
        const id = get().session?.user?.id
        if (!client || !id) return { ok: false, error: 'notReady' }
        try {
          const { data, error } = await client
            .from('profiles')
            .update({ full_name: name, phone: number })
            .eq('id', id)
            .select('id, full_name, phone, is_admin, created_at')
            .single()
          if (error) return { ok: false, error: authErrorKind(error) === 'offline' ? 'offline' : 'save' }
          set({ profile: data })
        } catch {
          return { ok: false, error: 'offline' }
        }
        return { ok: true }
      },

      signOut: async () => {
        const client = getClient()
        set({ status: 'signedOut', session: null, profile: null, email: '', codeSentAt: null })
        if (client) {
          try {
            await client.auth.signOut({ scope: 'local' }) // this phone only
          } catch {
            // offline: the local session is still removed
          }
        }
      },
    }
  })
}

export const useAuthStore = createAuthStore()
