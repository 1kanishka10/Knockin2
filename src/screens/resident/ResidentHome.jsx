import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SignOutButton from '../../components/SignOutButton.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
import {
  isPushSupported,
  listVisits,
  subscribeDeviceToPush,
  subscribeToVisits,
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

export default function ResidentHome() {
  const { user } = useAuth()
  const { t, trErr } = useLanguage()
  const [visits, setVisits] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [pushSupported] = useState(() => isPushSupported())
  const [pushPermission, setPushPermission] = useState(() =>
    isPushSupported() ? Notification.permission : 'unsupported',
  )
  const [pushBusy, setPushBusy] = useState(false)
  const [pushStatus, setPushStatus] = useState(null)
  const [pushError, setPushError] = useState(null)

  const userSocietyId = user?.societyId || null
  const userHouseId = user?.houseId || null

  const loadVisits = useCallback(
    async ({ silent = false } = {}) => {
      if (!userSocietyId || !userHouseId) {
        setLoading(false)
        return
      }
      if (!silent) setLoading(true)
      try {
        const { visits: rows } = await listVisits({
          societyId: userSocietyId,
          houseId: userHouseId,
        })
        setVisits(rows)
        setError(null)
      } catch (err) {
        setError({ raw: err?.message, fallback: 'rh.errLoad' })
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [userSocietyId, userHouseId],
  )

  useEffect(() => {
    if (!userSocietyId || !userHouseId) return undefined

    let cancelled = false
    listVisits({
      societyId: userSocietyId,
      houseId: userHouseId,
    })
      .then(({ visits: rows }) => {
        if (!cancelled) {
          setVisits(rows)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError({ raw: err?.message, fallback: 'rh.errLoad' })
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    const subscription = subscribeToVisits({
      societyId: userSocietyId,
      onChange: () => {
        if (!cancelled) {
          loadVisits({ silent: true })
        }
      },
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [userSocietyId, userHouseId, loadVisits])

  async function handleEnableNotifications() {
    if (!user?.id) return
    setPushBusy(true)
    setPushError(null)
    setPushStatus(null)
    try {
      await subscribeDeviceToPush({ userId: user.id })
      setPushPermission(Notification.permission)
      setPushStatus('rh.pushEnabled')
    } catch (err) {
      if (pushSupported) {
        setPushPermission(Notification.permission)
      }
      setPushError({ raw: err?.message, fallback: 'rh.errPush' })
    } finally {
      setPushBusy(false)
    }
  }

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
        <div className="relative mx-auto w-full max-w-2xl flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3.5">
            <div className="inline-flex shrink-0 items-center justify-center rounded-2xl bg-white px-3.5 py-2 shadow-md ring-2 ring-[#7DD3FC]/50">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-10 sm:h-12 w-auto max-w-[160px] object-contain"
              />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#BAE6FD] leading-tight">
              {user?.name?.trim() || t('rh.title')}
            </h1>
          </div>

          {(user?.societyName || user?.flatLabel) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {user?.societyName && (
                <p className="rounded-full bg-white/15 border border-[#7DD3FC]/40 px-4 py-1.5 text-base sm:text-lg font-semibold text-white">
                  {t('common.society')}: {user.societyName}
                </p>
              )}
              {user?.flatLabel && (
                <p className="rounded-full bg-[#E0F2FE] px-4 py-1.5 text-base sm:text-lg font-extrabold text-[#0B1F3A]">
                  {t('common.flat')}: {user.flatLabel}
                </p>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-2xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-4">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            {t('rh.alertsTitle')}
          </h2>
          {!pushSupported ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-3.5 text-base sm:text-lg font-medium text-[#334E6F]">
              {t('rh.pushUnsupported')}
            </p>
          ) : (
            <>
              <p className="text-base sm:text-lg text-[#0B1F3A] flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#334E6F]">{t('rh.permission')}</span>
                <strong
                  className={
                    pushPermission === 'granted'
                      ? 'inline-flex items-center rounded-full bg-green-600 px-3 py-0.5 text-base font-extrabold capitalize text-white'
                      : 'inline-flex items-center rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-0.5 text-base font-extrabold capitalize text-[#0B1F3A]'
                  }
                >
                  {t(`perm.${pushPermission}`)}
                </strong>
              </p>
              <button
                type="button"
                onClick={handleEnableNotifications}
                disabled={pushBusy}
                className="min-h-14 sm:min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-3.5 text-lg sm:text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/20 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pushBusy
                  ? t('rh.enabling')
                  : pushPermission === 'granted'
                    ? t('rh.refreshSub')
                    : t('rh.enableNotifications')}
              </button>
            </>
          )}
          {pushStatus && (
            <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
              {t(pushStatus)}
            </p>
          )}
          {pushError && (
            <p
              role="alert"
              className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3 text-base sm:text-lg font-bold text-red-800"
            >
              {trErr(pushError.raw, pushError.fallback)}
            </p>
          )}
        </section>

        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            {t('rh.requestsTitle')}
          </h2>
          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3 text-base sm:text-lg font-bold text-red-800"
            >
              {trErr(error.raw, error.fallback)}
            </p>
          )}
          {loading ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
              {t('rh.loading')}
            </p>
          ) : visits.length === 0 ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
              {t('rh.empty')}
            </p>
          ) : (
            <ul className="flex flex-col gap-3.5">
              {visits.map((visit) => {
                const myHouse = (visit.houses || []).find((h) => h.houseId === user?.houseId)
                return (
                  <li
                    key={visit.id}
                    className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 sm:p-5 flex flex-col gap-2"
                  >
                    <p className="text-xl font-extrabold text-[#0B1F3A] break-words">
                      <strong>{visit.visitorName}</strong> — {visit.purpose}
                    </p>
                    <p className="text-base sm:text-lg font-medium text-[#334E6F]">
                      {t('common.phone')}: {visit.visitorPhone || t('common.notProvided')}
                    </p>
                    <p className="text-base font-medium text-[#334E6F]">
                      {t('rh.time')} {formatDateTime(visit.createdAt)}
                    </p>
                    <p className="text-base sm:text-lg text-[#0B1F3A] flex flex-wrap items-center gap-2">
                      <span>{t('common.status')}:</span>
                      {!myHouse?.status || myHouse.status === 'pending' ? (
                        <strong className="inline-flex items-center rounded-full bg-red-600 px-3 py-0.5 text-sm font-extrabold text-white">
                          {formatHouseStatus(myHouse?.status, t)}
                        </strong>
                      ) : (
                        <strong
                          className={
                            myHouse.status === 'approved'
                              ? 'text-[#0284C7] font-extrabold'
                              : 'text-[#0B1F3A] font-extrabold'
                          }
                        >
                          {formatHouseStatus(myHouse.status, t)}
                        </strong>
                      )}
                      <span className="text-[#334E6F] inline-flex flex-wrap items-center gap-1.5">
                        <span>| {t('rh.gate')}</span>
                        <span
                          className={
                            visit.gateStatus === 'waiting'
                              ? 'inline-flex items-center rounded-full bg-red-600 border border-red-700 px-3.5 py-1 text-sm sm:text-base font-extrabold uppercase tracking-wide text-white shadow-sm select-none'
                              : 'inline-flex items-center rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-2.5 py-0.5 text-sm font-extrabold uppercase tracking-wide text-[#0B1F3A]'
                          }
                        >
                          {t(`status.${visit.gateStatus}`)}
                        </span>
                      </span>
                    </p>
                    <Link
                      to={`/resident/visit/${visit.id}`}
                      className="mt-1 flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition text-center"
                    >
                      {t('rh.viewRespond')}
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <SignOutButton />
      </div>
    </main>
  )
}
