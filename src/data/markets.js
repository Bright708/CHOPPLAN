// Where a student shops. Each market has its own prices (prices.market_id) and its own trip
// days for students without a fridge (markets.fresh_trip_days).
//
// Trip days are ISO weekdays, 1 = Monday ... 7 = Sunday. The first one is the trip that also buys
// the dry food for the whole week; each trip covers fresh food until the next one.

export const DEFAULT_MARKET = 'night_market'
// Prices are first collected here. A market with no row of its own for an ingredient uses this
// market's row, marked as an estimate (the same as the "copied from Madina" rows in the database).
export const REFERENCE_MARKET = 'madina'

const ISO_DAYS = { monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 7 }

// Used until the markets table is there (and in tests): the same rows as data/markets.csv.
export const DEFAULT_MARKETS = [
  { id: 'night_market', name: 'Night market', shortName: 'night market', sort: 1, freshTripDays: [6, 2, 4] },
  { id: 'madina', name: 'Madina market', shortName: 'Madina', sort: 2, freshTripDays: [6, 3] },
]

// markets.csv -> markets table.
export function csvToMarkets(rows) {
  return rows.map((r) => ({
    id: r['ID'],
    name: r['Name'],
    short_name: r['Short name'],
    sort: Number(r['Sort']) || 0,
    fresh_trip_days: (r['Fresh trip days'] || '')
      .split(',')
      .map((d) => ISO_DAYS[d.trim().toLowerCase()])
      .filter(Boolean),
  }))
}

// "other" is only for price reports from somewhere else: never a market to plan for.
export const OTHER_MARKET = 'other'

export function marketsFromDb(rows) {
  const real = (rows || []).filter((m) => m.id !== OTHER_MARKET)
  if (!real.length) return DEFAULT_MARKETS
  return real
    .map((m) => ({
      id: m.id,
      name: m.name,
      shortName: m.short_name,
      sort: Number(m.sort) || 0,
      freshTripDays: (m.fresh_trip_days?.length ? m.fresh_trip_days : [6, 3]).map(Number),
    }))
    .sort((a, b) => a.sort - b.sort)
}

// The chosen market, or the default one, or the first one there is.
export function marketOf(data, id) {
  const markets = data?.markets?.length ? data.markets : DEFAULT_MARKETS
  return markets.find((m) => m.id === id) || markets.find((m) => m.id === DEFAULT_MARKET) || markets[0]
}

// The market's name on a button: "Night market", "Madina".
export const marketLabel = (m) => (m.shortName ? m.shortName[0].toUpperCase() + m.shortName.slice(1) : m.name)

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven']
// "three trips": how many trips a student without a fridge makes at this market.
export const tripCountWords = (m) => {
  const n = new Set(m?.freshTripDays ?? [6, 3]).size
  return n === 1 ? 'one trip' : `${NUMBER_WORDS[n] ?? n} trips`
}

// Inside a sentence: "the night market", "Madina" (a short name in lower case takes "the").
export const marketPhrase = (m) => (/^[a-z]/.test(m?.shortName ?? "") ? `the ${m.shortName}` : m?.shortName ?? "the market")
