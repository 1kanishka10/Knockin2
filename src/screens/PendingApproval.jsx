import { useState } from 'react'
import { Link } from 'react-router-dom'
import SignOutButton from '../components/SignOutButton.jsx'
import { useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'

export default function PendingApproval() {
  const { user, refreshUser } = useAuth()
  const { t, trErr } = useLanguage()
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)

  const isRejected = user?.membershipStatus === 'rejected'

  async function handleRefresh() {
    setRefreshing(true)
    setError(null)
    try {
      await refreshUser()
    } catch (err) {
      setError(err?.message || 'Could not refresh status.')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col sm:items-center sm:justify-center sm:px-6 sm:py-10">
      <div className="w-full flex-1 flex flex-col sm:flex-none sm:max-w-md sm:rounded-[2rem] sm:overflow-hidden sm:bg-white sm:shadow-2xl sm:shadow-[#0B1F3A]/15 sm:border sm:border-[#BAE6FD]">
        <header className="relative overflow-hidden bg-[#0B1F3A] px-6 pt-12 pb-16 sm:pt-10 sm:pb-10 text-center rounded-b-[2.5rem] sm:rounded-b-none">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#38BDF8]/20 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-12 h-44 w-44 rounded-full bg-[#7DD3FC]/15 blur-2xl"
          />

          <div className="relative flex flex-col items-center gap-4">
            <div className="inline-flex items-center justify-center rounded-3xl bg-white px-6 py-4 shadow-lg ring-4 ring-[#7DD3FC]/40">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-16 sm:h-20 w-auto max-w-[240px] object-contain"
              />
            </div>
            <h1 className="text-lg sm:text-xl font-semibold text-[#BAE6FD]">
              {isRejected ? t('pa.titleRejected') : t('pa.titlePending')}
            </h1>
          </div>
        </header>

        <section className="relative -mt-8 mx-4 mb-8 flex-1 sm:flex-none sm:mx-0 sm:mt-0 sm:mb-0 rounded-[2rem] sm:rounded-none bg-white px-6 py-8 shadow-xl shadow-[#0B1F3A]/10 sm:shadow-none border border-[#BAE6FD] sm:border-0 flex flex-col gap-5">
          {isRejected ? (
            <p className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-4 text-lg font-bold text-[#0B1F3A]">
              {t('pa.rejectedMsg')}
            </p>
          ) : (
            <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-4 text-lg font-bold text-[#0B1F3A]">
              {t('pa.pendingMsg')}
            </p>
          )}

          {(user?.role || user?.membershipNote) && (
            <div className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-3.5 flex flex-col gap-2 text-base sm:text-lg text-[#0B1F3A]">
              {user?.role && (
                <p>
                  <span className="font-semibold text-[#334E6F]">{t('pa.requestedRole')} </span>
                  <strong>{t(`role.${user.role}`)}</strong>
                </p>
              )}
              {user?.membershipNote && (
                <p>
                  <span className="font-semibold text-[#334E6F]">{t('pa.noteFromSecretary')} </span>
                  <strong>{user.membershipNote}</strong>
                </p>
              )}
            </div>
          )}

          {isRejected && (
            <nav>
              <Link
                to="/join-society"
                className="flex min-h-16 w-full items-center justify-center rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] transition text-center"
              >
                {t('pa.applyAgain')}
              </Link>
            </nav>
          )}

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="min-h-16 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-4 text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {refreshing ? t('pa.checkingStatus') : t('pa.refreshStatus')}
          </button>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A]"
            >
              {trErr(error, 'pa.errRefresh')}
            </p>
          )}

          <div className="pt-1 [&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
            <SignOutButton />
          </div>
        </section>
      </div>
    </main>
  )
}
