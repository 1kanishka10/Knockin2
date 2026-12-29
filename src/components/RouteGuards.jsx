import { Navigate } from 'react-router-dom'
import { getDefaultRouteForUser, useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'

function AuthLoading() {
  const { t } = useLanguage()
  return (
    <main className="p-4">
      <p>{t('common.loadingAccount')}</p>
    </main>
  )
}

function AuthError({ message, onRetry }) {
  const { t, trErr } = useLanguage()
  return (
    <main className="p-4 flex flex-col gap-3">
      <h1>Knockin</h1>
      <p role="alert">{trErr(message)}</p>
      <button type="button" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </main>
  )
}

function useGuardState() {
  const { user, loading, error, refreshUser } = useAuth()
  return { user, loading, error, refreshUser }
}

/**
 * Login route: redirects signed-in users to their membership landing route.
 */
export function PublicOnlyRoute({ children }) {
  const { user, loading, error, refreshUser } = useGuardState()
  if (loading) return <AuthLoading />
  if (error) return <AuthError message={error} onRetry={refreshUser} />
  if (user) return <Navigate to={getDefaultRouteForUser(user)} replace />
  return children
}

/**
 * Routes accessible only to signed-in users with no membership yet.
 */
export function NoMembershipRoute({ children }) {
  const { user, loading, error, refreshUser } = useGuardState()
  if (loading) return <AuthLoading />
  if (error) return <AuthError message={error} onRetry={refreshUser} />
  if (!user) return <Navigate to="/login" replace />
  if (user.membershipStatus) return <Navigate to={getDefaultRouteForUser(user)} replace />
  return children
}

/**
 * JoinSociety route: accessible to users with no membership OR a rejected membership (re-apply).
 */
export function JoinSocietyRoute({ children }) {
  const { user, loading, error, refreshUser } = useGuardState()
  if (loading) return <AuthLoading />
  if (error) return <AuthError message={error} onRetry={refreshUser} />
  if (!user) return <Navigate to="/login" replace />
  if (user.membershipStatus && user.membershipStatus !== 'rejected') {
    return <Navigate to={getDefaultRouteForUser(user)} replace />
  }
  return children
}

/**
 * PendingApproval route: accessible only to pending or rejected members.
 */
export function PendingOrRejectedRoute({ children }) {
  const { user, loading, error, refreshUser } = useGuardState()
  if (loading) return <AuthLoading />
  if (error) return <AuthError message={error} onRetry={refreshUser} />
  if (!user) return <Navigate to="/login" replace />
  if (user.membershipStatus !== 'pending' && user.membershipStatus !== 'rejected') {
    return <Navigate to={getDefaultRouteForUser(user)} replace />
  }
  return children
}

/**
 * Approved role route: blocks unauthenticated, unapproved, and wrong-role users.
 */
export function RoleRoute({ allowedRole, children }) {
  const { user, loading, error, refreshUser } = useGuardState()
  if (loading) return <AuthLoading />
  if (error) return <AuthError message={error} onRetry={refreshUser} />
  if (!user) return <Navigate to="/login" replace />
  if (user.membershipStatus !== 'approved' || user.role !== allowedRole) {
    return <Navigate to={getDefaultRouteForUser(user)} replace />
  }
  return children
}
