import { useLanguage } from '../../context/languageHelpers.js'

export function MenuPanelIcon({ className = 'w-[22px] h-[20px]' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 22 20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <rect x="2" y="2" width="18" height="16" rx="4" />
      <path d="M7 6.5v7" />
    </svg>
  )
}

export function MicGlyph({ className = 'w-12 h-[60px]' }) {
  return (
    <svg className={className} viewBox="0 0 24 30" aria-hidden="true">
      <rect x="7" y="1" width="10" height="18" rx="5" fill="#93C5FD" />
      <path
        d="M3 13a9 9 0 0 0 18 0M12 22v6M7 28h10"
        fill="none"
        stroke="#38BDF8"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function StopGlyph({ className = 'w-11 h-11' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <rect x="5" y="5" width="14" height="14" rx="3" />
    </svg>
  )
}

export function GuardShieldIcon({ variant = 'green', className = 'w-7 h-8 shrink-0', title }) {
  const { t } = useLanguage()
  const isGreen = variant === 'green'
  const isRed = variant === 'red' || variant === 'pending' || variant === 'declined'
  const fill = isGreen ? '#16a34a' : isRed ? '#dc2626' : '#FFD700'
  const figure = isGreen ? '#effff4' : isRed ? '#fef2f2' : '#0B1F3A'
  const defaultLabel = isGreen
    ? t('gui.shieldVerified')
    : variant === 'declined'
      ? t('gui.shieldDeclined')
      : isRed
        ? t('gui.shieldPending')
        : t('gui.shieldApproved')
  const label = title || defaultLabel

  return (
    <svg className={className} viewBox="0 0 24 28" role="img" aria-label={label}>
      <title>{label}</title>
      <path fill={fill} d="M12 0 24 4v9c0 8-5 13-12 15C5 26 0 21 0 13V4z" />
      <g fill={figure}>
        <circle cx="12" cy="11" r="3.5" />
        <path d="M7.5 7.5h9L15 5H9zM6 21c0-8 12-8 12 0z" />
      </g>
    </svg>
  )
}

export function PendingStatusBadge({ declined = false, className = 'w-6 h-7 shrink-0' }) {
  const { t } = useLanguage()
  const label = declined ? t('gui.shieldDeclined') : t('gui.shieldPending')

  return (
    <GuardShieldIcon
      variant={declined ? 'declined' : 'pending'}
      className={className}
      title={label}
    />
  )
}

export function KnockinShieldMark({ className = 'w-7 h-8' }) {
  return (
    <span
      className={`relative inline-block overflow-hidden shrink-0 ${className}`}
      aria-hidden="true"
    >
      <img
        src="/knockin-logo.png"
        alt=""
        draggable="false"
        className="absolute max-w-none pointer-events-none select-none"
        style={{
          width: '55px',
          height: '48.2px',
          left: '-12.76px',
          top: '-2.26px',
        }}
      />
    </span>
  )
}

export function PhoneGlyph({ className = 'w-3.5 h-3.5 shrink-0' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z" />
    </svg>
  )
}

export function PersonGlyph({ className = 'w-5 h-5 shrink-0' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4.2 3.6-7 8-7s8 2.8 8 7v1H4v-1Z" />
    </svg>
  )
}

export function CameraGlyph({ className = 'w-5 h-5 shrink-0' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  )
}
