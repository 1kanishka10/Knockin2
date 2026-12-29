import { useCallback, useEffect, useState } from 'react'
import { getCurrentUser, signOut as signOutService } from '../services/index.js'
import { AuthContext } from './authHelpers.js'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refreshUser = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await getCurrentUser()
      setUser(result.user)
      return result.user
    } catch (err) {
      setError(err?.message || 'Failed to load account.')
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const signOutUser = useCallback(async () => {
    setError(null)
    await signOutService()
    setUser(null)
  }, [])

  useEffect(() => {
    let cancelled = false
    getCurrentUser()
      .then((result) => {
        if (!cancelled) {
          setUser(result.user)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || 'Failed to load account.')
          setUser(null)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <AuthContext.Provider value={{ user, setUser, loading, error, refreshUser, signOutUser }}>
      {children}
    </AuthContext.Provider>
  )
}
