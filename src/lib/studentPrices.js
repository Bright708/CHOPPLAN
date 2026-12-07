// The nightly job (public.apply_student_prices and the price_medians view, in
// supabase/migrations/20261213000000_student_prices_v2.sql) in JavaScript, for the tests. Keep
// the two in step.
//
// For each (market, ingredient): reports from the last 30 days, not flagged, not "Other". Medians
// as percentile_cont(0.5): the middle value, or the average of the two middle values. Used only
// when at least 3 different devices reported it; never over a row marked 'checked by Bright'.
//   heap items:  price_per_buy_unit = median heap price, per_buy_unit = median pieces (whole)
//   the rest:    price_per_buy_unit = median price per piece

export const WINDOW_DAYS = 30
export const MIN_DEVICES = 3

const round2 = (n) => Math.round(n * 100) / 100

export function median(values) {
  const v = [...values].sort((a, b) => a - b)
  if (!v.length) return null
  const mid = (v.length - 1) / 2
  return (v[Math.floor(mid)] + v[Math.ceil(mid)]) / 2
}

// ingredients: the ingredients table rows (to know which are heaps).
export function priceMedians(reports, ingredients, now = new Date()) {
  const heap = new Map(ingredients.map((i) => [i.name, i.buy_one !== i.cook_one]))
  const since = now.getTime() - WINDOW_DAYS * 86400000
  const groups = new Map()
  for (const r of reports) {
    if (r.flagged || !r.market_id || new Date(r.created_at).getTime() < since || !heap.has(r.ingredient)) continue
    const key = `${r.market_id}|${r.ingredient}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }
  return [...groups.values()].map((rs) => {
    const isHeap = heap.get(rs[0].ingredient)
    return {
      market_id: rs[0].market_id,
      ingredient: rs[0].ingredient,
      is_heap: isHeap,
      median_price_per_piece: median(rs.map((r) => r.total_ghs / r.count)),
      median_count: isHeap ? median(rs.map((r) => r.count)) : null,
      median_heap_price: isHeap ? median(rs.map((r) => r.total_ghs)) : null,
      reports: rs.length,
      devices: new Set(rs.map((r) => r.device_id).filter(Boolean)).size,
      last_report: rs.map((r) => r.created_at).sort().at(-1),
    }
  })
}

// Returns the prices rows (database shape) after the nightly job.
export function applyStudentPrices(priceRows, reports, ingredients, now = new Date()) {
  const medians = new Map(priceMedians(reports, ingredients, now).map((m) => [`${m.market_id}|${m.ingredient}`, m]))
  return priceRows.map((p) => {
    const m = medians.get(`${p.market_id}|${p.ingredient}`)
    if (!m || m.devices < MIN_DEVICES) return p
    if ((p.status || '').toLowerCase() === 'checked by bright') return p
    return {
      ...p,
      price_per_buy_unit: round2(m.is_heap ? m.median_heap_price : m.median_price_per_piece),
      per_buy_unit: m.is_heap ? Math.max(1, Math.round(m.median_count)) : p.per_buy_unit,
      status: 'students',
      source: `${m.reports} reports`,
      checked_on: String(m.last_report).slice(0, 10),
    }
  })
}
