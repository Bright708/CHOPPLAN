// Signing in by emailed code, with a stand-in for Supabase. The weekly plan must never change.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createAuthStore } from './useAuthStore.js'
import { useStore } from './useStore.js'
import { authErrorKind, cleanCode, cleanPhone, cleanName, isEmail, profileComplete, CODE_LIFETIME_MS } from '../auth/authText.js'

const USER = { id: 'u1', email: 'ama@gmail.com' }
const SESSION = { access_token: 't', user: USER }

function fakeClient({ saved = null, verifyError = null, sendError = null, profile = { id: 'u1', full_name: null, phone: null, is_admin: false } } = {}) {
  const calls = { updates: [] }
  let row = profile
  const query = {
    select: () => query,
    eq: () => query,
    update: (patch) => {
      calls.updates.push(patch)
      row = { ...row, ...patch }
      return query
    },
    maybeSingle: async () => ({ data: row, error: null }),
    single: async () => ({ data: row, error: null }),
  }
  return {
    calls,
    auth: {
      getSession: async () => ({ data: { session: saved }, error: null }),
      onAuthStateChange: vi.fn(),
      signInWithOtp: vi.fn(async () => ({ error: sendError })),
      verifyOtp: vi.fn(async () => (verifyError ? { data: {}, error: verifyError } : { data: { session: SESSION }, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: () => query,
  }
}

const PLAN = { total: 172, shoppingList: [{ ingredient: 'Rice', count: 2 }], dayBuys: [] }

describe('signing in', () => {
  beforeEach(() => {
    useStore.setState({ plan: PLAN, checked: { Rice: true } })
  })

  it('does nothing for people who never signed in: no client is made', async () => {
    const getClient = vi.fn(() => fakeClient())
    const store = createAuthStore(getClient, () => false)
    await store.getState().init()
    expect(store.getState().status).toBe('signedOut')
    expect(getClient).toHaveBeenCalledTimes(1) // asked, but nothing was called on it
  })

  it('restores a saved session on page load, with the profile', async () => {
    const client = fakeClient({ saved: SESSION, profile: { id: 'u1', full_name: 'Ama', phone: '0241234567', is_admin: false } })
    const store = createAuthStore(() => client, () => true)
    await store.getState().init()
    expect(store.getState()).toMatchObject({ status: 'signedIn', profile: { full_name: 'Ama' } })
    expect(client.auth.onAuthStateChange).toHaveBeenCalled()
  })

  it('sends a 6-digit code, then signs in with it, keeping the weekly plan and ticks', async () => {
    const client = fakeClient()
    const store = createAuthStore(() => client, () => false)
    await store.getState().init()
    expect(await store.getState().signIn('  Ama@Gmail.com ')).toEqual({ ok: true })
    expect(client.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'ama@gmail.com', options: { shouldCreateUser: true } })
    expect(await store.getState().verifyCode('123456')).toEqual({ ok: true })
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ email: 'ama@gmail.com', token: '123456', type: 'email' })
    expect(store.getState().status).toBe('signedIn')
    expect(profileComplete(store.getState().profile)).toBe(false) // so the screen asks for name and phone
    expect(useStore.getState().plan).toBe(PLAN)
    expect(useStore.getState().checked).toEqual({ Rice: true })
  })

  it('saves first name and phone, cleaned; never sends is_admin', async () => {
    const client = fakeClient()
    const store = createAuthStore(() => client, () => false)
    await store.getState().signIn('ama@gmail.com')
    await store.getState().verifyCode('123456')
    expect(await store.getState().saveProfile({ firstName: '', phone: '0241234567' })).toEqual({ ok: false, error: 'name' })
    expect(await store.getState().saveProfile({ firstName: 'Ama', phone: '24123456' })).toEqual({ ok: false, error: 'phone' })
    expect(await store.getState().saveProfile({ firstName: '  Ama ', phone: '024 123 4567' })).toEqual({ ok: true })
    expect(client.calls.updates).toEqual([{ full_name: 'Ama', phone: '0241234567' }])
    expect(profileComplete(store.getState().profile)).toBe(true)
  })

  it('a wrong code and an expired code get their own messages; so does too many tries', async () => {
    const otp = { code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' }
    const client = fakeClient({ verifyError: otp })
    const store = createAuthStore(() => client, () => false)
    await store.getState().signIn('ama@gmail.com')
    expect(await store.getState().verifyCode('000000')).toEqual({ ok: false, error: 'wrong' })
    store.setState({ codeSentAt: Date.now() - CODE_LIFETIME_MS - 1000 })
    expect(await store.getState().verifyCode('000000')).toEqual({ ok: false, error: 'expired' })
    client.auth.verifyOtp.mockResolvedValueOnce({ data: {}, error: { status: 429, code: 'over_request_rate_limit' } })
    expect(await store.getState().verifyCode('000000')).toEqual({ ok: false, error: 'tooMany' })
    expect(useStore.getState().plan).toBe(PLAN)
  })

  it('signing out clears the session and profile, not the plan', async () => {
    const client = fakeClient({ saved: SESSION })
    const store = createAuthStore(() => client, () => true)
    await store.getState().init()
    await store.getState().signOut()
    expect(store.getState()).toMatchObject({ status: 'signedOut', session: null, profile: null })
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(useStore.getState().plan).toBe(PLAN)
  })
})

describe('sign-in rules', () => {
  it('Ghana phone numbers: 10 digits starting with 0; +233 becomes 0', () => {
    expect(cleanPhone('0241234567')).toBe('0241234567')
    expect(cleanPhone('024-123-4567')).toBe('0241234567')
    expect(cleanPhone('+233 24 123 4567')).toBe('0241234567')
    expect(cleanPhone('241234567')).toBeNull()
    expect(cleanPhone('02412345678')).toBeNull()
    expect(cleanPhone('1241234567')).toBeNull()
  })
  it('codes, emails and names', () => {
    expect(cleanCode('Your code: 123 456')).toBe('123456')
    expect(isEmail('ama@gmail.com')).toBe(true)
    expect(isEmail('ama@gmail')).toBe(false)
    expect(cleanName('  Kofi   Ama ')).toBe('Kofi Ama')
    expect(cleanName('   ')).toBeNull()
  })
  it('sending too often is "too many tries"', () => {
    expect(authErrorKind({ status: 429, code: 'over_email_send_rate_limit' })).toBe('tooMany')
  })
})
