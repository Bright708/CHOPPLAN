import { useData } from '../data/useData.js'

// Wraps anything that needs recipe and price data, with a loading state and a clear error state.
export default function DataGate({ children }) {
  const { status, error, retry } = useData()
  if (status === 'ready') return children
  if (status === 'error') {
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-pale">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#A4231A" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M12 7.5v6M12 16.5v.5" />
          </svg>
        </div>
        <h1 className="text-[26px] leading-tight">We couldn't load the recipes</h1>
        <p className="text-[16px] leading-snug text-green-soft">
          Check your internet connection and try again. Your answers are saved.
        </p>
        <p className="text-[13px] text-green-soft/80">{error}</p>
        <button type="button" onClick={retry} className="mt-2 h-btn w-full rounded-full bg-green text-[19px] font-bold text-white">
          Try again
        </button>
      </div>
    )
  }
  return (
    <div role="status" aria-live="polite" className="flex flex-1 flex-col items-center justify-center gap-4">
      <span className="h-10 w-10 animate-spin rounded-full border-4 border-fill border-t-green motion-reduce:animate-none" aria-hidden="true" />
      <p className="text-[17px] font-semibold">Getting this week's recipes…</p>
    </div>
  )
}
