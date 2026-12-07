// The nightly job (public.apply_student_prices and the price_medians view, in
// supabase/migrations/20261210000000_student_prices.sql) in JavaScript, for the tests. Keep the
// two in step.
//
// For each (market, ingredient): reports from the last 30 days, not flagged, not "other".
// Median price per base unit (percentile_cont(0.5): the middle value, or the average of the two
// middle values). Used only when at least 3 different devices reported it; never over a row
// marked 'checked by Bright'.

export const WINDOW_DAYS = 30
export const MIN_DEVICES = 3

const round2 = (n) => Math.round(n * 100) / 100

export function median(values) {
  const v = [...values].sort((a, b) => a - b)
  if (!v.length) return null
  const mid = (v.length - 1) / 2
  return (v[Math.floor(mid)] + v[Math.ceil(mid)]) / 2
}

export function priceMedians(reports, now = new Date()) {
  const since = now.getTime() - WINDOW_DAYS * 86400000
  const groups = new Map()
  for (const r of reports) {
    if (r.flagged || r.market_id === 'other' || new Date(r.created_at).getTime() < since) continue
    const key = `${r.market_id}|${r.ingredient}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }
  return [...groups.values()].map((rs) => ({
    market_id: rs[0].market_id,
    ingredient: rs[0].ingredient,
    median_price_per_base: median(rs.map((r) => Number(r.price_per_base))),
    reports: rs.length,
    devices: new Set(rs.map((r) => r.device_id).filter(Boolean)).size,
    last_report: rs.map((r) => r.created_at).sort().at(-1),
  }))
}

// Returns the prices rows (database shape) after the nightly job.
export function applyStudentPrices(priceRows, reports, now = new Date()) {
  const medians = new Map(priceMedians(reports, now).map((m) => [`${m.market_id}|${m.ingredient}`, m]))
  return priceRows.map((p) => {
    const m = medians.get(`${p.market_id}|${p.ingredient}`)
    if (!m || m.devices < MIN_DEVICES) return p
    if ((p.price_status || '').toLowerCase() === 'checked by bright') return p
    return {
      ...p,
      price: round2(m.median_price_per_base * p.amount_per_price),
      small_unit_price: round2(m.median_price_per_base * p.small_unit_amount),
      price_status: `students (${m.reports} reports)`,
      date_checked: String(m.last_report).slice(0, 10),
    }
  })
}
