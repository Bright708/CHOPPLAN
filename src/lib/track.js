// Anonymous usage events, sent to the Supabase "events" table (see
// supabase/migrations/20261207000000_events.sql and docs/metrics.sql).
//
// What is sent: an event name, a random device ID and a few coarse values (bands, counts, our
// recipe IDs). Never anything the student typed, no names, no numbers, no cookies. The device ID
// is a random UUID kept in localStorage; it is not linked to anything else, and if localStorage
// is unavailable events go with device_id null. No fingerprinting.
//
// track() never throws, never blocks the UI, drops events while offline, and tries again at
// most once when the network fails.

export const DEVICE_KEY = 'chopplan_device'
export const OPT_OUT_KEY = 'chopplan_no_track'
const OPEN_KEY = 'chopplan_open_sent'

const BANDS = ['<150', '150-199', '200-249', '250-299', '300+']
const SHORT_BANDS = ['<20', '20-49', '50-99', '100+']
const SLOTS = ['breakfast', 'lunch', 'dinner']

const bool = (v) => typeof v === 'boolean'
const count = (max) => (v) => Number.isInteger(v) && v >= 0 && v <= max
const oneOf = (list) => (v) => list.includes(v)

// Every event and the only props it may carry, each with a check on its value. Anything else
// is dropped before sending, so free text can never get through.
export const EVENTS = {
  app_open: { returning: bool },
  plan_made: {
    people: count(4),
    meals: (v) => typeof v === 'string' && /^B?L?D?$/.test(v) && v.length > 0,
    budget_band: oneOf(BANDS),
    cash_band: oneOf(BANDS),
    fridge: bool,
    cookers: count(3),
    avoid_count: count(50),
    have_count: count(50),
    bought_meals: count(21),
  },
  plan_over_budget: { short_by_band: oneOf(SHORT_BANDS) },
  swap_used: { slot: oneOf(SLOTS) },
  market_list_opened: { trips: count(2) },
  item_ticked: {},
  list_shared_whatsapp: {},
  list_saved_image: {},
  recipe_opened: { recipe_id: (v) => typeof v === 'string' && /^[A-Z]\d{2,3}$/.test(v) },
  plan_again_with_leftovers: { count: count(50) },
}

export function band(cedis) {
  if (cedis < 150) return '<150'
  if (cedis < 200) return '150-199'
  if (cedis < 250) return '200-249'
  if (cedis < 300) return '250-299'
  return '300+'
}

export function shortByBand(cedis) {
  if (cedis < 20) return '<20'
  if (cedis < 50) return '20-49'
  if (cedis < 100) return '50-99'
  return '100+'
}

// Keeps only the allowed keys of this event, with valid values.
export function cleanProps(name, props = {}) {
  const allowed = EVENTS[name]
  if (!allowed) return null
  const out = {}
  for (const [key, ok] of Object.entries(allowed)) {
    if (props && Object.hasOwn(props, key) && ok(props[key])) out[key] = props[key]
  }
  return out
}

const isLocalHost = (host) =>
  host === 'localhost' ||
  host === '127.0.0.1' ||
  host === '[::1]' ||
  host.endsWith('.local') ||
  /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host)

function read(storage, key) {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function write(storage, key, value) {
  try {
    storage?.setItem(key, value)
    return true
  } catch {
    return false
  }
}

// env: { url, key, vercelEnv, trackPreview, host, online, local, session, fetch, uuid, later }
export function createTracker(env) {
  let deviceId
  let returning = false

  // Not from localhost, the local network or a Vercel preview, unless VITE_TRACK_PREVIEW=1, so
  // testing stays out of the numbers. The price survey uses the same rule.
  function liveSite() {
    if (!env.url || !env.key) return false
    if (env.trackPreview) return true
    return !isLocalHost(env.host) && env.vercelEnv !== 'preview' && env.vercelEnv !== 'development'
  }

  function enabled() {
    if (read(env.local, OPT_OUT_KEY) === '1') return false
    return liveSite()
  }

  function device() {
    if (deviceId !== undefined) return deviceId
    const existing = read(env.local, DEVICE_KEY)
    if (existing) {
      returning = true
      deviceId = existing
    } else {
      const id = env.uuid?.()
      deviceId = id && write(env.local, DEVICE_KEY, id) ? id : null
    }
    return deviceId
  }

  async function send(body, tries) {
    try {
      const res = await env.fetch(`${env.url}/rest/v1/events`, {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: env.key,
          Authorization: `Bearer ${env.key}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body,
      })
      return res?.ok ?? false
    } catch {
      // network failure: one more try, a little later
      if (tries > 0) env.later(() => send(body, tries - 1), 3000)
      return false
    }
  }

  function track(name, props) {
    try {
      if (!enabled() || !EVENTS[name]) return
      if (env.online && env.online() === false) return
      const body = JSON.stringify({ device_id: device(), name, props: cleanProps(name, props) })
      send(body, 1)
    } catch {
      // never break the app for a count
    }
  }

  // Once per browser session: did this device open ChopPlan before?
  function trackOpen() {
    try {
      if (!enabled() || read(env.session, OPEN_KEY)) return
      write(env.session, OPEN_KEY, '1')
      device()
      track('app_open', { returning })
    } catch {
      // ignore
    }
  }

  return { track, trackOpen, enabled, liveSite, device }
}

function browserEnv() {
  const w = typeof window === 'undefined' ? undefined : window
  let local
  let session
  try {
    local = w?.localStorage
  } catch {
    local = undefined
  }
  try {
    session = w?.sessionStorage
  } catch {
    session = undefined
  }
  return {
    url: import.meta.env.VITE_SUPABASE_URL,
    key: import.meta.env.VITE_SUPABASE_ANON_KEY,
    vercelEnv: import.meta.env.VITE_VERCEL_ENV,
    trackPreview: import.meta.env.VITE_TRACK_PREVIEW === '1',
    host: w?.location?.hostname ?? 'localhost',
    online: () => w?.navigator?.onLine !== false,
    local,
    session,
    fetch: (...args) => w.fetch(...args),
    uuid: () => w?.crypto?.randomUUID?.(),
    later: (fn, ms) => setTimeout(fn, ms),
  }
}

const tracker = createTracker(browserEnv())
export const track = tracker.track
export const trackOpen = tracker.trackOpen
// For the price survey: the same anonymous device ID (null without localStorage), and whether
// this is the live site.
export const deviceId = () => tracker.device()
export const liveSite = () => tracker.liveSite()
export const supabaseRest = () => {
  const env = browserEnv()
  return env.url && env.key ? { url: env.url, key: env.key } : null
}

// The Welcome screen's "Don't count my visits".
export function optOut() {
  write(typeof window === 'undefined' ? undefined : window.localStorage, OPT_OUT_KEY, '1')
}
export function optedOut() {
  return read(typeof window === 'undefined' ? undefined : window.localStorage, OPT_OUT_KEY) === '1'
}
