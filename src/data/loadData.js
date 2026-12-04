import { createClient } from '@supabase/supabase-js'
import { fromDb } from './normalize.js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabaseConfigured = Boolean(url && anonKey)

async function fromSupabase() {
  const db = createClient(url, anonKey, { auth: { persistSession: false } })
  const [recipes, ingredients, prices] = await Promise.all([
    db.from('recipes').select('*').neq('status', 'Drop it'),
    db.from('recipe_ingredients').select('*'),
    db.from('prices').select('*'),
  ])
  const failed = [recipes, ingredients, prices].find((r) => r.error)
  if (failed) throw new Error(failed.error.message)
  if (!recipes.data.length) throw new Error('The recipe table is empty. Run npm run seed.')
  return { recipes: recipes.data, ingredients: ingredients.data, prices: prices.data }
}

// Returns { data, source }. source is 'supabase' or 'local-csv' (dev only).
export async function loadData() {
  if (supabaseConfigured) return { data: fromDb(await fromSupabase()), source: 'supabase' }
  if (import.meta.env.DEV) {
    const { devRows } = await import('./devData.js')
    return { data: fromDb(devRows), source: 'local-csv' }
  }
  throw new Error('ChopPlan is not connected to its recipe list yet.')
}
