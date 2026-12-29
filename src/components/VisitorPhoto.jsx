import { useEffect, useState } from 'react'
import { getSignedPhotoUrl } from '../services/index.js'

export default function VisitorPhoto({ path, alt = 'Visitor photo', className = 'w-16 h-16 object-cover border' }) {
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
      <div className={`${className} flex items-center justify-center text-xs`} aria-label={alt}>
        No photo
      </div>
    )
  }

  const isCurrent = state.path === path
  if (!isCurrent) {
    return (
      <div className={`${className} flex items-center justify-center text-xs`} aria-label={alt}>
        Loading...
      </div>
    )
  }

  if (state.failed || !state.url) {
    return (
      <div className={`${className} flex items-center justify-center text-xs`} aria-label={alt}>
        No photo
      </div>
    )
  }

  return <img src={state.url} alt={alt} className={className} />
}
