import { create } from 'zustand'
import { loadData } from './loadData.js'

// Recipe and price data. Not persisted: always read fresh so new Madina prices show up.
export const useData = create((set, get) => ({
  status: 'idle', // idle | loading | ready | error
  data: null,
  source: null,
  error: null,
  load: async () => {
    if (get().status === 'loading' || get().status === 'ready') return
    set({ status: 'loading', error: null })
    try {
      const { data, source } = await loadData()
      set({ status: 'ready', data, source })
    } catch (e) {
      set({ status: 'error', error: e?.message || String(e) })
    }
  },
  retry: () => {
    set({ status: 'idle' })
    return get().load()
  },
}))
