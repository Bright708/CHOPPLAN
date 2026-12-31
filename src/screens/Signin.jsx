import { useEffect, useRef, useState } from 'react'
import { BackButton, PrimaryButton, Screen, Spinner } from '../components/ui.jsx'
import { go, signinFrom } from '../router.js'
import { useAuthStore } from '../store/useAuthStore.js'
import { CODE_LENGTH, ERROR_TEXT, NAME_MAX, RESEND_AFTER_S, cleanCode, isEmail, profileComplete } from '../auth/authText.js'

// Sign in with a 6-digit code sent by email (delivery only). Three steps: email, code, and the
// first time only, first name and phone. Then back to the screen they came from. Nothing here
// touches the weekly plan or the market list.
const FIELD = 'h-14 rounded-2xl border-2 border-line-strong bg-white px-4 text-[17px] font-normal placeholder:text-green-soft/70'

function ErrorText({ id, kind }) {
  if (!kind) return null
  return (
    <p id={id} role="alert" className="mt-2 text-[15px] font-semibold text-red-ink">
      {ERROR_TEXT[kind] || ERROR_TEXT.other}
    </p>
  )
}

export default function Signin() {
  const [from] = useState(signinFrom)
  const status = useAuthStore((s) => s.status)
  const profile = useAuthStore((s) => s.profile)
  const signedIn = status === 'signedIn'

  // Signed in and nothing left to ask: back to where they were.
  const done = signedIn && profileComplete(profile)
  useEffect(() => {
    if (done) go(from, { replace: true })
  }, [done, from])

  return (
    <Screen className="px-6 pb-8 pt-5">
      <div className="flex items-center justify-between">
        <BackButton to={from} />
      </div>
      {status === 'loading' || status === 'idle' || done ? (
        <div className="flex flex-1 items-center justify-center" role="status" aria-label="Loading">
          <Spinner />
        </div>
      ) : signedIn ? (
        <DetailsStep onDone={() => go(from, { replace: true })} />
      ) : (
        <CodeSteps />
      )}
    </Screen>
  )
}

function CodeSteps() {
  const signIn = useAuthStore((s) => s.signIn)
  const verifyCode = useAuthStore((s) => s.verifyCode)
  const sentTo = useAuthStore((s) => s.email)
  const sentAt = useAuthStore((s) => s.codeSentAt)
  const [step, setStep] = useState(sentAt ? 'code' : 'email')
  const [email, setEmail] = useState(sentTo)
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const codeRef = useRef(null)

  // The "Send a new code" countdown.
  useEffect(() => {
    if (step !== 'code') return undefined
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [step])
  const wait = sentAt ? Math.max(0, RESEND_AFTER_S - Math.floor((now - sentAt) / 1000)) : 0

  async function send(e) {
    e?.preventDefault()
    if (busy) return
    if (!isEmail(email)) return setError('email')
    setBusy(true)
    setError(null)
    const res = await signIn(email)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    setCode('')
    setNow(Date.now())
    setStep('code')
    setTimeout(() => codeRef.current?.focus(), 0)
  }

  async function check(e) {
    e.preventDefault()
    if (busy) return
    if (code.length !== CODE_LENGTH) return setError('code')
    setBusy(true)
    setError(null)
    const res = await verifyCode(code)
    setBusy(false)
    if (!res.ok) setError(res.error)
  }

  if (step === 'email') {
    return (
      <form onSubmit={send} noValidate className="flex flex-1 flex-col">
        <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">Sign in</h1>
        <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">
          We&rsquo;ll email you a {CODE_LENGTH}-digit code. No password needed.
        </p>
        <label className="mt-[26px] flex flex-col gap-2 text-[17px] font-bold">
          Your email
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (error) setError(null)
            }}
            placeholder="ama@gmail.com"
            maxLength={254}
            aria-invalid={error === 'email' || undefined}
            aria-describedby={error ? 'signin-error' : undefined}
            className={FIELD}
          />
        </label>
        <ErrorText id="signin-error" kind={error} />
        <div aria-hidden="true" className="h-7 flex-none" />
        <PrimaryButton type="submit" className="mt-auto" disabled={busy} aria-busy={busy}>
          {busy ? <Spinner light /> : null}
          Send my code
        </PrimaryButton>
      </form>
    )
  }

  return (
    <form onSubmit={check} noValidate className="flex flex-1 flex-col">
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">Check your email</h1>
      <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">
        We sent a {CODE_LENGTH}-digit code to <span className="font-semibold text-green">{sentTo}</span>. It can take a minute to arrive.
      </p>
      <label className="mt-[26px] flex flex-col gap-2 text-[17px] font-bold">
        Your code
        <input
          ref={codeRef}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={CODE_LENGTH + 8} // room for a pasted "123 456"
          value={code}
          onChange={(e) => {
            setCode(cleanCode(e.target.value))
            if (error) setError(null)
          }}
          placeholder="123456"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'code-error' : undefined}
          className={`${FIELD} text-center text-[26px] font-bold tracking-[0.3em]`}
        />
      </label>
      <ErrorText id="code-error" kind={error} />

      <div className="mt-3 flex flex-wrap items-center gap-x-4">
        {wait > 0 ? (
          <p className="min-h-11 py-3 text-[15px] text-green-soft" aria-live="off">
            Send a new code in {wait} s
          </p>
        ) : (
          <button type="button" onClick={send} disabled={busy} className="min-h-11 text-[15px] font-semibold underline underline-offset-2">
            Send a new code
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setStep('email')
            setError(null)
          }}
          className="min-h-11 text-[15px] font-semibold underline underline-offset-2"
        >
          Use a different email
        </button>
      </div>

      <div aria-hidden="true" className="h-7 flex-none" />
      <PrimaryButton type="submit" className="mt-auto" disabled={busy} aria-busy={busy}>
        {busy ? <Spinner light /> : null}
        Sign in
      </PrimaryButton>
    </form>
  )
}

// Asked once, after the first sign-in. The delivery form fills these in later.
function DetailsStep({ onDone }) {
  const profile = useAuthStore((s) => s.profile)
  const saveProfile = useAuthStore((s) => s.saveProfile)
  const [firstName, setFirstName] = useState(profile?.full_name || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function save(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    const res = await saveProfile({ firstName, phone })
    setBusy(false)
    if (res.ok) onDone()
    else setError(res.error)
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-1 flex-col">
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">You&rsquo;re signed in</h1>
      <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">
        Who should the rider ask for? We only use these for your deliveries.
      </p>
      <label className="mt-[26px] flex flex-col gap-2 text-[17px] font-bold">
        First name
        <input
          type="text"
          autoComplete="given-name"
          value={firstName}
          onChange={(e) => {
            setFirstName(e.target.value)
            if (error) setError(null)
          }}
          maxLength={NAME_MAX}
          aria-invalid={error === 'name' || undefined}
          aria-describedby={error === 'name' ? 'details-error' : undefined}
          className={FIELD}
        />
      </label>
      <label className="mt-5 flex flex-col gap-2 text-[17px] font-bold">
        Phone number
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value)
            if (error) setError(null)
          }}
          placeholder="024 123 4567"
          maxLength={20}
          aria-invalid={error === 'phone' || undefined}
          aria-describedby={error ? 'details-error' : undefined}
          className={FIELD}
        />
      </label>
      <ErrorText id="details-error" kind={error} />
      <div aria-hidden="true" className="h-7 flex-none" />
      <PrimaryButton type="submit" className="mt-auto" disabled={busy} aria-busy={busy}>
        {busy ? <Spinner light /> : null}
        Save
      </PrimaryButton>
    </form>
  )
}
