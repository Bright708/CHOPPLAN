// Delivery pilot: the code gate, the store and the route guard, with a stand-in for Supabase.
import { describe, it, expect, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { create } from 'zustand'
import { createDeliveryStore, useDeliveryStore, watchSignIn } from './useDeliveryStore.js'
import { accessState, cleanPilotCode, errorKey, sundayLabel, CODE_ERRORS } from './deliveryText.js'
import { useAuthStore } from '../../store/useAuthStore.js'
import { useStore } from '../../store/useStore.js'
import { useData } from '../../data/useData.js'
import { generatePlan } from '../../plan/generatePlan.js'
import { loadSheetData, baseInputs } from '../../plan/testData.js'
import DeliverySection from './DeliverySection.jsx'
import Market from '../../screens/Market.jsx'

const SESSION = { user: { id: 'u1', email: 'ama@gmail.com' } }
const INFO = { momo_number: '0241234567', momo_name: 'ChopPlan', delivery_fee: '10.00', open: true, delivery_sunday: '2027-01-03', spots_left: 4 }
const ORDER = { id: 'o1', order_code: 'CP-0001', status: 'awaiting_payment', delivery_sunday: '2027-01-03' }

function fakeClient({ access = false, redeemError = null } = {}) {
  let hasAccess = access
  const filters = []
  const query = {
    select: () => query,
    eq: (col, val) => (filters.push([col, val]), query),
    neq: () => query,
    maybeSingle: async () => ({ data: ORDER, error: null }),
  }
  return {
    filters,
    rpc: vi.fn(async (name) => {
      if (name === 'delivery_info') return { data: [{ ...INFO, has_access: hasAccess }], error: null }
      if (name === 'redeem_pilot_code') {
        if (redeemError) return { data: null, error: { message: redeemError } }
        hasAccess = true
        return { data: { user_id: 'u1' }, error: null }
      }
      return { data: null, error: { message: 'unknown' } }
    }),
    from: () => query,
  }
}
const fakeAuth = (state = { status: 'signedIn', session: SESSION }) => create(() => state)

describe('delivery store', () => {
  it('signed in without access: no order is fetched', async () => {
    const client = fakeClient()
    const store = createDeliveryStore(() => client, fakeAuth())
    await store.getState().load()
    expect(store.getState()).toMatchObject({ status: 'ready', hasAccess: false, myOrder: null })
    expect(store.getState().settings).toMatchObject({ deliveryFee: 10, deliverySunday: '2027-01-03', spotsLeft: 4 })
    expect(client.filters).toEqual([])
  })

  it('a code that does not work, or is used up, gets its own message', async () => {
    for (const [err, text] of [['invalid_code', 'That code doesn’t work. Check it and try again.'], ['code_full', 'That code has been used up.']]) {
      const store = createDeliveryStore(() => fakeClient({ redeemError: err }), fakeAuth())
      await store.getState().load()
      const res = await store.getState().redeem('legon1')
      expect(res).toEqual({ ok: false, error: err })
      expect(CODE_ERRORS[res.error]).toBe(text)
      expect(store.getState().hasAccess).toBe(false)
    }
    const store = createDeliveryStore(() => fakeClient(), fakeAuth())
    expect(await store.getState().redeem('   ')).toEqual({ ok: false, error: 'empty' })
  })

  it('unlocking sends the code in capitals, then loads access and this Sunday’s order (own only)', async () => {
    const client = fakeClient()
    const store = createDeliveryStore(() => client, fakeAuth())
    await store.getState().load()
    expect(await store.getState().redeem(' legon1 ')).toEqual({ ok: true })
    expect(client.rpc).toHaveBeenCalledWith('redeem_pilot_code', { code: 'LEGON1' })
    expect(store.getState()).toMatchObject({ hasAccess: true, myOrder: ORDER })
    expect(client.filters).toEqual([['user_id', 'u1'], ['delivery_sunday', '2027-01-03']])
  })

  it('loads once after sign-in, and clears after sign-out', async () => {
    const auth = fakeAuth({ status: 'loading', session: null })
    const client = fakeClient({ access: true })
    const store = createDeliveryStore(() => client, auth)
    watchSignIn(store, auth)
    expect(store.getState().status).toBe('idle')
    auth.setState({ status: 'signedIn', session: SESSION })
    await vi.waitFor(() => expect(store.getState().status).toBe('ready'))
    auth.setState({ session: { ...SESSION } }) // a token refresh: same user, no reload
    expect(client.rpc.mock.calls.filter(([n]) => n === 'delivery_info')).toHaveLength(1)
    auth.setState({ status: 'signedOut', session: null })
    expect(store.getState()).toMatchObject({ status: 'idle', hasAccess: false, myOrder: null, userId: null })
  })
})

describe('delivery routes', () => {
  it('only students with access get in; everyone else is sent back once known', () => {
    expect(accessState('idle', { status: 'idle' })).toBe('checking')
    expect(accessState('signedOut', { status: 'idle' })).toBe('no')
    expect(accessState('signedIn', { status: 'loading' })).toBe('checking')
    expect(accessState('signedIn', { status: 'ready', hasAccess: false })).toBe('no')
    expect(accessState('signedIn', { status: 'error', hasAccess: false })).toBe('no')
    expect(accessState('signedIn', { status: 'ready', hasAccess: true })).toBe('yes')
  })
  it('words', () => {
    expect(cleanPilotCode(' legon1 ')).toBe('LEGON1')
    expect(errorKey({ message: 'code_full' })).toBe('code_full')
    expect(errorKey({ message: 'Failed to fetch', name: 'TypeError' })).toBe('offline')
    expect(sundayLabel('2027-01-03')).toBe('Sunday 3 January')
  })
})

describe('the market list', () => {
  const set = (store, patch) => {
    store.setState(patch)
    Object.assign(store.getInitialState(), patch)
  }
  const text = (el) => renderToString(el).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

  it('signed out: nothing about delivery', () => {
    const data = loadSheetData({ checked: true })
    set(useData, { status: 'ready', data, source: 'local-csv' })
    set(useStore, { plan: generatePlan(baseInputs(), data, 'a'), checked: {} })
    set(useAuthStore, { status: 'signedOut', session: null })
    set(useDeliveryStore, { status: 'idle', hasAccess: false })
    const t = text(<Market />)
    expect(t).not.toMatch(/pilot|deliver/i)
  })
  it('signed in without access: the Pilot code card', () => {
    set(useAuthStore, { status: 'signedIn', session: SESSION })
    set(useDeliveryStore, { status: 'ready', hasAccess: false, settings: null })
    const t = text(<DeliverySection />)
    expect(t).toContain('Pilot code')
    expect(t).toContain('Unlock')
    expect(t).not.toContain('Get this delivered')
  })
  it('with access: the yellow delivery card instead', () => {
    set(useDeliveryStore, { status: 'ready', hasAccess: true, settings: { deliverySunday: '2027-01-03' } })
    const t = text(<Market />)
    expect(t).toContain('Get this delivered Sunday')
    expect(t).toContain('Sunday 3 January')
    expect(t).not.toContain('Pilot code')
  })
})
