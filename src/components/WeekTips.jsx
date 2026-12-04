// One-time card on the first Week visit: the three things people miss.
export default function WeekTips({ hasLeftovers, swaps, onDismiss }) {
  function dismiss() {
    onDismiss()
    // The card disappears; move focus somewhere sensible instead of losing it.
    document.querySelector('[role=tab][aria-selected=true]')?.focus()
  }

  return (
    <section aria-labelledby="week-tips-title" className="mx-6 mt-4 flex-none rounded-[20px] bg-yellow-pale p-4">
      <div className="flex items-start justify-between gap-3">
        <h2 id="week-tips-title" className="pt-2.5 text-[19px] font-extrabold">How your week works</h2>
        <button type="button" onClick={dismiss} className="h-11 flex-none rounded-full bg-green px-5 text-[16px] font-bold text-white">
          Got it
        </button>
      </div>
      <ul className="mt-1.5 flex flex-col gap-1.5 text-[15px] leading-[1.35]">
        {hasLeftovers && (
          <li>
            <span className="mr-1 inline-flex h-6 items-center rounded-xl bg-white px-2 text-[13px] font-bold text-yellow-ink">
              Cook extra for tomorrow
            </span>
            means cook double. Half is tomorrow&rsquo;s lunch.
          </li>
        )}
        <li>Tap a meal for its recipe.</li>
        <li>
          {swaps} free swap{swaps === 1 ? '' : 's'} a week. Save {swaps === 1 ? 'it' : 'them'} for meals you really don&rsquo;t want.
        </li>
      </ul>
    </section>
  )
}
