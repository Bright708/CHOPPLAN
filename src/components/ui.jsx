import { go } from '../router.js'

export function BackButton({ to, light = false, label = 'Back' }) {
  return (
    <a
      href={'#/' + to}
      onClick={(e) => { e.preventDefault(); go(to) }}
      aria-label={label}
      className={`flex h-11 w-11 flex-none items-center justify-center rounded-full ${light ? 'bg-white' : 'bg-fill'}`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0F4D3A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </a>
  )
}

export function PrimaryButton({ children, onClick, disabled, className = '', ...rest }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-btn w-full flex-none items-center justify-center gap-3 rounded-full bg-green text-[19px] font-bold text-white disabled:opacity-60 ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function StepHeader({ back, step }) {
  return (
    <div className="flex items-center justify-between">
      <BackButton to={back} />
      <span className="text-[15px] font-semibold">Step {step} of 3</span>
    </div>
  )
}

export function Spinner({ light = false }) {
  return (
    <span
      aria-hidden="true"
      className={`h-5 w-5 animate-spin rounded-full border-[3px] motion-reduce:animate-none ${light ? 'border-white/30 border-t-white' : 'border-fill border-t-green'}`}
    />
  )
}

// The scrolling body of a screen. On short phones the content scrolls and the main
// button stays at the end; on tall ones the button sits at the bottom like the design.
export function Screen({ children, className = '' }) {
  return <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${className}`}>{children}</div>
}
