import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

/**
 * Compute the canonical landing route for a user based on real membership state.
 */
export function getDefaultRouteForUser(user) {
  if (!user) return '/login'
  if (!user.membershipStatus) return '/create-or-join'
  if (user.membershipStatus === 'pending' || user.membershipStatus === 'rejected') {
    return '/pending-approval'
  }
  if (user.role === 'secretary') return '/secretary/join-requests'
  if (user.role === 'guard') return '/guard'
  if (user.role === 'resident') return '/resident'
  return '/create-or-join'
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.')
  }
  return ctx
}
