import { describe, it, expect, vi } from 'vitest'
import { createTracker, cleanProps, EVENTS, band, shortByBand, DEVICE_KEY, OPT_OUT_KEY } from './track.js'
import { planProps } from './planEvents.js'

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m }
}

function setup(over = {}) {
  const sent = []
  const env = {
    url: 'https://example.supabase.co',
    key: 'sb_publishable_test',
    vercelEnv: 'production',
    trackPreview: false,
    host: 'chopplan-six.vercel.app',
    online: () => true,
    local: memoryStorage(),
    session: memoryStorage(),
    fetch: vi.fn(async (url, init) => {
      sent.push({ url, init, body: JSON.parse(init.body) })
      return { ok: true }
    }),
    uuid: () => '11111111-2222-4333-8444-555555555555',
    later: (fn) => fn(),
    ...over,
  }
  return { env, sent, tracker: createTracker(env) }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('track()', () => {
  it('sends name, device id and props, asking for nothing back', async () => {
    const { tracker, sent } = setup()
    tracker.track('swap_used', { slot: 'lunch' })
    await flush()
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('https://example.supabase.co/rest/v1/events')
    expect(sent[0].init.headers.Prefer).toBe('return=minimal')
    expect(sent[0].body).toEqual({ device_id: '11111111-2222-4333-8444-555555555555', name: 'swap_used', props: { slot: 'lunch' } })
  })

  it('never sends text the student typed, or keys an event does not allow', async () => {
    const typed = 'my name is Ama, 0244123456, no okra please'
    const { tracker, sent } = setup()
    tracker.track('plan_made', { people: 1, meals: 'BLD', other: typed, name: typed, budget_band: typed })
    tracker.track('recipe_opened', { recipe_id: typed })
    tracker.track('swap_used', { slot: typed })
    tracker.track('item_ticked', { note: typed })
    await flush()
    for (const s of sent) {
      expect(JSON.stringify(s.body)).not.toContain('Ama')
      expect(Object.keys(s.body.props).every((k) => k in EVENTS[s.body.name])).toBe(true)
    }
    expect(sent.map((s) => s.body.props)).toEqual([{ people: 1, meals: 'BLD' }, {}, {}, {}])
  })

  it('props only ever has the allowed keys for each event', () => {
    const junk = { anything: 'x', text: 'hello', other: 'typed', '__proto__': 1 }
    for (const name of Object.keys(EVENTS)) {
      const keys = Object.keys(cleanProps(name, junk))
      expect(keys.every((k) => k in EVENTS[name])).toBe(true)
    }
    expect(cleanProps('not_an_event', {})).toBeNull()
  })

  it('plan_made props from a real plan shape pass the allow-list unchanged', () => {
    const plan = {
      budget: 220,
      total: 219.03,
      inputs: {
        people: 2,
        meals: { breakfast: false, lunch: true, dinner: true },
        cooking: { gas: true, riceCooker: true, electric: false, fridge: true },
        avoid: ['Fish', 'Okra'],
        other: 'no snails, my number is 0244123456',
        have: ['Rice'],
      },
      days: [{ meals: { lunch: { kind: 'bought' }, dinner: { kind: 'cooked' } } }, { meals: { lunch: { kind: 'bought' } } }],
    }
    const props = planProps(plan)
    expect(props).toEqual({
      people: 2, meals: 'LD', budget_band: '200-249', cash_band: '200-249', fridge: true,
      cookers: 2, avoid_count: 2, have_count: 1, bought_meals: 2,
    })
    expect(cleanProps('plan_made', props)).toEqual(props)
    expect(JSON.stringify(props)).not.toContain('0244')
  })

  it('does nothing when opted out', async () => {
    const { tracker, sent } = setup({ local: memoryStorage({ [OPT_OUT_KEY]: '1' }) })
    tracker.track('app_open', { returning: false })
    tracker.trackOpen()
    await flush()
    expect(sent).toHaveLength(0)
  })

  it('does nothing on localhost, the local network or a Vercel preview', async () => {
    for (const over of [{ host: 'localhost' }, { host: '127.0.0.1' }, { host: '192.168.1.5' }, { vercelEnv: 'preview', host: 'chopplan-abc123-me.vercel.app' }]) {
      const { tracker, sent } = setup(over)
      tracker.track('item_ticked')
      await flush()
      expect(sent).toHaveLength(0)
    }
  })

  it('sends on a preview or localhost when VITE_TRACK_PREVIEW=1', async () => {
    const { tracker, sent } = setup({ vercelEnv: 'preview', host: 'localhost', trackPreview: true })
    tracker.track('item_ticked')
    await flush()
    expect(sent).toHaveLength(1)
  })

  it('a failed network call does not throw, and is tried once more only', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const { tracker } = setup({ fetch })
    expect(() => tracker.track('item_ticked')).not.toThrow()
    await flush()
    await flush()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('a server error does not throw or retry', async () => {
    const fetch = vi.fn(async () => ({ ok: false, status: 401 }))
    const { tracker } = setup({ fetch })
    expect(() => tracker.track('item_ticked')).not.toThrow()
    await flush()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('drops events while offline', async () => {
    const { tracker, sent } = setup({ online: () => false })
    tracker.track('item_ticked')
    await flush()
    expect(sent).toHaveLength(0)
  })

  it('sends device_id null when localStorage is unavailable', async () => {
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    const { tracker, sent } = setup({ local: broken })
    tracker.track('item_ticked')
    await flush()
    expect(sent[0].body.device_id).toBeNull()
  })

  it('app_open goes once per session and says whether the device was seen before', async () => {
    const local = memoryStorage()
    const session = memoryStorage()
    const first = setup({ local, session })
    first.tracker.trackOpen()
    first.tracker.trackOpen()
    await flush()
    expect(first.sent.map((s) => s.body.props)).toEqual([{ returning: false }])
    expect(local.map.get(DEVICE_KEY)).toBe('11111111-2222-4333-8444-555555555555')

    const next = setup({ local, session: memoryStorage() }) // a new visit, same phone
    next.tracker.trackOpen()
    await flush()
    expect(next.sent.map((s) => s.body.props)).toEqual([{ returning: true }])
  })

  it('bands', () => {
    expect([149.99, 150, 199, 200, 249.5, 250, 299, 300, 600].map(band)).toEqual(
      ['<150', '150-199', '150-199', '200-249', '200-249', '250-299', '250-299', '300+', '300+'])
    expect([0.5, 20, 49, 50, 99, 100].map(shortByBand)).toEqual(['<20', '20-49', '20-49', '50-99', '50-99', '100+'])
  })
})
