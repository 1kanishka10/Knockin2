import { useEffect, useState } from 'react'
import { useLanguage } from '../context/languageHelpers.js'
import { getSignedPhotoUrl } from '../services/index.js'

function PersonSilhouette() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      className="h-3/5 w-3/5 text-[#0284C7]"
    >
      <circle cx="32" cy="22" r="11" fill="currentColor" />
      <path d="M12 54c0-11 9-18 20-18s20 7 20 18v2H12v-2Z" fill="currentColor" />
    </svg>
  )
}

export default function VisitorPhoto({ path, alt = 'Visitor photo', className = 'w-16 h-16 object-cover border' }) {
  const { t } = useLanguage()
  const [state, setState] = useState({ path: null, url: null, failed: false })

  useEffect(() => {
    if (!path) return undefined
    let cancelled = false

    getSignedPhotoUrl({ path })
      .then(({ url }) => {
        if (!cancelled) {
          setState({ path, url, failed: !url })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ path, url: null, failed: true })
        }
      })

    return () => {
      cancelled = true
    }
  }, [path])

  if (!path) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-[#E0F2FE] border-[#BAE6FD]`}
        role="img"
        aria-label={alt}
      >
        <PersonSilhouette />
      </div>
    )
  }

  const isCurrent = state.path === path
  if (!isCurrent) {
    return (
      <div className={`${className} flex items-center justify-center bg-[#E0F2FE] text-xs font-semibold text-[#0B1F3A]`} aria-label={alt}>
        {t('common.loading')}
      </div>
    )
  }

  if (state.failed || !state.url) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-[#E0F2FE] border-[#BAE6FD]`}
        role="img"
        aria-label={alt}
      >
        <PersonSilhouette />
      </div>
    )
  }

  return <img src={state.url} alt={alt} className={className} />
}
