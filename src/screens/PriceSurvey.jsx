import { useEffect, useMemo, useRef, useState } from 'react'
import { BackButton, PrimaryButton, Screen, Spinner } from '../components/ui.jsx'
import { useData } from '../data/useData.js'
import { useStore } from '../store/useStore.js'
import { go, pricesFrom } from '../router.js'
import { DEFAULT_MARKETS, OTHER_MARKET, marketLabel, marketPhrase, marketOf } from '../data/markets.js'
import { makePriceBook } from '../plan/pricing.js'
import {
  LIMITS, TOP_ITEMS, unitsFor, amountOfUnit, pricePerBase, lineProblem, outlierCheck, plural, unitWord,
} from '../survey/surveyMath.js'
import { doneToday, sendSurvey, reportsThisWeek } from '../survey/reports.js'

// The price survey (#/prices): what students paid this week, so everyone's market list is right.
// No sign-up and no names. Only numbers and our own labels are stored (see reportRows).

const WHEN = [['today', 'Today'], ['this_week', 'This week'], ['earlier', 'Earlier']]
const num = (s) => {
  const n = Number(String(s ?? '').replace(',', '.').trim())
  return String(s ?? '').trim() === '' || !Number.isFinite(n) ? null : n
}
// "12", or "4.50" under GH¢10
const money = (n) => (n >= 10 ? String(Math.round(n)) : (Math.round(n * 100) / 100).toFixed(2))

const chip = (on) =>
  `chip flex h-12 items-center rounded-3xl border-2 px-[18px] text-[17px] font-semibold ${on ? 'border-green bg-yellow' : 'border-line-strong bg-white'}`

export default function PriceSurvey() {
  const [from] = useState(pricesFrom)
  const { status, data, load } = useData()
  useEffect(() => {
    load()
  }, [load])
  const plannedAt = useStore((s) => s.inputs.market)
  const markets = data?.markets ?? DEFAULT_MARKETS

  const [step, setStep] = useState('start') // start | items | old | thanks
  const [market, setMarket] = useState(plannedAt || markets[0].id)
  const [otherName, setOtherName] = useState('')
  const [when, setWhen] = useState(null)
  const [startError, setStartError] = useState(null)
  const [sentAs, setSentAs] = useState(null)
  const [count, setCount] = useState(null)

  const sentMarket = market === OTHER_MARKET ? null : marketOf(data, market)

  function next() {
    if (!when) return setStartError('When did you buy it?')
    if (when === 'earlier') return setStep('old')
    if (market === OTHER_MARKET && !otherName.trim()) return setStartError('Where did you buy it?')
    if (doneToday(market)) return setStartError(`You already sent prices for ${market === OTHER_MARKET ? 'that market' : marketPhrase(sentMarket)} today. Thank you! Come back tomorrow.`)
    setStartError(null)
    setStep('items')
  }

  useEffect(() => {
    if (step !== 'thanks' || !sentMarket) return
    let alive = true
    reportsThisWeek(sentMarket.id).then((n) => alive && setCount(n))
    return () => {
      alive = false
    }
  }, [step, sentMarket])

  useEffect(() => {
    document.getElementById('main')?.scrollTo?.(0, 0)
  }, [step])

  if (step === 'old') {
    return (
      <Screen className="px-6 pb-8 pt-5">
        <BackButton to={from} />
        <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">Thanks!</h1>
        <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">We only use prices from the last 7 days. Come back after your next shopping trip.</p>
        <PrimaryButton className="mt-auto" onClick={() => go(from)}>Back to ChopPlan</PrimaryButton>
      </Screen>
    )
  }

  if (step === 'thanks') {
    const link = `${window.location.origin}/#/prices`
    const share = `https://wa.me/?text=${encodeURIComponent(`What did you pay for food this week? Tell ChopPlan and make everyone's market list more accurate. Takes 2 minutes, no names. ${link}`)}`
    return (
      <Screen className="px-6 pb-8 pt-5">
        <BackButton to={from} />
        <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">Thank you!</h1>
        <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">You just helped make ChopPlan more accurate.</p>
        {sentAs === 'test' && <p className="mt-3 text-[15px] text-green-soft">This is a test site, so nothing was saved.</p>}
        {sentMarket && count !== null && (
          <p className="mt-6 rounded-2xl bg-fill p-4 text-[17px] font-bold">
            Prices added this week at {marketPhrase(sentMarket)}: <span className="tabular-nums">{count}</span>
          </p>
        )}
        <div className="mt-auto flex flex-col gap-3 pt-8">
          <a
            href={share}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-btn w-full items-center justify-center rounded-full bg-green text-[19px] font-bold text-white no-underline"
          >
            Share with a friend
          </a>
          <button type="button" onClick={() => go(from)} className="min-h-11 text-[15px] font-semibold text-green underline underline-offset-2">
            Back to ChopPlan
          </button>
        </div>
      </Screen>
    )
  }

  if (step === 'items') {
    if (status !== 'ready') {
      return (
        <Screen className="items-center justify-center px-6">
          {status === 'error' ? (
            <p className="text-center text-[17px]">We couldn&rsquo;t load the food list. Check your connection and try again.</p>
          ) : (
            <Spinner />
          )}
        </Screen>
      )
    }
    return (
      <Items
        data={data}
        market={market}
        otherName={otherName}
        when={when}
        onBack={() => setStep('start')}
        onSent={(how) => {
          setSentAs(how)
          setStep('thanks')
        }}
      />
    )
  }

  return (
    <Screen className="px-6 pb-8 pt-5">
      <BackButton to={from} />
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">What did you pay?</h1>
      <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">
        Tell us what you paid for food this week. We use it to make everyone&rsquo;s market list more accurate. Takes 2 minutes, no names.
      </p>

      <div id="where-title" className="mt-[26px] text-[17px] font-bold">Where did you buy?</div>
      <div role="group" aria-labelledby="where-title" className="mt-2.5 flex flex-wrap gap-2.5">
        {[...markets.map((m) => [m.id, marketLabel(m)]), [OTHER_MARKET, 'Other']].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={market === id} onClick={() => { setMarket(id); setStartError(null) }} className={chip(market === id)}>
            {label}
          </button>
        ))}
      </div>
      {market === OTHER_MARKET && (
        <label className="mt-3 flex flex-col gap-2 text-[15px] font-semibold">
          Which market?
          <input
            value={otherName}
            onChange={(e) => setOtherName(e.target.value)}
            maxLength={LIMITS.otherNameMax}
            autoComplete="off"
            placeholder="For example: Okponglo"
            className="h-[54px] rounded-2xl border-2 border-line-strong bg-white px-4 text-[17px] font-normal placeholder:text-green-soft/70"
          />
        </label>
      )}

      <div id="when-title" className="mt-[26px] text-[17px] font-bold">When?</div>
      <div role="group" aria-labelledby="when-title" className="mt-2.5 flex flex-wrap gap-2.5">
        {WHEN.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={when === id} onClick={() => { setWhen(id); setStartError(null) }} className={chip(when === id)}>
            {label}
          </button>
        ))}
      </div>

      {startError && (
        <p role="alert" className="mt-4 text-[15px] font-semibold text-red-ink">
          {startError}
        </p>
      )}
      <div aria-hidden="true" className="h-7 flex-none" />
      <PrimaryButton className="mt-auto" onClick={next}>
        Next
      </PrimaryButton>
    </Screen>
  )
}

const emptyLine = () => ({ quantity: '', unitIndex: 0, pieces: '', price: '', confirmed: false, check: null, problem: null })

function Items({ data, market, otherName, when, onBack, onSent }) {
  // what others paid: the market's current price (the students' median once there are enough)
  const priceOf = useMemo(() => makePriceBook(data.prices, market === OTHER_MARKET ? marketOf(data).id : market), [data, market])
  const madinaRow = useMemo(() => new Map(data.prices.filter((p) => p.marketId === 'madina').map((p) => [p.ingredient, p])), [data])
  const all = useMemo(() => {
    const names = [...new Set(data.prices.map((p) => p.ingredient))]
    const top = TOP_ITEMS.filter((n) => names.includes(n))
    const rest = names.filter((n) => !top.includes(n)).sort((a, b) => a.localeCompare(b))
    const withUnits = (n) => ({ name: n, units: unitsFor(n, data.units, madinaRow.get(n)) })
    return { top: top.map(withUnits), rest: rest.map(withUnits).filter((i) => i.units.length) }
  }, [data, madinaRow])

  const [lines, setLines] = useState({})
  const [more, setMore] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const cardRefs = useRef({})

  const line = (name) => lines[name] ?? emptyLine()
  const update = (name, patch) =>
    setLines((ls) => ({ ...ls, [name]: { ...(ls[name] ?? emptyLine()), confirmed: false, check: null, problem: null, ...patch } }))
  const touched = (l) => String(l.quantity).trim() !== '' || String(l.price).trim() !== '' || String(l.pieces).trim() !== ''
  const items = [...all.top, ...all.rest]
  const filled = items.filter((i) => touched(line(i.name)))

  async function send() {
    setError(null)
    if (!filled.length) return setError('Fill in at least one price first.')
    if (filled.length > LIMITS.maxLines) return setError(`That's a lot! Up to ${LIMITS.maxLines} prices at a time, please.`)
    const next = { ...lines }
    const out = []
    let first = null
    for (const item of filled) {
      const l = line(item.name)
      const unit = item.units[l.unitIndex] ?? item.units[0]
      const q = num(l.quantity)
      const price = num(l.price)
      const pieces = num(l.pieces)
      const problem = lineProblem({ quantity: q, price, unit, pieces })
      if (problem) {
        next[item.name] = { ...l, problem }
        first ??= item.name
        continue
      }
      const ppb = pricePerBase({ quantity: q, price, unit, units: item.units, pieces })
      const info = priceOf(item.name)
      const check = l.confirmed ? null : outlierCheck(ppb, info?.unitPrice, q * amountOfUnit(unit, item.units, pieces))
      if (check) {
        next[item.name] = { ...l, check }
        first ??= item.name
        continue
      }
      out.push({ ingredient: item.name, unit, quantity: q, pieces, price, ppb, flagged: l.confirmed })
    }
    setLines(next)
    if (first) {
      if (all.rest.some((i) => i.name === first)) setMore(true)
      setTimeout(() => cardRefs.current[first]?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50)
      return
    }
    setSending(true)
    try {
      onSent(await sendSurvey({ market, otherName, when, lines: out }))
    } catch (e) {
      setError(e.message)
      setSending(false)
    }
  }

  const card = (item) => (
    <PriceCard
      key={item.name}
      item={item}
      line={line(item.name)}
      update={(patch) => update(item.name, patch)}
      cardRef={(el) => (cardRefs.current[item.name] = el)}
    />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Screen className="px-6 pb-6 pt-5">
        <div className="flex items-center justify-between">
          <button type="button" onClick={onBack} aria-label="Back" className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-fill">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0F4D3A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <span className="text-[15px] font-semibold text-green-soft">
            {market === OTHER_MARKET ? otherName.trim() : marketLabel(marketOf(data, market))}
          </span>
        </div>
        <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">What did you buy?</h1>
        <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">Fill in what you remember. Skip the rest.</p>

        <div className="mt-5 flex flex-col gap-3">{all.top.map(card)}</div>
        {more ? (
          <div className="mt-3 flex flex-col gap-3">{all.rest.map(card)}</div>
        ) : (
          <button
            type="button"
            onClick={() => setMore(true)}
            className="mt-4 flex h-12 items-center justify-center rounded-3xl border-2 border-line-strong bg-white text-[17px] font-semibold"
          >
            More items
          </button>
        )}
      </Screen>
      {error && <p role="alert" className="flex-none px-6 pb-1 text-[15px] font-semibold text-red-ink">{error}</p>}
      <div className="flex-none border-t border-line px-6 pb-7 pt-3">
        <PrimaryButton onClick={send} disabled={sending}>
          {sending ? <><Spinner light /> Sending…</> : filled.length ? `Send ${filled.length} ${filled.length === 1 ? 'price' : 'prices'}` : 'Send prices'}
        </PrimaryButton>
      </div>
    </div>
  )
}

const box = 'h-12 rounded-xl border-2 border-line-strong bg-white text-center text-[19px] font-bold tabular-nums'

function PriceCard({ item, line, update, cardRef }) {
  const unit = item.units[line.unitIndex] ?? item.units[0]
  const id = item.name.replace(/\W+/g, '-').toLowerCase()
  const priceRef = useRef(null)
  const q = num(line.quantity)
  return (
    <section ref={cardRef} aria-labelledby={`${id}-name`} className="rounded-2xl border-2 border-line bg-white p-4">
      <h2 id={`${id}-name`} className="text-[18px] font-extrabold">{item.name}</h2>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-2.5 text-[17px]">
        <span>I bought</span>
        <input
          aria-label={`How many, ${item.name}`}
          inputMode="decimal"
          autoComplete="off"
          value={line.quantity}
          onChange={(e) => update({ quantity: e.target.value })}
          placeholder="0"
          className={`${box} w-[64px]`}
        />
        <select
          aria-label={`Unit, ${item.name}`}
          value={line.unitIndex}
          onChange={(e) => update({ unitIndex: Number(e.target.value) })}
          className="h-12 max-w-[170px] rounded-xl border-2 border-line-strong bg-white px-2 text-[17px] font-semibold"
        >
          {item.units.map((u, i) => (
            <option key={u.label} value={i}>
              {unitWord(u.label, q ?? 2)}
            </option>
          ))}
        </select>
        <span>for</span>
        <span className="flex items-center gap-1">
          <span className="font-bold">GH¢</span>
          <input
            ref={priceRef}
            aria-label={`Price in cedis, ${item.name}`}
            inputMode="decimal"
            autoComplete="off"
            value={line.price}
            onChange={(e) => update({ price: e.target.value })}
            placeholder="0"
            className={`${box} w-[84px]`}
          />
        </span>
      </div>

      {unit?.piecesOf && (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-[16px]">
          About how many {plural(unit.piecesOf)} in the {unit.label.replace(/^(small|big) /, '')}?
          <input
            inputMode="decimal"
            autoComplete="off"
            value={line.pieces}
            onChange={(e) => update({ pieces: e.target.value })}
            placeholder="0"
            className={`${box} w-[64px]`}
          />
        </label>
      )}

      {line.problem && (
        <p role="alert" className="mt-2.5 text-[15px] font-semibold text-red-ink">
          {line.problem}
        </p>
      )}
      {line.check && (
        <div role="alert" className="mt-3 rounded-2xl bg-yellow-pale p-3.5 text-[16px] leading-[1.4] text-yellow-ink">
          That&rsquo;s a lot {line.check.direction} than others paid (about GH¢{money(line.check.expected)}). Is GH¢{money(num(line.price))} right?
          <div className="mt-2.5 grid gap-2">
            <button
              type="button"
              onClick={() => update({ ...line, confirmed: true, check: null, problem: null })}
              className="h-11 rounded-full bg-green px-3 text-[15px] font-bold text-white"
            >
              Yes, that&rsquo;s right
            </button>
            <button
              type="button"
              onClick={() => {
                update({ check: null })
                priceRef.current?.focus()
              }}
              className="h-11 rounded-full border-2 border-line-strong bg-white px-3 text-[15px] font-bold text-green"
            >
              Fix it
            </button>
          </div>
        </div>
      )}
      {line.confirmed && <p className="mt-2 text-[14px] text-green-soft">Thanks, we&rsquo;ll keep GH¢{money(num(line.price))}.</p>}
    </section>
  )
}
