import { useCallback, useEffect, useState } from 'react'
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
import {
  formatDateTime,
  formatHouseStatus,
  getGateStatusBadgeClass,
  getHouseStatusBadgeClass,
} from '../../utils/residentFormat.js'

const PHOTO_REFRESH_MS = 45 * 60 * 1000 // Refresh signed URL before 60-min expiry

export default function VisitRequest() {
  const { visitId } = useParams()
  const { user } = useAuth()
  const { lang, t, trErr } = useLanguage()

  const [visit, setVisit] = useState(null)
  const [photoState, setPhotoState] = useState({ path: null, url: null, failed: false })
  const [photoRetryTick, setPhotoRetryTick] = useState(0)

  const [guards, setGuards] = useState([])
  const [guardsError, setGuardsError] = useState(false)
  const [guardsLoading, setGuardsLoading] = useState(Boolean(user?.societyId))

  const [loading, setLoading] = useState(Boolean(visitId))
  const [responding, setResponding] = useState(false)
  const [noteInput, setNoteInput] = useState('')
  const [pendingConfirm, setPendingConfirm] = useState(null)
  const [error, setError] = useState(visitId ? null : { fallback: 'vr.missingId' })
  const [feedback, setFeedback] = useState(null)

  const userSocietyId = user?.societyId || null
  const userHouseId = user?.houseId || null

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
        if (!cancelled) setLoading(false)
      })

    const subscription = subscribeToVisit({
      visitId,
      onUpdate: (updated) => {
        if (cancelled) return
        setVisit(updated)
        setPendingConfirm(null)
        // Clear feedback banner if household status or gate status moved on via another device/guard
        setFeedback((prev) => {
          if (!prev) return null
          const updatedHouse = (updated?.houses || []).find((h) => h.houseId === userHouseId)
          if (updatedHouse && updatedHouse.status !== prev) return null
          if (updated?.gateStatus && updated.gateStatus !== 'waiting') return null
          return prev
        })
      },
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [visitId, userHouseId])

  const photoPath = visit?.visitorPhotoPath || null
  useEffect(() => {
    if (!photoPath) return undefined

    let cancelled = false
    const loadSignedPhoto = () => {
      getSignedPhotoUrl({ path: photoPath })
        .then(({ url }) => {
          if (!cancelled) {
            setPhotoState({ path: photoPath, url: url || null, failed: !url })
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPhotoState({ path: photoPath, url: null, failed: true })
          }
        })
    }

    loadSignedPhoto()
    const timer = window.setInterval(loadSignedPhoto, PHOTO_REFRESH_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [photoPath, photoRetryTick])

  const loadGuards = useCallback(async () => {
    if (!userSocietyId) {
      setGuardsLoading(false)
      return
    }
    setGuardsLoading(true)
    try {
      const { guards: rows } = await getOnShiftGuards({ societyId: userSocietyId })
      setGuards(rows || [])
      setGuardsError(false)
    } catch {
      setGuards([])
      setGuardsError(true)
    } finally {
      setGuardsLoading(false)
    }
  }, [userSocietyId])

  useEffect(() => {
    if (!userSocietyId) return undefined
    let cancelled = false
    getOnShiftGuards({ societyId: userSocietyId })
      .then(({ guards: rows }) => {
        if (!cancelled) {
          setGuards(rows || [])
          setGuardsError(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGuards([])
          setGuardsError(true)
        }
      })
      .finally(() => {
        if (!cancelled) setGuardsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [userSocietyId])

  const isGeneral = visit?.visitType === 'general'
  const myHouse = (visit?.houses || []).find((h) => h.houseId === user?.houseId) || null
  // Only allow responding while the visitor is still waiting at the gate
  const canRespond = Boolean(!isGeneral && myHouse && visit?.gateStatus === 'waiting')

  async function submitResponse(status) {
    if (!visit || !user?.houseId) return
    setResponding(true)
    setError(null)
    setFeedback(null)
    setPendingConfirm(null)

    const trimmedNote = noteInput.trim()
    const noteToSend =
      trimmedNote || (status === 'unexpected' ? t('vr.unexpectedDefaultNote') : null)

    try {
      await respondToVisit({
        visitId: visit.id,
        houseId: user.houseId,
        status,
        note: noteToSend,
      })
      const { visit: refreshed } = await getVisit({ visitId: visit.id })
      if (refreshed) setVisit(refreshed)
      setFeedback(status)
      setNoteInput('')
    } catch (err) {
      setError({ raw: err?.message, fallback: 'vr.errRespond' })
    } finally {
      setResponding(false)
    }
  }

  function handleActionClick(status) {
    if (!canRespond || responding) return
    // Ask confirmation before changing a previously submitted response
    if (myHouse && myHouse.status !== 'pending' && myHouse.status !== status) {
      setPendingConfirm(status)
      return
    }
    submitResponse(status)
  }

  const showPhoto = Boolean(photoPath && photoState.path === photoPath && photoState.url && !photoState.failed)
  const photoFailed = Boolean(photoPath && photoState.path === photoPath && photoState.failed)

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col">
      <header className="relative overflow-hidden bg-[#0B1F3A] px-4 pt-3.5 pb-12 rounded-b-[2rem] shadow-lg shadow-[#0B1F3A]/15">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-14 -right-12 h-44 w-44 rounded-full bg-[#38BDF8]/20 blur-2xl"
        />
        <div className="relative flex items-center gap-2.5 pr-28 min-h-9">
          <Link
            to="/resident"
            aria-label={t('common.back')}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 border border-white/25 text-white hover:bg-white/25 active:scale-[0.97] transition"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
          <h1 className="text-lg font-extrabold text-[#BAE6FD] leading-tight truncate">
            {t('vr.title')}
          </h1>
        </div>
      </header>

      <div className="relative -mt-6 px-3.5 pb-8 flex flex-col gap-3.5">
        {loading && (
          <p className="rounded-2xl bg-white border border-[#BAE6FD] px-4 py-6 text-sm font-medium text-[#334E6F] text-center shadow-sm">
            {t('vr.loading')}
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-red-50 border border-red-400 px-4 py-3 text-sm font-bold text-red-800 shadow-sm"
          >
            {trErr(error.raw, error.fallback)}
          </div>
        )}

        {feedback && (
          <p
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-emerald-50 border border-emerald-300 px-4 py-2.5 text-sm font-bold text-emerald-900"
          >
            {t('vr.responseSaved', { status: formatHouseStatus(feedback, t) })}
          </p>
        )}

        {!loading && visit && (
          <section className="rounded-2xl bg-white border border-[#BAE6FD] p-4 shadow-md shadow-[#0B1F3A]/8 flex flex-col gap-3.5">
            {/* Compact hero row so actions stay above the fold on mobile */}
            <div className="flex items-start gap-3.5">
              <div className="flex flex-col items-center gap-1 shrink-0">
                {showPhoto ? (
                  <img
                    src={photoState.url}
                    alt={visit.visitorName}
                    onError={() => setPhotoState({ path: photoPath, url: null, failed: true })}
                    className="w-24 h-24 object-cover rounded-2xl border-2 border-[#BAE6FD] shadow-sm"
                  />
                ) : (
                  <div
                    role="img"
                    aria-label={visit.visitorName || t('vr.noPhoto')}
                    className="w-24 h-24 rounded-2xl border-2 border-[#BAE6FD] bg-[#E0F2FE] flex items-center justify-center shrink-0"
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
                {photoFailed && (
                  <button
                    type="button"
                    onClick={() => setPhotoRetryTick((n) => n + 1)}
                    className="text-[11px] font-bold text-[#0284C7] underline"
                  >
                    {t('vr.photoRetry')}
                  </button>
                )}
              </div>

              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <h2 className="text-lg font-extrabold text-[#0B1F3A] leading-tight break-words">
                  {visit.visitorName}
                </h2>
                <p className="text-sm font-semibold text-[#334E6F] break-words">
                  {visit.purpose}
                </p>

                {visit.visitorPhone ? (
                  <a
                    href={`tel:${visit.visitorPhone}`}
                    className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#F0F7FF] border border-[#BAE6FD] px-2.5 py-1 text-xs font-bold text-[#0B1F3A] hover:bg-[#E0F2FE] transition tabular-nums"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-[#0284C7]">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z" />
                    </svg>
                    {visit.visitorPhone}
                  </a>
                ) : (
                  <span className="text-xs font-medium text-[#334E6F]">
                    {t('common.phone')}: {t('common.notProvided')}
                  </span>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {isGeneral ? (
                    <span className="inline-flex items-center rounded-full bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                      {t('rh.generalVisitor')}
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${getHouseStatusBadgeClass(myHouse?.status)}`}
                    >
                      {myHouse ? formatHouseStatus(myHouse.status, t) : t('vr.notLinked')}
                    </span>
                  )}

                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${getGateStatusBadgeClass(visit.gateStatus)}`}
                  >
                    {t(`status.${visit.gateStatus}`)}
                  </span>
                </div>
              </div>
            </div>

            {photoFailed && (
              <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
                {t('vr.errPhoto')}
              </p>
            )}

            {isGeneral && (
              <p className="rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2.5 text-xs font-semibold text-indigo-900">
                {t('vr.generalInfo')}
              </p>
            )}

            {/* Response controls when waiting at the gate */}
            {canRespond && (
              <div className="flex flex-col gap-2.5 pt-1 border-t border-[#E0F2FE]">
                <div>
                  <label
                    htmlFor="resident-note"
                    className="block text-xs font-bold text-[#334E6F] mb-1"
                  >
                    {t('vr.noteLabel')}
                  </label>
                  <input
                    id="resident-note"
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={t('vr.notePlaceholder')}
                    maxLength={200}
                    disabled={responding}
                    className="w-full rounded-xl border border-[#BAE6FD] bg-[#F8FBFF] px-3 py-2 text-sm text-[#0B1F3A] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#7DD3FC]"
                  />
                </div>

                {pendingConfirm && (
                  <div
                    role="alertdialog"
                    aria-label={t('vr.changeConfirmTitle')}
                    className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex flex-col gap-2"
                  >
                    <p className="text-xs font-extrabold text-amber-900">
                      {t('vr.changeConfirmTitle')}
                    </p>
                    <p className="text-xs font-medium text-amber-900">
                      {t('vr.changeConfirmBody', {
                        current: formatHouseStatus(myHouse?.status, t),
                        next: formatHouseStatus(pendingConfirm, t),
                      })}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingConfirm(null)}
                        disabled={responding}
                        className="flex-1 min-h-10 rounded-xl bg-white border border-slate-300 px-3 py-1.5 text-xs font-bold text-[#0B1F3A]"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => submitResponse(pendingConfirm)}
                        disabled={responding}
                        className="flex-1 min-h-10 rounded-xl bg-[#0B1F3A] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        {t('vr.confirmChange')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleActionClick('approved')}
                    disabled={responding}
                    className="min-h-12 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.98] transition disabled:opacity-50"
                  >
                    {t('vr.accept')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleActionClick('rejected')}
                    disabled={responding}
                    className="min-h-12 rounded-xl bg-red-600 px-3 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-red-700 active:scale-[0.98] transition disabled:opacity-50"
                  >
                    {t('vr.decline')}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleActionClick('unexpected')}
                  disabled={responding}
                  className="min-h-11 w-full rounded-xl bg-amber-50 border border-amber-400 px-3 py-2 text-sm font-bold text-amber-900 hover:bg-amber-100 active:scale-[0.99] transition disabled:opacity-50"
                >
                  {t('vr.unexpected')}
                </button>
              </div>
            )}

            {!isGeneral && myHouse && visit.gateStatus !== 'waiting' && (
              <p className="rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3 py-2 text-xs font-semibold text-[#334E6F]">
                {t('vr.closedNotice', { status: t(`status.${visit.gateStatus}`) })}
              </p>
            )}

            {/* Structured visit metadata */}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-[#F8FBFF] border border-[#E0F2FE] p-3 text-xs">
              {user?.flatLabel && (
                <div>
                  <dt className="font-semibold text-[#334E6F]">{t('vr.yourFlat')}</dt>
                  <dd className="font-bold text-[#0B1F3A]">{user.flatLabel}</dd>
                </div>
              )}
              <div>
                <dt className="font-semibold text-[#334E6F]">{t('vr.requestedAt')}</dt>
                <dd className="font-bold text-[#0B1F3A]">{formatDateTime(visit.createdAt, lang)}</dd>
              </div>
              {visit.company && (
                <div>
                  <dt className="font-semibold text-[#334E6F]">{t('vr.companyLabel')}</dt>
                  <dd className="font-bold text-[#0B1F3A] break-words">{visit.company}</dd>
                </div>
              )}
              {visit.vehicleNumber && (
                <div>
                  <dt className="font-semibold text-[#334E6F]">{t('vr.vehicleLabel')}</dt>
                  <dd className="font-bold text-[#0B1F3A] break-words">{visit.vehicleNumber}</dd>
                </div>
              )}
              {visit.inAt && (
                <div>
                  <dt className="font-semibold text-[#334E6F]">{t('vr.enteredAt')}</dt>
                  <dd className="font-bold text-emerald-800">{formatDateTime(visit.inAt, lang)}</dd>
                </div>
              )}
              {visit.outAt && (
                <div>
                  <dt className="font-semibold text-[#334E6F]">{t('vr.exitedAt')}</dt>
                  <dd className="font-bold text-[#334E6F]">{formatDateTime(visit.outAt, lang)}</dd>
                </div>
              )}
              {myHouse?.respondedAt && (
                <div className="col-span-2">
                  <dt className="font-semibold text-[#334E6F]">{t('vr.respondedAt')}</dt>
                  <dd className="font-bold text-[#0B1F3A]">{formatDateTime(myHouse.respondedAt, lang)}</dd>
                </div>
              )}
              {myHouse?.note && (
                <div className="col-span-2">
                  <dt className="font-semibold text-[#334E6F]">{t('vr.yourNote')}</dt>
                  <dd className="font-bold text-[#0B1F3A] break-words">{myHouse.note}</dd>
                </div>
              )}
            </dl>
          </section>
        )}

        <section className="rounded-2xl bg-white border border-[#BAE6FD] p-3.5 shadow-sm flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#0B1F3A]">
              {t('vr.callGuard')}
            </h2>
            {guardsError && (
              <button
                type="button"
                onClick={loadGuards}
                className="text-xs font-bold text-[#0284C7] hover:underline"
              >
                {t('common.retry')}
              </button>
            )}
          </div>
          {guardsLoading ? (
            <p className="text-xs font-medium text-[#334E6F]">{t('common.loading')}</p>
          ) : guardsError ? (
            <p role="alert" className="text-xs font-bold text-red-700">
              {t('vr.errGuardLoad')}
            </p>
          ) : guards.length === 0 ? (
            <p className="text-xs font-medium text-[#334E6F]">
              {t('vr.noGuard')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {guards.map((guard) => (
                <li key={guard.guardUserId}>
                  {guard.phone ? (
                    <a
                      href={`tel:${guard.phone}`}
                      className="flex min-h-12 items-center gap-3 rounded-xl bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-2 hover:bg-[#BAE6FD] active:scale-[0.99] transition"
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0B1F3A] text-white">
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z" />
                        </svg>
                      </span>
                      <div className="min-w-0 flex-1 leading-tight">
                        <p className="text-sm font-extrabold text-[#0B1F3A] truncate">{guard.name}</p>
                        <p className="text-xs font-semibold text-[#0284C7] truncate">
                          {guard.gateName} · <span className="text-[#334E6F] tabular-nums">{guard.phone}</span>
                        </p>
                      </div>
                    </a>
                  ) : (
                    <span className="block rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3 py-2 text-xs font-medium text-[#334E6F]">
                      {guard.name} ({guard.gateName}) — {t('common.phoneUnavailable')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-2.5 pt-1">
          <Link
            to="/resident"
            className="flex min-h-11 w-full items-center justify-center rounded-xl bg-[#E0F2FE] border border-[#7DD3FC] px-4 py-2 text-sm font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
          >
            {t('vr.backHome')}
          </Link>
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
