import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import SignOutButton from '../../components/SignOutButton.jsx'
import VisitorPhoto from '../../components/VisitorPhoto.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
import {
  getOnShiftGuards,
  listVisits,
  subscribeDeviceToPush,
  subscribeToVisits,
} from '../../services/index.js'
import {
  checkPushState,
  formatHouseStatus,
  formatRelativeTime,
  getGateStatusBadgeClass,
  getHouseStatusBadgeClass,
} from '../../utils/residentFormat.js'

const PAGE_SIZE = 50

export default function ResidentHome() {
  const { user } = useAuth()
  const { lang, t, trErr } = useLanguage()

  const userSocietyId = user?.societyId || null
  const userHouseId = user?.houseId || null
  const hasAccountContext = Boolean(userSocietyId && userHouseId)

  const [visits, setVisits] = useState([])
  const [hasMore, setHasMore] = useState(false)
  const [nextOffset, setNextOffset] = useState(0)
  const [loading, setLoading] = useState(hasAccountContext)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [filter, setFilter] = useState('all')

  const [guards, setGuards] = useState([])
  const [guardsError, setGuardsError] = useState(false)
  const [guardsLoading, setGuardsLoading] = useState(Boolean(userSocietyId))

  const [pushState, setPushState] = useState({
    supported: true,
    permission: 'default',
    hasSubscription: false,
    checked: false,
  })
  const [pushBusy, setPushBusy] = useState(false)
  const [pushStatus, setPushStatus] = useState(null)
  const [pushError, setPushError] = useState(null)

  const refreshPushState = useCallback(async () => {
    const state = await checkPushState()
    setPushState({ ...state, checked: true })
  }, [])

  useEffect(() => {
    let active = true
    checkPushState().then((state) => {
      if (active) setPushState({ ...state, checked: true })
    })

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshPushState()
      }
    }
    window.addEventListener('focus', onFocusOrVisible)
    document.addEventListener('visibilitychange', onFocusOrVisible)
    return () => {
      active = false
      window.removeEventListener('focus', onFocusOrVisible)
      document.removeEventListener('visibilitychange', onFocusOrVisible)
    }
  }, [refreshPushState])

  const loadVisits = useCallback(
    async ({ mode = 'initial', offset = 0 } = {}) => {
      if (!userSocietyId || !userHouseId) {
        setLoading(false)
        setRefreshing(false)
        setLoadingMore(false)
        return
      }
      if (mode === 'initial') setLoading(true)
      if (mode === 'refresh') setRefreshing(true)
      if (mode === 'more') setLoadingMore(true)

      try {
        const result = await listVisits({
          societyId: userSocietyId,
          houseId: userHouseId,
          includeGeneral: true,
          limit: PAGE_SIZE,
          offset,
        })
        const rows = result.visits || []
        if (mode === 'more') {
          setVisits((prev) => {
            const seen = new Set(prev.map((v) => v.id))
            const merged = [...prev]
            for (const row of rows) {
              if (!seen.has(row.id)) merged.push(row)
            }
            return merged
          })
        } else {
          setVisits(rows)
        }
        setHasMore(Boolean(result.hasMore))
        setNextOffset(result.nextOffset ?? offset + rows.length)
        setError(null)
      } catch (err) {
        setError({ raw: err?.message, fallback: 'rh.errLoad' })
      } finally {
        if (mode === 'initial') setLoading(false)
        if (mode === 'refresh') setRefreshing(false)
        if (mode === 'more') setLoadingMore(false)
      }
    },
    [userSocietyId, userHouseId],
  )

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
    if (!hasAccountContext) {
      return undefined
    }

    let cancelled = false
    listVisits({
      societyId: userSocietyId,
      houseId: userHouseId,
      includeGeneral: true,
      limit: PAGE_SIZE,
      offset: 0,
    })
      .then((result) => {
        if (cancelled) return
        const rows = result.visits || []
        setVisits(rows)
        setHasMore(Boolean(result.hasMore))
        setNextOffset(result.nextOffset ?? rows.length)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError({ raw: err?.message, fallback: 'rh.errLoad' })
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    const subscription = subscribeToVisits({
      societyId: userSocietyId,
      onChange: () => {
        if (!cancelled) {
          loadVisits({ mode: 'silent', offset: 0 })
        }
      },
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [hasAccountContext, userSocietyId, userHouseId, loadVisits])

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

  async function handleEnableNotifications() {
    if (!user?.id) return
    setPushBusy(true)
    setPushError(null)
    setPushStatus(null)
    try {
      await subscribeDeviceToPush({ userId: user.id })
      await refreshPushState()
      setPushStatus('rh.pushEnabled')
    } catch (err) {
      await refreshPushState()
      setPushError({ raw: err?.message, fallback: 'rh.errPush' })
    } finally {
      setPushBusy(false)
    }
  }

  const pendingCount = useMemo(() => {
    return visits.filter((v) => {
      if (v.visitType === 'general') return false
      const myHouse = (v.houses || []).find((h) => h.houseId === userHouseId)
      return myHouse?.status === 'pending' && v.gateStatus === 'waiting'
    }).length
  }, [visits, userHouseId])

  const filteredVisits = useMemo(() => {
    const matches = visits.filter((v) => {
      const isGeneral = v.visitType === 'general'
      const myHouse = (v.houses || []).find((h) => h.houseId === userHouseId)
      const isPending = !isGeneral && myHouse?.status === 'pending' && v.gateStatus === 'waiting'

      if (filter === 'pending') return isPending
      if (filter === 'history') return !isPending
      return true
    })

    // Keep actionable pending requests at the top inside "All"
    if (filter === 'all') {
      return [...matches].sort((a, b) => {
        const aHouse = (a.houses || []).find((h) => h.houseId === userHouseId)
        const bHouse = (b.houses || []).find((h) => h.houseId === userHouseId)
        const aPending = a.visitType !== 'general' && aHouse?.status === 'pending' && a.gateStatus === 'waiting'
        const bPending = b.visitType !== 'general' && bHouse?.status === 'pending' && b.gateStatus === 'waiting'
        if (aPending !== bPending) return aPending ? -1 : 1
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      })
    }
    return matches
  }, [visits, filter, userHouseId])

  const alertsHealthy = pushState.supported && pushState.permission === 'granted' && pushState.hasSubscription

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col">
      <header className="relative overflow-hidden bg-[#0B1F3A] px-4 pt-3.5 pb-12 rounded-b-[2rem] shadow-lg shadow-[#0B1F3A]/15">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-14 -right-12 h-44 w-44 rounded-full bg-[#38BDF8]/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 -left-12 h-40 w-40 rounded-full bg-[#7DD3FC]/15 blur-2xl"
        />
        <div className="relative flex flex-col gap-3">
          {/* Top row reserves space on the right for the global LanguageToggle */}
          <div className="flex items-center gap-2.5 pr-28 min-h-9">
            <div className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-2.5 py-1.5 shadow-sm ring-1 ring-[#7DD3FC]/50">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-6 w-auto max-w-[104px] object-contain"
              />
            </div>
            <h1 className="text-lg font-extrabold text-[#BAE6FD] leading-tight truncate">
              {user?.name?.trim() || t('rh.title')}
            </h1>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {user?.societyName && (
                <span className="rounded-full bg-white/15 border border-[#7DD3FC]/40 px-2.5 py-0.5 text-xs font-semibold text-white truncate max-w-[200px]">
                  {user.societyName}
                </span>
              )}
              {user?.flatLabel && (
                <span className="rounded-full bg-[#E0F2FE] px-2.5 py-0.5 text-xs font-extrabold text-[#0B1F3A]">
                  {t('common.flat')}: {user.flatLabel}
                </span>
              )}
            </div>

            {hasAccountContext && (
              <button
                type="button"
                onClick={() => {
                  loadVisits({ mode: 'refresh', offset: 0 })
                  loadGuards()
                  refreshPushState()
                }}
                disabled={refreshing}
                aria-label={t('common.refresh')}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-xs font-bold text-white hover:bg-white/25 active:scale-[0.98] transition disabled:opacity-60"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                >
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
                {refreshing ? t('common.refreshing') : t('common.refresh')}
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="relative -mt-6 px-3.5 pb-8 flex flex-col gap-3.5">
        {/* Compact Gate Alerts bar */}
        {pushState.checked && (
          alertsHealthy ? (
            <div className="rounded-2xl bg-white border border-emerald-200 px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                <p className="text-xs font-bold text-emerald-900 truncate">
                  {t('rh.alertsCompactOn')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleEnableNotifications}
                disabled={pushBusy}
                className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition disabled:opacity-50"
              >
                {pushBusy ? t('rh.enabling') : t('rh.refreshSub')}
              </button>
            </div>
          ) : (
            <section className="rounded-2xl bg-white border border-[#BAE6FD] p-3.5 shadow-md shadow-[#0B1F3A]/8 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-[#0B1F3A]">
                  {t('rh.alertsTitle')}
                </h2>
                <span
                  className={
                    pushState.permission === 'denied' || !pushState.supported
                      ? 'rounded-full bg-red-100 border border-red-200 px-2.5 py-0.5 text-xs font-bold text-red-800'
                      : 'rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-bold text-amber-900'
                  }
                >
                  {t(`perm.${pushState.permission}`)}
                </span>
              </div>

              {!pushState.supported ? (
                <p className="text-xs font-medium text-[#334E6F]">
                  {t('rh.pushUnsupported')}
                </p>
              ) : pushState.permission === 'denied' ? (
                <p className="text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {t('rh.pushBlockedHint')}
                </p>
              ) : (
                <>
                  {pushState.permission === 'granted' && !pushState.hasSubscription && (
                    <p className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      {t('rh.pushMissingSub')}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleEnableNotifications}
                    disabled={pushBusy}
                    className="min-h-11 w-full rounded-xl bg-[#0B1F3A] px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50"
                  >
                    {pushBusy ? t('rh.enabling') : t('rh.enableNotifications')}
                  </button>
                </>
              )}
            </section>
          )
        )}

        {pushStatus && (
          <p
            role="status"
            aria-live="polite"
            className="rounded-xl bg-emerald-50 border border-emerald-300 px-3 py-2 text-xs font-bold text-emerald-900"
          >
            {t(pushStatus)}
          </p>
        )}
        {pushError && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 border border-red-400 px-3 py-2 text-xs font-bold text-red-800"
          >
            {trErr(pushError.raw, pushError.fallback)}
          </p>
        )}

        {/* Visit Requests Section */}
        <section className="rounded-2xl bg-white border border-[#BAE6FD] p-3.5 shadow-md shadow-[#0B1F3A]/8 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold tracking-tight text-[#0B1F3A]">
              {t('rh.requestsTitle')}
            </h2>
            {pendingCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-extrabold text-amber-900">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-600 animate-pulse" aria-hidden="true" />
                {pendingCount}
              </span>
            )}
          </div>

          {hasAccountContext && (
            <div
              role="tablist"
              aria-label={t('rh.requestsTitle')}
              className="grid grid-cols-3 gap-1 rounded-xl bg-[#F0F7FF] p-1 border border-[#BAE6FD]"
            >
              {[
                { key: 'all', label: t('rh.filterAll') },
                { key: 'pending', label: pendingCount > 0 ? `${t('rh.filterPending')} (${pendingCount})` : t('rh.filterPending') },
                { key: 'history', label: t('rh.filterHistory') },
              ].map((tab) => (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={filter === tab.key}
                  onClick={() => setFilter(tab.key)}
                  className={
                    filter === tab.key
                      ? 'rounded-lg bg-[#0B1F3A] px-2 py-1.5 text-xs font-bold text-white shadow-sm transition'
                      : 'rounded-lg px-2 py-1.5 text-xs font-bold text-[#334E6F] hover:bg-white/70 transition'
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {!hasAccountContext && (
            <p
              role="alert"
              className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-3 text-sm font-semibold text-amber-900"
            >
              {t('rh.errMissingHouse')}
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-400 px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <p className="text-xs font-bold text-red-800">{trErr(error.raw, error.fallback)}</p>
              <button
                type="button"
                onClick={() => loadVisits({ mode: 'refresh', offset: 0 })}
                className="shrink-0 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-bold text-white"
              >
                {t('common.retry')}
              </button>
            </div>
          )}

          {hasAccountContext && loading ? (
            <p className="rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3 py-4 text-sm font-medium text-[#334E6F] text-center">
              {t('rh.loading')}
            </p>
          ) : hasAccountContext && filteredVisits.length === 0 ? (
            <p className="rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3 py-5 text-sm font-medium text-[#334E6F] text-center">
              {filter === 'pending'
                ? t('rh.emptyPending')
                : filter === 'history'
                  ? t('rh.emptyHistory')
                  : t('rh.empty')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {filteredVisits.map((visit) => {
                const isGeneral = visit.visitType === 'general'
                const myHouse = (visit.houses || []).find((h) => h.houseId === userHouseId)
                const isActionable = !isGeneral && myHouse?.status === 'pending' && visit.gateStatus === 'waiting'

                return (
                  <li key={visit.id}>
                    <Link
                      to={`/resident/visit/${visit.id}`}
                      className={`block rounded-2xl border p-3 transition active:scale-[0.99] ${
                        isActionable
                          ? 'bg-amber-50/70 border-amber-300 border-l-4 border-l-amber-500 shadow-sm'
                          : 'bg-[#F8FBFF] border-[#BAE6FD] hover:bg-[#F0F7FF]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <VisitorPhoto
                          path={visit.visitorPhotoPath}
                          alt={visit.visitorName}
                          className="w-14 h-14 rounded-xl object-cover border border-[#BAE6FD] shrink-0"
                        />

                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-extrabold text-[#0B1F3A] leading-snug truncate">
                              {visit.visitorName}
                            </p>
                            <span className="shrink-0 text-[11px] font-semibold text-[#334E6F] tabular-nums">
                              {formatRelativeTime(visit.createdAt, lang)}
                            </span>
                          </div>

                          <p className="text-xs font-medium text-[#334E6F] truncate">
                            {visit.purpose}
                            {visit.company ? ` · ${visit.company}` : ''}
                            {visit.vehicleNumber ? ` · ${visit.vehicleNumber}` : ''}
                          </p>

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {isGeneral ? (
                              <span className="inline-flex items-center rounded-full bg-indigo-100 border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                                {t('rh.generalVisitor')}
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${getHouseStatusBadgeClass(myHouse?.status)}`}
                              >
                                {formatHouseStatus(myHouse?.status, t)}
                              </span>
                            )}

                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${getGateStatusBadgeClass(visit.gateStatus)}`}
                            >
                              {t(`status.${visit.gateStatus}`)}
                            </span>
                          </div>
                        </div>

                        <div className="self-center shrink-0 text-[#334E6F]" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                            <path d="m9 18 6-6-6-6" />
                          </svg>
                        </div>
                      </div>

                      {isActionable && (
                        <div className="mt-2.5 flex items-center justify-center rounded-xl bg-[#0B1F3A] px-3 py-2 text-xs font-bold text-white">
                          {t('rh.viewRespond')}
                        </div>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}

          {hasAccountContext && hasMore && (
            <button
              type="button"
              onClick={() => loadVisits({ mode: 'more', offset: nextOffset })}
              disabled={loadingMore}
              className="min-h-11 w-full rounded-xl bg-[#E0F2FE] border border-[#7DD3FC] px-4 py-2 text-xs font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition disabled:opacity-50"
            >
              {loadingMore ? t('rh.loadingMore') : t('rh.loadMore')}
            </button>
          )}
        </section>

        {/* Quick Call Guard section */}
        <section className="rounded-2xl bg-white border border-[#BAE6FD] p-3.5 shadow-sm flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#0B1F3A]">
              {t('rh.callGuardTitle')}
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
              {t('rh.errGuardLoad')}
            </p>
          ) : guards.length === 0 ? (
            <p className="text-xs font-medium text-[#334E6F]">{t('vr.noGuard')}</p>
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

        <div className="pt-1">
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
