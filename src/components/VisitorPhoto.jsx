import { useEffect, useState } from 'react'
import { useLanguage } from '../context/languageHelpers.js'
import { getSignedPhotoUrl } from '../services/index.js'
import DefaultAvatar from './DefaultAvatar.jsx'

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
    return <DefaultAvatar alt={alt} className={className} />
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
    return <DefaultAvatar alt={alt} className={className} />
  }

  return (
    <img
      src={state.url}
      alt={alt}
      className={className}
      onError={() => setState({ path, url: null, failed: true })}
    />
  )
}
