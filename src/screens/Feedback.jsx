import { useState } from 'react'
import { BackButton, Screen } from '../components/ui.jsx'
import { feedbackFrom } from '../router.js'
import { feedbackUrl, TOPICS } from '../feedback.js'

// Questions and feedback, sent from the student's own WhatsApp to ours.
export default function Feedback() {
  const [from] = useState(feedbackFrom)
  const [topic, setTopic] = useState(TOPICS[0])
  const [message, setMessage] = useState('')
  const [missing, setMissing] = useState(false)
  const ready = message.trim().length > 0

  return (
    <Screen className="px-6 pb-8 pt-5">
      <div className="flex items-center justify-between">
        <BackButton to={from} />
      </div>
      <h1 className="mt-4 text-[30px] font-extrabold leading-[1.05] tracking-heading">Questions or ideas?</h1>
      <p className="mt-2.5 text-[17px] leading-[1.4] text-green-soft">
        Ask anything about ChopPlan, or tell us what to fix. Your message opens in WhatsApp, and you send it from there.
      </p>

      <div id="topic-title" className="mt-[26px] text-[17px] font-bold">What is it about?</div>
      <div role="group" aria-labelledby="topic-title" className="mt-2.5 flex flex-wrap gap-2.5">
        {TOPICS.map((t) => {
          const on = t === topic
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => setTopic(t)}
              className={`chip flex h-12 items-center rounded-3xl border-2 px-[18px] text-[17px] font-semibold ${on ? 'border-green bg-yellow' : 'border-line-strong bg-white'}`}
            >
              {t}
            </button>
          )
        })}
      </div>

      <label className="mt-[26px] flex flex-col gap-2 text-[17px] font-bold">
        Your message
        <textarea
          value={message}
          onChange={(e) => {
            setMessage(e.target.value)
            if (missing) setMissing(false)
          }}
          rows={5}
          maxLength={1000}
          placeholder="For example: can you add more meals without beans?"
          aria-invalid={missing || undefined}
          aria-describedby={missing ? 'message-missing' : undefined}
          className="rounded-2xl border-2 border-line-strong bg-white px-4 py-3 text-[17px] font-normal leading-[1.4] placeholder:text-green-soft/70"
        />
      </label>
      {missing && (
        <p id="message-missing" role="alert" className="mt-1.5 text-[15px] font-semibold text-red-ink">
          Write your message first.
        </p>
      )}
      <p className="mt-2 text-[14px] leading-[1.4] text-green-soft">
        We&rsquo;ll see your WhatsApp name and number, so we can reply.
      </p>

      <div aria-hidden="true" className="h-7 flex-none" />
      <a
        href={ready ? feedbackUrl({ topic, message, from }) : undefined}
        target="_blank"
        rel="noopener noreferrer"
        role="button"
        aria-disabled={!ready || undefined}
        onClick={(e) => {
          if (!ready) {
            e.preventDefault()
            setMissing(true)
          }
        }}
        className={`mt-auto flex h-btn w-full flex-none items-center justify-center rounded-full bg-green text-[19px] font-bold text-white no-underline ${ready ? '' : 'opacity-60'}`}
      >
        Send on WhatsApp
      </a>
    </Screen>
  )
}
