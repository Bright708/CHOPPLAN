// The enamel market bowl. In "drop" mode (Welcome) every ingredient drops in once on load.
// With a budget, ingredients appear one by one as the budget passes each threshold.
export const BOWL_THRESHOLDS = [50, 80, 110, 140, 170, 210, 260, 320]

// Ingredients in drawing order (back to front), each with the threshold index that reveals it.
const PIECES = [
  { t: 7, el: <path d="M150 58C165 30 200 28 212 40C200 60 170 70 150 58z" fill="#3E9B5F" stroke="#0F4D3A" strokeWidth="4" strokeLinejoin="round" /> },
  { t: 5, el: <><path d="M62 118C70 70 130 46 178 58" fill="none" stroke="#0F4D3A" strokeWidth="28" strokeLinecap="round" /><path d="M62 118C70 70 130 46 178 58" fill="none" stroke="#FFE680" strokeWidth="20" strokeLinecap="round" /></> },
  { t: 3, el: <ellipse cx="140" cy="86" rx="17" ry="22" fill="#FFFFFF" stroke="#0F4D3A" strokeWidth="4" /> },
  { t: 6, el: <ellipse cx="190" cy="80" rx="16" ry="21" fill="#FFFFFF" stroke="#0F4D3A" strokeWidth="4" /> },
  { t: 0, el: <><circle cx="98" cy="112" r="26" fill="#EF4130" stroke="#0F4D3A" strokeWidth="4" /><path d="M89 88l9 6 8-6" fill="none" stroke="#0F4D3A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></> },
  { t: 2, el: <><circle cx="214" cy="110" r="23" fill="#B5487F" stroke="#0F4D3A" strokeWidth="4" /><path d="M214 87v-12" stroke="#0F4D3A" strokeWidth="4" strokeLinecap="round" /></> },
  { t: 1, el: <><circle cx="158" cy="112" r="28" fill="#EF4130" stroke="#0F4D3A" strokeWidth="4" /><path d="M149 86l9 6 9-6" fill="none" stroke="#0F4D3A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></> },
  { t: 4, el: <><path d="M244 98c14-4 22 8 18 20-4 10-18 12-26 6 6-6 8-16 8-26z" fill="#EF4130" stroke="#0F4D3A" strokeWidth="4" strokeLinejoin="round" /><path d="M246 98c0-6 3-10 8-12" fill="none" stroke="#0F4D3A" strokeWidth="4" strokeLinecap="round" /></> },
]

export default function Bowl({ budget = null, label, className = '', style }) {
  const drop = budget === null
  return (
    <svg viewBox="0 0 300 230" role="img" aria-label={label} className={className} style={style}>
      <ellipse cx="150" cy="122" rx="128" ry="24" fill="#DCE8E2" stroke="#0F4D3A" strokeWidth="4" />
      {PIECES.map((p, i) => {
        if (drop) {
          return <g key={i} className="drop" style={{ animationDelay: `${0.15 + i * 0.1}s` }}>{p.el}</g>
        }
        const on = budget >= BOWL_THRESHOLDS[p.t]
        return (
          <g key={i} className="ing" style={{ opacity: on ? 1 : 0, transform: on ? 'none' : 'translateY(-50px)' }}>
            {p.el}
          </g>
        )
      })}
      <path d="M20 122Q24 218 150 220Q276 218 280 122Q240 148 150 148Q60 148 20 122z" fill="#FFFFFF" stroke="#0F4D3A" strokeWidth="4" strokeLinejoin="round" />
      <circle cx="72" cy="176" r="9" fill="#EF4130" />
      <circle cx="110" cy="192" r="7" fill="#FFD23F" stroke="#0F4D3A" strokeWidth="2" />
      <circle cx="150" cy="180" r="10" fill="#EF4130" />
      <circle cx="190" cy="192" r="7" fill="#FFD23F" stroke="#0F4D3A" strokeWidth="2" />
      <circle cx="228" cy="176" r="9" fill="#EF4130" />
    </svg>
  )
}
