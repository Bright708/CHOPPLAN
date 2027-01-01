// Delivery pilot: the code gate, the store and the route guard, with a stand-in for Supabase.
import { describe, it, expect, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import { create } from 'zustand'
import { createDeliveryStore, useDeliveryStore, watchSignIn } from './useDeliveryStore.js'
import { accessState, accraDay, accraTime, cleanPilotCode, errorKey, sundayLabel, CODE_ERRORS } from './deliveryText.js'
import { useAuthStore } from '../../store/useAuthStore.js'
import { useStore } from '../../store/useStore.js'
import { useData } from '../../data/useData.js'
import { generatePlan } from '../../plan/generatePlan.js'
import { loadSheetData, baseInputs } from '../../plan/testData.js'
import DeliverySection from './DeliverySection.jsx'
import Market from '../../screens/Market.jsx'

const SESSION = { user: { id: 'u1', email: 'ama@gmail.com' } }
const INFO = { momo_number: '0241234567', momo_name: 'ChopPlan', delivery_fee: '10.00' }
// What delivery_window() returns on Friday 1 January 2027 (Accra is GMT).
const WINDOW = {
  is_open: true, reason: 'open', delivery_sunday: '2027-01-03', spots_left: 2, spots_total: 5,
  opens_at: '2027-01-01T00:00:00+00:00', closes_at: '2027-01-02T23:59:59+00:00',
}
const ORDER = { id: 'o1', order_code: 'CP-0001', status: 'awaiting_payment', delivery_sunday: '2027-01-03' }

function fakeClient({ access = false, redeemError = null, window = WINDOW, waitlist = [] } = {}) {
  let hasAccess = access
  const filters = []
  const from = (table) => {
    const query = {
      select: () => query,
      eq: (col, val) => (filters.push([table, col, val]), query),
      neq: () => query,
      gt: (col, val) => (filters.push([table, col, '>', val]), query),
      limit: async () => ({ data: waitlist, error: null }),
      maybeSingle: async () => ({ data: ORDER, error: null }),
    }
    return query
  }
  return {
    filters,
    rpc: vi.fn(async (name) => {
      if (name === 'delivery_info') return { data: [{ ...INFO, has_access: hasAccess }], error: null }
      if (name === 'delivery_window') return { data: [window], error: null }
      if (name === 'join_delivery_waitlist') return { data: { user_id: 'u1', week: '2027-01-10' }, error: null }
      if (name === 'redeem_pilot_code') {
        if (redeemError) return { data: null, error: { message: redeemError } }
        hasAccess = true
        return { data: { user_id: 'u1' }, error: null }
      }
      return { data: null, error: { message: 'unknown' } }
    }),
    from,
  }
}
const fakeAuth = (state = { status: 'signedIn', session: SESSION }) => create(() => state)

describe('delivery store', () => {
  it('signed in without access: no order is fetched', async () => {
    const client = fakeClient()
    const store = createDeliveryStore(() => client, fakeAuth())
    await store.getState().load()
    expect(store.getState()).toMatchObject({ status: 'ready', hasAccess: false, myOrder: null })
    expect(store.getState().settings).toEqual({ momoNumber: '0241234567', momoName: 'ChopPlan', deliveryFee: 10, feeWaived: false })
    expect(store.getState().window).toEqual({
      isOpen: true, reason: 'open', deliverySunday: '2027-01-03', spotsLeft: 2, spotsTotal: 5,
      opensAt: WINDOW.opens_at, closesAt: WINDOW.closes_at,
    })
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
    expect(client.filters).toEqual([
      ['delivery_orders', 'user_id', 'u1'],
      ['delivery_orders', 'delivery_sunday', '2027-01-03'],
      ['delivery_waitlist', 'user_id', 'u1'],
      ['delivery_waitlist', 'week', '>', '2027-01-03'],
    ])
  })

  it('asks the server for the window, never the phone clock', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-07T12:00:00Z'), toFake: ['Date'] }) // a Thursday on the phone
    try {
      const store = createDeliveryStore(() => fakeClient({ access: true }), fakeAuth())
      await store.getState().load()
      expect(store.getState().window.reason).toBe('open') // what delivery_window() said
    } finally {
      vi.useRealTimers()
    }
  })

  it('Tell me next week: joins the waitlist, and remembers it on the next load', async () => {
    const client = fakeClient({ access: true, window: { ...WINDOW, is_open: false, reason: 'full', spots_left: 0 } })
    const store = createDeliveryStore(() => client, fakeAuth())
    await store.getState().load()
    expect(store.getState().onWaitlist).toBe(false)
    expect(await store.getState().joinWaitlist()).toEqual({ ok: true })
    expect(client.rpc).toHaveBeenCalledWith('join_delivery_waitlist')
    expect(store.getState().onWaitlist).toBe(true)

    const again = createDeliveryStore(() => fakeClient({ access: true, waitlist: [{ week: '2027-01-10' }] }), fakeAuth())
    await again.getState().load()
    expect(again.getState().onWaitlist).toBe(true)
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
  it('window times are shown in Accra time', () => {
    expect(accraTime('2027-01-02T23:59:59+00:00')).toBe('Saturday 11:59 pm')
    expect(accraTime('2027-01-02T23:59:59Z')).toBe('Saturday 11:59 pm')
    // The same moment written in another zone is still Saturday 11:59 pm in Accra.
    expect(accraTime('2027-01-03T00:59:59+01:00')).toBe('Saturday 11:59 pm')
    expect(accraDay('2027-01-01T00:00:00+00:00')).toBe('Friday')
    expect(accraDay('2027-01-01T00:30:00+01:00')).toBe('Thursday')
    expect(accraTime(null)).toBe('Saturday 11:59 pm')
    expect(accraDay('nonsense')).toBe('Friday')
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
    set(useDeliveryStore, { status: 'ready', hasAccess: false, settings: null, window: null })
    const t = text(<DeliverySection />)
    expect(t).toContain('Pilot code')
    expect(t).toContain('Unlock')
    expect(t).not.toContain('Get this delivered')
  })
  const win = (patch = {}) => ({
    isOpen: true, reason: 'open', deliverySunday: '2027-01-03', spotsLeft: 2, spotsTotal: 5,
    opensAt: WINDOW.opens_at, closesAt: WINDOW.closes_at, ...patch,
  })
  it('with access, open: the yellow delivery card, when it closes and the spots left', () => {
    set(useDeliveryStore, { status: 'ready', hasAccess: true, window: win(), myOrder: null })
    const t = text(<Market />)
    expect(t).toContain('Get this delivered Sunday')
    expect(t).toContain('Pilot')
    expect(t).toMatch(/About\s*GH¢\d+\s*for the food/)
    expect(t).toContain('Order this list')
    expect(t).toMatch(/Orders close Saturday 11:59 pm\.\s*2\s*of\s*5\s*spots left\./)
    expect(t).not.toContain('Pilot code')
  })
  it('not yet: Orders open again on Friday, with the week in three steps', () => {
    set(useDeliveryStore, { status: 'ready', hasAccess: true, myOrder: null, window: win({
      isOpen: false, reason: 'not_yet', deliverySunday: '2027-01-10',
      opensAt: '2027-01-08T00:00:00+00:00', closesAt: '2027-01-09T23:59:59+00:00',
    }) })
    const t = text(<DeliverySection />)
    expect(t).toMatch(/Orders open again on\s*Friday/)
    expect(t).toMatch(/Fri – Sat\s*Order\s*Sun am\s*We shop\s*Sun pm\s*Delivered/)
    expect(t).not.toContain('Get this delivered')
    expect(t).not.toContain('Orders close')
  })
  it('full: This week is full, with Tell me next week (or that they are on the list)', () => {
    set(useDeliveryStore, { status: 'ready', hasAccess: true, myOrder: null, onWaitlist: false, window: win({ isOpen: false, reason: 'full', spotsLeft: 0 }) })
    let t = text(<DeliverySection />)
    expect(t).toContain('This week is full')
    expect(t).toMatch(/All\s*5\s*pilot spots are taken\./)
    expect(t).toContain('Tell me next week')
    set(useDeliveryStore, { onWaitlist: true })
    t = text(<DeliverySection />)
    expect(t).toContain('You’re on the list')
    expect(t).not.toContain('Tell me next week')
  })
  it('paused: Orders are paused; and a student with an order sees it instead', () => {
    set(useDeliveryStore, { status: 'ready', hasAccess: true, myOrder: null, window: win({ isOpen: false, reason: 'paused' }) })
    expect(text(<DeliverySection />)).toContain('Orders are paused')
    set(useDeliveryStore, { myOrder: ORDER, window: win({ isOpen: false, reason: 'full', spotsLeft: 0 }) })
    const t = text(<DeliverySection />)
    expect(t).toContain('Your order CP-0001')
    expect(t).toContain('See status')
    expect(t).not.toContain('Order this list')
    expect(t).not.toContain('This week is full')
    expect(t).not.toContain('Orders close')
  })
})
