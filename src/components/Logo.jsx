// ChopPlan logo: the name, with a plate of jollof and egg (seen from above) as the "o".
// Sized in em, so it scales with the font size of wherever it sits.

export function Plate({ size = '1em', style }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={style}>
      <circle cx="12" cy="12" r="10.3" fill="#FFFFFF" stroke="#0F4D3A" strokeWidth="2.6" />
      <circle cx="12" cy="12" r="6.2" fill="#EF4130" stroke="#0F4D3A" strokeWidth="1.6" />
      <ellipse cx="13.6" cy="10.6" rx="2.6" ry="2.1" fill="#FFFFFF" stroke="#0F4D3A" strokeWidth="1.2" />
      <circle cx="13.6" cy="10.6" r="1" fill="#FFD23F" />
    </svg>
  )
}

export default function Logo({ className = '', style }) {
  return (
    <span
      role="img"
      aria-label="chopplan"
      className={`inline-flex items-center whitespace-nowrap font-extrabold leading-none tracking-heading ${className}`}
      style={style}
    >
      <span aria-hidden="true">ch</span>
      <Plate size="0.85em" style={{ margin: '0.12em 0.04em 0', flex: 'none' }} />
      <span aria-hidden="true">pplan</span>
    </span>
  )
}
