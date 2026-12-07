// Sending a price survey to Supabase, and the public count for the thank-you screen.
import { deviceId, liveSite, supabaseRest } from '../lib/track.js'
import { dayKey } from '../plan/carryOver.js'
import { reportRows } from './surveyMath.js'

// One survey per device per market per day (the database also refuses more than 40 rows per
// device per day).
const doneKey = (market) => `chopplan_survey_${market}`
export function doneToday(market, date = new Date()) {
  try {
    return localStorage.getItem(doneKey(market)) === dayKey(date)
  } catch {
    return false
  }
}
function markDone(market, date = new Date()) {
  try {
    localStorage.setItem(doneKey(market), dayKey(date))
  } catch {
    // no storage: the database limit still applies
  }
}

// All the lines of one survey in one request. The public key cannot read reports back, so
// nothing is asked back (return=minimal). Returns 'sent' or 'test' (localhost or a preview:
// nothing is stored, so testing stays out of the prices). Throws a message for the student.
export async function sendSurvey({ market, otherName, when, lines }) {
  const rows = reportRows({ deviceId: deviceId(), market, otherName, when, lines })
  if (!liveSite()) {
    console.info('[ChopPlan] Price survey not sent from a test site:', rows)
    markDone(market)
    return 'test'
  }
  const api = supabaseRest()
  let res
  try {
    res = await fetch(`${api.url}/rest/v1/price_reports`, {
      method: 'POST',
      headers: { apikey: api.key, Authorization: `Bearer ${api.key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(rows),
    })
  } catch {
    throw new Error("We couldn't send that. Check your connection and try again.")
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (/too many price reports/i.test(body)) throw new Error("You've sent a lot of prices today. Thank you! Try again tomorrow.")
    throw new Error("We couldn't save that. Please try again in a minute.")
  }
  markDone(market)
  return 'sent'
}

// "Prices added this week at the night market: N", from the public view price_survey_counts.
// Null when it cannot be read (then the line is left out).
export async function reportsThisWeek(market) {
  const api = supabaseRest()
  if (!api) return null
  try {
    const res = await fetch(`${api.url}/rest/v1/price_survey_counts?select=reports_this_week&market_id=eq.${encodeURIComponent(market)}`, {
      headers: { apikey: api.key, Authorization: `Bearer ${api.key}` },
    })
    if (!res.ok) return null
    const rows = await res.json()
    return Number(rows[0]?.reports_this_week ?? 0)
  } catch {
    return null
  }
}
