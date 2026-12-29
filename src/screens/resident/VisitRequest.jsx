import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import SignOutButton from '../../components/SignOutButton.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
import {
  getOnShiftGuards,
  getSignedPhotoUrl,
  getVisit,
  respondToVisit,
  subscribeToVisit,
} from '../../services/index.js'

function formatHouseStatus(status, t) {
  switch (status) {
    case 'approved':
      return t('status.accepted')
    case 'rejected':
      return t('status.declined')
    case 'unexpected':
      return t('status.unexpected')
    default:
      return t('status.waitingForResponse')
  }
}

function formatDateTime(value) {
  if (!value) return ''
  try {
    return new Date(value).toLocaleString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    })
  } catch {
    return value
  }
}

export default function VisitRequest() {
  const { visitId } = useParams()
  const { user } = useAuth()
  const { t, trErr } = useLanguage()

  const [visit, setVisit] = useState(null)
  const [photoUrl, setPhotoUrl] = useState(null)
  const [photoError, setPhotoError] = useState(null)
  const [guards, setGuards] = useState([])
  const [loading, setLoading] = useState(Boolean(visitId))
  const [responding, setResponding] = useState(false)
  const [error, setError] = useState(null)
  const [feedback, setFeedback] = useState(null)

  useEffect(() => {
    if (!visitId) return undefined

    let cancelled = false
    getVisit({ visitId })
      .then(({ visit: loaded }) => {
        if (!cancelled) {
          setVisit(loaded)
          setError(loaded ? null : { fallback: 'vr.notFound' })
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError({ raw: err?.message, fallback: 'vr.errLoad' })
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    const subscription = subscribeToVisit({
      visitId,
      onUpdate: (updated) => {
        if (!cancelled) setVisit(updated)
      },
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [visitId])

  useEffect(() => {
    const photoPath = visit?.visitorPhotoPath
    if (!photoPath) return undefined

    let cancelled = false
    getSignedPhotoUrl({ path: photoPath })
      .then(({ url }) => {
        if (!cancelled) {
          setPhotoUrl(url)
          setPhotoError(null)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPhotoUrl(null)
          setPhotoError('vr.errPhoto')
        }
      })

    return () => {
      cancelled = true
    }
  }, [visit?.visitorPhotoPath])

  useEffect(() => {
    if (!user?.societyId) return undefined
    let cancelled = false
    getOnShiftGuards({ societyId: user.societyId })
      .then(({ guards: rows }) => {
        if (!cancelled) setGuards(rows || [])
      })
      .catch(() => {
        if (!cancelled) setGuards([])
      })

    return () => {
      cancelled = true
    }
  }, [user?.societyId])

  async function handleRespond(status, note = null) {
    if (!visit || !user?.houseId) return
    setResponding(true)
    setError(null)
    setFeedback(null)

    try {
      await respondToVisit({
        visitId: visit.id,
        houseId: user.houseId,
        status,
        note,
      })
      const { visit: refreshed } = await getVisit({ visitId: visit.id })
      if (refreshed) setVisit(refreshed)
      setFeedback(status)
    } catch (err) {
      setError({ raw: err?.message, fallback: 'vr.errRespond' })
    } finally {
      setResponding(false)
    }
  }

  const myHouse = (visit?.houses || []).find((h) => h.houseId === user?.houseId) || null
  const canRespond = Boolean(
    myHouse && (myHouse.status === 'pending' || visit?.gateStatus === 'waiting'),
  )

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col">
      <header className="relative overflow-hidden bg-[#0B1F3A] px-5 pt-8 pb-16 rounded-b-[2.5rem] shadow-xl shadow-[#0B1F3A]/15">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-14 h-52 w-52 rounded-full bg-[#38BDF8]/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-14 h-48 w-48 rounded-full bg-[#7DD3FC]/15 blur-2xl"
        />
        <div className="relative mx-auto w-full max-w-xl flex flex-wrap items-center gap-3.5">
          <div className="inline-flex shrink-0 items-center justify-center rounded-2xl bg-white px-3.5 py-2 shadow-md ring-2 ring-[#7DD3FC]/50">
            <img
              src="/knockin-logo.png"
              alt="Knockin"
              className="h-10 sm:h-12 w-auto max-w-[160px] object-contain"
            />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#BAE6FD] leading-tight">
            {t('vr.title')}
          </h1>
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        {loading && (
          <p className="rounded-2xl bg-white border border-[#BAE6FD] px-5 py-4 text-lg font-medium text-[#334E6F] shadow-lg shadow-[#0B1F3A]/8">
            {t('vr.loading')}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3.5 text-base sm:text-lg font-bold text-red-800 shadow-sm"
          >
            {trErr(error.raw, error.fallback)}
          </p>
        )}
        {feedback && (
          <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A]">
            {t('vr.responseSaved', { status: formatHouseStatus(feedback, t) })}
          </p>
        )}

        {!loading && visit && (
          <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-5">
            {visit.visitorPhotoPath && photoUrl ? (
              <img
                src={photoUrl}
                alt={visit.visitorName}
                className="w-48 h-48 sm:w-56 sm:h-56 object-cover rounded-3xl border-4 border-[#BAE6FD] shadow-md mx-auto"
              />
            ) : (
              <div
                role="img"
                aria-label={visit.visitorName || t('vr.noPhoto')}
                data-photo-error={photoError ? 'true' : undefined}
                className="w-48 h-48 sm:w-56 sm:h-56 rounded-3xl border-4 border-[#BAE6FD] bg-[#E0F2FE] flex items-center justify-center shadow-md mx-auto"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 64 64"
                  fill="none"
                  className="h-3/5 w-3/5 text-[#0284C7]"
                >
                  <circle cx="32" cy="22" r="11" fill="currentColor" />
                  <path d="M12 54c0-11 9-18 20-18s20 7 20 18v2H12v-2Z" fill="currentColor" />
                </svg>
              </div>
            )}

            <div className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 sm:p-5 flex flex-col gap-2 text-lg text-[#0B1F3A]">
              <p className="text-xl sm:text-2xl font-extrabold break-words">
                <strong>{t('common.name')}:</strong> {visit.visitorName}
              </p>
              <p>
                <strong>{t('common.phone')}:</strong> {visit.visitorPhone || t('common.notProvided')}
              </p>
              <p>
                <strong>{t('vr.purposeLabel')}</strong> {visit.purpose}
              </p>
              {user?.flatLabel && (
                <p>
                  <strong>{t('vr.yourFlat')}</strong> {user.flatLabel}
                </p>
              )}
              <p>
                <strong>{t('vr.requestedAt')}</strong> {formatDateTime(visit.createdAt)}
              </p>
              <p className="flex flex-wrap items-center gap-2">
                <strong>{t('vr.yourStatus')}</strong>{' '}
                {myHouse?.status === 'pending' ? (
                  <span className="inline-flex items-center rounded-full bg-red-600 px-3 py-0.5 text-sm sm:text-base font-extrabold text-white">
                    {formatHouseStatus(myHouse.status, t)}
                  </span>
                ) : (
                  <span className="font-extrabold text-[#0284C7]">
                    {myHouse ? formatHouseStatus(myHouse.status, t) : t('vr.notLinked')}
                  </span>
                )}
              </p>
              <p className="flex flex-wrap items-center gap-2">
                <strong>{t('vr.gateStatus')}</strong>{' '}
                <span
                  className={
                    visit.gateStatus === 'waiting'
                      ? 'inline-flex items-center rounded-full bg-red-600 px-3 py-0.5 text-base font-extrabold uppercase tracking-wide text-white'
                      : 'inline-flex items-center rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-0.5 text-base font-extrabold uppercase tracking-wide text-[#0B1F3A]'
                  }
                >
                  {t(`status.${visit.gateStatus}`)}
                </span>
              </p>
            </div>

            {canRespond && (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => handleRespond('approved')}
                  disabled={responding}
                  className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl sm:text-2xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('vr.accept')}
                </button>
                <button
                  type="button"
                  onClick={() => handleRespond('rejected')}
                  disabled={responding}
                  className="min-h-14 sm:min-h-16 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('vr.decline')}
                </button>
                <button
                  type="button"
                  onClick={() => handleRespond('unexpected', "Wasn't expecting this")}
                  disabled={responding}
                  className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A] px-6 py-3.5 text-lg sm:text-xl font-bold text-[#0B1F3A] hover:bg-[#F0F7FF] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#BAE6FD] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('vr.unexpected')}
                </button>
              </div>
            )}
          </section>
        )}

        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-3.5">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            {t('vr.callGuard')}
          </h2>
          {guards.length === 0 ? (
            <p className="text-base sm:text-lg font-medium text-[#334E6F]">
              {t('vr.noGuard')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {guards.map((guard) => (
                <li key={guard.guardUserId}>
                  {guard.phone ? (
                    <a
                      href={`tel:${guard.phone}`}
                      className="flex min-h-14 items-center gap-3 rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition break-words"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-6 w-6 shrink-0 text-[#0284C7]"
                      >
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z" />
                      </svg>
                      <div className="flex flex-col min-w-0 leading-snug">
                        <span className="text-base sm:text-lg font-extrabold text-[#0B1F3A] break-words">
                          {guard.name}
                        </span>
                        <span className="text-sm sm:text-base font-semibold text-[#0284C7] break-words">
                          {guard.gateName}
                        </span>
                        <span className="text-sm sm:text-base font-bold text-[#334E6F] tabular-nums">
                          {guard.phone}
                        </span>
                      </div>
                    </a>
                  ) : (
                    <span className="block rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-3 text-base sm:text-lg font-medium text-[#334E6F]">
                      {guard.name} ({guard.gateName}) — {t('common.phoneUnavailable')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-3">
          <nav>
            <Link
              to="/resident"
              className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
            >
              {t('vr.backHome')}
            </Link>
          </nav>
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
