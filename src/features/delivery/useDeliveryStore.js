import { create } from 'zustand'
import { authClient } from '../../lib/supabase.js'
import { useAuthStore } from '../../store/useAuthStore.js'
import { cleanPilotCode, errorKey } from './deliveryText.js'

// Delivery pilot state for the signed-in student: access, settings, and their order for the
// coming Sunday. Loaded once after sign-in, cleared on sign-out. Not saved on the phone.
const EMPTY = {
  status: 'idle', // idle | loading | ready | error
  userId: null, // who it was loaded for
  hasAccess: false,
  settings: null, // { momoNumber, momoName, deliveryFee, open, deliverySunday, spotsLeft }
  myOrder: null, // their live (not cancelled) order for settings.deliverySunday, or null
  error: null,
}

export function createDeliveryStore(getClient = authClient, auth = useAuthStore) {
  return create((set, get) => ({
    ...EMPTY,

    load: async () => {
      const client = getClient()
      const userId = auth.getState().session?.user?.id
      if (!client || !userId) return set({ ...EMPTY })
      set({ status: 'loading', userId, error: null })
      try {
        const info = await client.rpc('delivery_info')
        if (info.error) throw info.error
        const row = Array.isArray(info.data) ? info.data[0] : info.data
        if (!row) throw new Error('other')
        const settings = {
          momoNumber: row.momo_number,
          momoName: row.momo_name,
          deliveryFee: Number(row.delivery_fee),
          open: row.open,
          deliverySunday: row.delivery_sunday,
          spotsLeft: row.spots_left,
        }
        let myOrder = null
        if (row.has_access) {
          // user_id too: an admin can read everyone's orders.
          const order = await client
            .from('delivery_orders')
            .select('*')
            .eq('user_id', userId)
            .eq('delivery_sunday', row.delivery_sunday)
            .neq('status', 'cancelled')
            .maybeSingle()
          if (order.error) throw order.error
          myOrder = order.data
        }
        if (auth.getState().session?.user?.id !== userId) return // signed out meanwhile
        set({ status: 'ready', hasAccess: Boolean(row.has_access), settings, myOrder })
      } catch (e) {
        if (auth.getState().session?.user?.id !== userId) return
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

    reset: () => set({ ...EMPTY }),
  }))
}

export const useDeliveryStore = createDeliveryStore()

// Load after sign-in (once per user), clear after sign-out. Call once when the app starts.
const watched = new WeakSet()
export function watchSignIn(store = useDeliveryStore, auth = useAuthStore) {
  if (watched.has(store)) return
  watched.add(store)
  const follow = (s) => {
    const uid = s.status === 'signedIn' ? s.session?.user?.id : null
    const d = store.getState()
    if (uid && d.userId !== uid) d.load()
    else if (!uid && s.status === 'signedOut' && d.userId) d.reset()
  }
  auth.subscribe(follow)
  follow(auth.getState())
}
