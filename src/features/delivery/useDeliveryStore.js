import { create } from 'zustand'
import { authClient } from '../../lib/supabase.js'
import { useAuthStore } from '../../store/useAuthStore.js'
import { cleanPilotCode, errorKey, ORDER_ERRORS } from './deliveryText.js'
import { forgetDetails } from './orderDetails.js'

// Delivery pilot state for the signed-in student: access, settings, the ordering window, and
// their order for that window's Sunday. Loaded once after sign-in, cleared on sign-out, and
// checked again when they come back to the app. Not saved on the phone.
const EMPTY = {
  status: 'idle', // idle | loading | ready | error
  userId: null, // who it was loaded for
  loadedAt: 0,
  hasAccess: false,
  settings: null, // { momoNumber, momoName, deliveryFee, feeWaived }
  // From delivery_window(), the server's clock: never worked out on the phone.
  window: null, // { isOpen, reason, deliverySunday, spotsLeft, spotsTotal, opensAt, closesAt }
  myOrder: null, // their live (not cancelled) order for window.deliverySunday, or null
  onWaitlist: false, // asked to hear about the week after window.deliverySunday
  error: null,
}

const first = (data) => (Array.isArray(data) ? data[0] : data)

export function createDeliveryStore(getClient = authClient, auth = useAuthStore) {
  return create((set, get) => ({
    ...EMPTY,

    // quiet: check again without hiding what is on screen while it loads.
    load: async ({ quiet = false } = {}) => {
      const client = getClient()
      const userId = auth.getState().session?.user?.id
      if (!client || !userId) return set({ ...EMPTY })
      if (!quiet || get().userId !== userId || get().status !== 'ready') {
        set({ status: 'loading', userId, error: null })
      }
      const stillMe = () => auth.getState().session?.user?.id === userId
      try {
        const [info, win] = await Promise.all([client.rpc('delivery_info'), client.rpc('delivery_window')])
        if (info.error) throw info.error
        if (win.error) throw win.error
        const row = first(info.data)
        const w = first(win.data)
        if (!row || !w) throw new Error('other')
        const settings = {
          momoNumber: row.momo_number,
          momoName: row.momo_name,
          deliveryFee: Number(row.delivery_fee),
          feeWaived: Boolean(row.fee_waived), // no order of theirs delivered yet
        }
        const orderWindow = {
          isOpen: Boolean(w.is_open),
          reason: w.reason,
          deliverySunday: w.delivery_sunday,
          spotsLeft: w.spots_left,
          spotsTotal: w.spots_total,
          opensAt: w.opens_at,
          closesAt: w.closes_at,
        }
        let myOrder = null
        let onWaitlist = false
        if (row.has_access) {
          // user_id too: an admin can read everyone's rows.
          const [order, wait] = await Promise.all([
            client
              .from('delivery_orders')
              .select('*')
              .eq('user_id', userId)
              .eq('delivery_sunday', w.delivery_sunday)
              .neq('status', 'cancelled')
              .maybeSingle(),
            client
              .from('delivery_waitlist')
              .select('week')
              .eq('user_id', userId)
              .gt('week', w.delivery_sunday)
              .limit(1),
          ])
          if (order.error) throw order.error
          if (wait.error) throw wait.error
          myOrder = order.data
          onWaitlist = (wait.data || []).length > 0
        }
        if (!stillMe()) return // signed out meanwhile
        set({
          status: 'ready',
          loadedAt: Date.now(),
          hasAccess: Boolean(row.has_access),
          settings,
          window: orderWindow,
          myOrder,
          onWaitlist,
          error: null,
        })
      } catch (e) {
        if (!stillMe()) return
        // A quiet check that fails keeps the last good answer on screen.
        if (quiet && get().status === 'ready') return
        set({ status: 'error', error: errorKey(e) })
      }
    },

    // The "Pilot code" card. Returns { ok: true } or { ok: false, error } (a key of CODE_ERRORS).
    redeem: async (typed) => {
      const code = cleanPilotCode(typed)
      if (!code) return { ok: false, error: 'empty' }
      const client = getClient()
      if (!client) return { ok: false, error: 'other' }
      try {
        const { error } = await client.rpc('redeem_pilot_code', { code })
        if (error) {
          const key = errorKey(error)
          return { ok: false, error: ['invalid_code', 'code_full', 'offline'].includes(key) ? key : 'other' }
        }
      } catch {
        return { ok: false, error: 'offline' }
      }
      await get().load()
      return { ok: true }
    },

    // "Tell me next week" on the full card. Returns { ok } or { ok: false, error }.
    joinWaitlist: async () => {
      const client = getClient()
      if (!client) return { ok: false, error: 'other' }
      try {
        const { error } = await client.rpc('join_delivery_waitlist')
        if (error) return { ok: false, error: errorKey(error) === 'offline' ? 'offline' : 'other' }
      } catch {
        return { ok: false, error: 'offline' }
      }
      set({ onWaitlist: true })
      return { ok: true }
    },

    // "Continue to payment". lines: orderLines(); details: checkDetails().value.
    // Returns { ok: true, order } or { ok: false, error } (a key of ORDER_ERRORS).
    placeOrder: async (lines, { hall, room, phone, slot }) => {
      const client = getClient()
      if (!client) return { ok: false, error: 'other' }
      try {
        const { data, error } = await client.rpc('place_delivery_order', { items: lines, hall, room, phone, slot })
        if (error) {
          const key = errorKey(error)
          return { ok: false, error: key in ORDER_ERRORS ? key : 'other' }
        }
        const order = first(data)
        if (!order?.id) return { ok: false, error: 'other' }
        set({ myOrder: order })
        // Spots left changed: check the window again, without hiding the screen.
        get().load({ quiet: true })
        return { ok: true, order }
      } catch {
        return { ok: false, error: 'offline' }
      }
    },

    // One of their own orders by id (for the pay and status pages). Returns the order or null.
    loadOrder: async (id) => {
      const mine = get().myOrder
      if (mine?.id === id) return mine
      const client = getClient()
      const userId = auth.getState().session?.user?.id
      if (!client || !userId || !id) return null
      const { data, error } = await client.from('delivery_orders').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
      return error ? null : data
    },

    reset: () => set({ ...EMPTY }),
  }))
}

export const useDeliveryStore = createDeliveryStore()

// Check again when the student comes back to the app after a while, so a card left open
// on Thursday night shows the window opening on Friday.
export const RECHECK_AFTER_MS = 60 * 1000

// Load after sign-in (once per user), clear after sign-out. Call once when the app starts.
const watched = new WeakSet()
export function watchSignIn(store = useDeliveryStore, auth = useAuthStore, doc = globalThis.document) {
  if (watched.has(store)) return
  watched.add(store)
  const follow = (s) => {
    const uid = s.status === 'signedIn' ? s.session?.user?.id : null
    const d = store.getState()
    if (uid && d.userId !== uid) d.load()
    else if (!uid && s.status === 'signedOut' && d.userId) {
      d.reset()
      forgetDetails() // their hall, room and phone stay off a shared phone
    }
  }
  auth.subscribe(follow)
  follow(auth.getState())

  doc?.addEventListener?.('visibilitychange', () => {
    if (doc.visibilityState !== 'visible') return
    const d = store.getState()
    if (d.status === 'ready' && Date.now() - d.loadedAt > RECHECK_AFTER_MS) d.load({ quiet: true })
  })
}
