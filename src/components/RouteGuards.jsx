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
    <main className="min-h-dvh w-full bg-[#F0F7FF] p-5 flex flex-col items-center justify-center gap-4">
      <div className="w-full max-w-md rounded-3xl bg-white border border-[#BAE6FD] p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-4">
        <h1 className="text-2xl font-extrabold text-[#0B1F3A]">Knockin</h1>
        <p
          role="alert"
          className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3 text-base sm:text-lg font-bold text-red-800"
        >
          {trErr(message)}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-14 w-full rounded-2xl bg-[#0B1F3A] px-6 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] transition"
        >
          {t('common.retry')}
        </button>
      </div>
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
