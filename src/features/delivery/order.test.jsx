// Delivery pilot: the order flow (review page, items, details, placing the order).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderToString } from 'react-dom/server'
import { create } from 'zustand'
import { createDeliveryStore, useDeliveryStore } from './useDeliveryStore.js'
import { ORDER_ERRORS, localPhone, money, orderPhone } from './deliveryText.js'
import { deliveryItems, foodTotal, orderLines } from './orderItems.js'
import { DETAILS_KEY, checkDetails, forgetDetails, rememberDetails, startingDetails } from './orderDetails.js'
import { HALLS, OTHER } from './halls.ts'
import { parseHash } from '../../router.js'
import { useAuthStore } from '../../store/useAuthStore.js'
import { useStore } from '../../store/useStore.js'
import { useData } from '../../data/useData.js'
import { generatePlan } from '../../plan/generatePlan.js'
import { loadSheetData, baseInputs } from '../../plan/testData.js'
import ReviewOrder from './ReviewOrder.jsx'

const data = loadSheetData({ checked: true })
const plan = generatePlan(baseInputs(), data, 'a')

describe('what a delivery carries', () => {
  const items = deliveryItems(plan, data)

  it('the whole week, every trip, one line per food, no day buys', () => {
    const names = items.map((i) => i.name)
    expect(new Set(names).size).toBe(names.length)
    expect(new Set(names)).toEqual(new Set(plan.shoppingList.map((i) => i.ingredient)))
    for (const b of plan.dayBuys) {
      if (!plan.shoppingList.some((i) => i.ingredient === b.ingredient)) expect(names).not.toContain(b.ingredient)
    }
    const listTotal = plan.shoppingList.reduce((s, i) => s + i.cost, 0)
    expect(foodTotal(items)).toBeCloseTo(listTotal, 2)
  })

  it('food on two trips is said once, for the whole amount', () => {
    const counts = new Map()
    for (const i of plan.shoppingList) counts.set(i.ingredient, (counts.get(i.ingredient) || 0) + 1)
    const twice = [...counts].filter(([, n]) => n > 1).map(([name]) => name)
    expect(twice.length).toBeGreaterThan(0) // this plan buys fresh food on more than one trip
    for (const name of twice) {
      const line = items.find((i) => i.name === name)
      const bought = plan.shoppingList.filter((i) => i.ingredient === name)
      expect(line.quantity).toBe(bought.reduce((s, i) => s + i.count, 0))
      expect(line.unit.startsWith(`${line.quantity} `)).toBe(true)
      expect(line.unit).not.toContain('+')
    }
  })

  it('unticked lines leave the total but are still sent, marked not included', () => {
    const off = { [items[0].key]: true }
    expect(foodTotal(items, off)).toBeCloseTo(foodTotal(items) - items[0].est_price, 2)
    const lines = orderLines(items, off)
    expect(lines).toHaveLength(items.length)
    expect(lines[0]).toEqual({ name: items[0].name, unit: items[0].unit, quantity: items[0].quantity, est_price: items[0].est_price, included: false })
    expect(lines.slice(1).every((l) => l.included)).toBe(true)
  })

  it('no plan, nothing to carry', () => {
    expect(deliveryItems(null, data)).toEqual([])
  })
})

describe('delivery details', () => {
  it('phone numbers: 10 digits starting with 0, saved as +233', () => {
    expect(orderPhone('024 123 4567')).toBe('+233241234567')
    expect(orderPhone('0241234567')).toBe('+233241234567')
    expect(orderPhone('233241234567')).toBe('+233241234567')
    expect(orderPhone('+233 24 123 4567')).toBe('+233241234567')
    expect(orderPhone('24123456')).toBeNull()
    expect(orderPhone('1241234567')).toBeNull()
    expect(localPhone('+233241234567')).toBe('024 123 4567')
  })

  it('checks every field, and Other takes the typed name', () => {
    const ok = checkDetails({ hall: HALLS[0], hallOther: '', room: ' Block C,  214 ', phone: '024 123 4567', slot: '3-6' })
    expect(ok).toEqual({ ok: true, value: { hall: HALLS[0], room: 'Block C, 214', phone: '+233241234567', slot: '3-6' } })
    const other = checkDetails({ hall: OTHER, hallOther: '  Bani  Hostel ', room: '12', phone: '0241234567', slot: '12-3' })
    expect(other.value.hall).toBe('Bani Hostel')
    expect(checkDetails({ hall: '', hallOther: '', room: '', phone: '12', slot: '' }).errors).toEqual({ hall: 'hall', room: 'room', phone: 'phone', slot: 'slot' })
    expect(checkDetails({ hall: OTHER, hallOther: ' ', room: '1', phone: '0241234567', slot: '12-3' }).errors).toEqual({ hallOther: 'hallOther' })
  })

  describe('remembered on this phone', () => {
    const mem = new Map()
    const fake = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }
    afterEach(() => {
      vi.unstubAllGlobals()
      mem.clear()
    })

    it('hall, room and phone come back next time; the phone from their profile until then', () => {
      vi.stubGlobal('localStorage', fake)
      expect(startingDetails('0241234567')).toEqual({ hall: '', hallOther: '', room: '', phone: '024 123 4567', slot: '12-3' })
      rememberDetails({ hall: 'Volta Hall', room: 'B12', phone: '+233201112222' })
      expect(JSON.parse(mem.get(DETAILS_KEY))).toEqual({ hall: 'Volta Hall', room: 'B12', phone: '+233201112222' })
      expect(startingDetails('0241234567')).toMatchObject({ hall: 'Volta Hall', room: 'B12', phone: '020 111 2222' })
      rememberDetails({ hall: 'Bani Hostel Annex', room: '3', phone: '+233201112222' })
      expect(startingDetails()).toMatchObject({ hall: OTHER, hallOther: 'Bani Hostel Annex' })
      forgetDetails()
      expect(mem.has(DETAILS_KEY)).toBe(false)
    })
  })
})

describe('placing the order', () => {
  const SESSION = { user: { id: 'u1' } }
  const auth = () => create(() => ({ status: 'signedIn', session: SESSION }))
  const details = { hall: 'Volta Hall', room: 'B12', phone: '+233241234567', slot: '12-3' }
  const lines = [{ name: 'Rice', unit: '4 cups of rice', quantity: 4, est_price: 14.8, included: true }]
  const clientWith = (result) => ({ rpc: vi.fn(async (name) => (name === 'place_delivery_order' ? result : { data: null, error: { message: 'other' } })) })

  it('sends the lines and details, and remembers the order', async () => {
    const order = { id: 'o9', order_code: 'CP-0009', status: 'awaiting_payment' }
    const client = clientWith({ data: order, error: null })
    const store = createDeliveryStore(() => client, auth())
    expect(await store.getState().placeOrder(lines, details)).toEqual({ ok: true, order })
    expect(client.rpc).toHaveBeenCalledWith('place_delivery_order', { items: lines, ...details })
    expect(store.getState().myOrder).toEqual(order)
  })

  it('each error from the function is a plain sentence', async () => {
    for (const key of ['closed', 'full', 'already_ordered', 'bad_items', 'bad_details', 'no_access', 'not_signed_in']) {
      const store = createDeliveryStore(() => clientWith({ data: null, error: { message: key } }), auth())
      const res = await store.getState().placeOrder(lines, details)
      expect(res).toEqual({ ok: false, error: key })
      expect(ORDER_ERRORS[key]).toMatch(/^[A-Z].*\.$/)
    }
    const odd = createDeliveryStore(() => clientWith({ data: null, error: { message: 'duplicate key value violates…' } }), auth())
    expect(await odd.getState().placeOrder(lines, details)).toEqual({ ok: false, error: 'other' })
    const offline = createDeliveryStore(() => ({ rpc: async () => { throw new TypeError('Failed to fetch') } }), auth())
    expect(await offline.getState().placeOrder(lines, details)).toEqual({ ok: false, error: 'offline' })
  })
})

describe('the review page', () => {
  const set = (store, patch) => {
    store.setState(patch)
    Object.assign(store.getInitialState(), patch)
  }
  const text = (el) => renderToString(el).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const WINDOW = { isOpen: true, reason: 'open', deliverySunday: '2027-01-03', spotsLeft: 2, spotsTotal: 5 }

  function setup(settings) {
    set(useData, { status: 'ready', data, source: 'local-csv' })
    set(useStore, { plan, checked: {} })
    set(useAuthStore, { status: 'signedIn', session: { user: { id: 'u1' } }, profile: null })
    set(useDeliveryStore, { status: 'ready', hasAccess: true, window: WINDOW, myOrder: null, settings })
  }

  it('lists every item ticked, the details, and the total; first order free', () => {
    setup({ deliveryFee: 10, feeWaived: true })
    const items = deliveryItems(plan, data)
    const t = text(<ReviewOrder />)
    expect(t).toContain('Review your order')
    expect(t).toContain('Untick anything you already have at home.')
    for (const i of items) expect(t).toContain(i.unit)
    expect(t).toContain('Where should we bring it?')
    expect(t).toContain('Hall or hostel')
    expect(t).toContain(OTHER)
    expect(t).toContain('Room / block')
    expect(t).toContain('Sunday delivery time')
    expect(t).toMatch(/12 – 3 pm.*3 – 6 pm/)
    expect(t).toContain(`Food (${items.length} items)`)
    expect(t).toMatch(/GH¢10\s*Free, first order/)
    expect(t).toMatch(new RegExp(`You pay\\s*${money(foodTotal(items)).replace('.', '\\.')}`))
    expect(t).toContain('Market prices move. If we spend less, we send your change back on MoMo. If something costs more, we message you before buying it.')
    expect(t).toContain('Continue to payment')
    const html = renderToString(<ReviewOrder />)
    expect((html.match(/type="checkbox"/g) || []).length).toBe(items.length)
    expect((html.match(/checked=""/g) || []).length).toBe(items.length + 1) // every item, and 12 – 3 pm
  })

  it('after a first delivery, the fee is added', () => {
    setup({ deliveryFee: 10, feeWaived: false })
    const items = deliveryItems(plan, data)
    const t = text(<ReviewOrder />)
    expect(t).not.toContain('Free, first order')
    expect(t).toMatch(new RegExp(`You pay\\s*${money(foodTotal(items) + 10).replace('.', '\\.')}`))
  })
})

describe('order addresses', () => {
  it('#/delivery/pay/<id> is the pay screen for that order', () => {
    expect(parseHash('#/delivery/order')).toEqual({ screen: 'delivery/order', id: '' })
    expect(parseHash('#/delivery/pay/5f0c7a2e-1b2c-4d5e-8f90-123456789abc')).toEqual({ screen: 'delivery/pay', id: '5f0c7a2e-1b2c-4d5e-8f90-123456789abc' })
    expect(parseHash('#/delivery/status/abc')).toEqual({ screen: 'delivery/status', id: 'abc' })
    expect(parseHash('#/market/abc')).toEqual({ screen: 'welcome', id: '' })
    expect(parseHash('#/delivery/pay/a b')).toEqual({ screen: 'welcome', id: '' })
    expect(parseHash('#/market')).toEqual({ screen: 'market', id: '' })
  })
})
