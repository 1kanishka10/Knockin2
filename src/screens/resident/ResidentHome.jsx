import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SignOutButton from '../../components/SignOutButton.jsx'
import { useAuth } from '../../context/authHelpers.js'
import {
  isPushSupported,
  listVisits,
  subscribeDeviceToPush,
  subscribeToVisits,
} from '../../services/index.js'

function formatHouseStatus(status) {
  switch (status) {
    case 'approved':
      return 'Accepted'
    case 'rejected':
      return 'Declined'
    case 'unexpected':
      return "Wasn't expecting this"
    default:
      return 'Waiting for your response'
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
        setError(err?.message || 'Could not load visit requests.')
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
          setError(err?.message || 'Could not load visit requests.')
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
      setPushStatus('Notifications enabled on this device.')
    } catch (err) {
      if (pushSupported) {
        setPushPermission(Notification.permission)
      }
      setPushError(err?.message || 'Could not enable notifications.')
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
          <div className="flex items-center gap-3.5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0B1F3A] shadow-md ring-2 ring-[#7DD3FC]/50">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-8 w-8"
              >
                <path d="M4 20h16" />
                <path d="M6 20V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v15" />
                <circle cx="14.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
                <path d="M2.5 9.5c.8-1 1.8-1.5 2.5-1.5" />
                <path d="M21.5 9.5c-.8-1-1.8-1.5-2.5-1.5" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-xl font-extrabold tracking-tight text-white leading-none">
                KnockIn
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold text-[#BAE6FD] leading-tight">
                Resident Home
              </h1>
            </div>
          </div>

          {(user?.societyName || user?.flatLabel) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {user?.societyName && (
                <p className="rounded-full bg-white/15 border border-[#7DD3FC]/40 px-4 py-1.5 text-base sm:text-lg font-semibold text-white">
                  Society: {user.societyName}
                </p>
              )}
              {user?.flatLabel && (
                <p className="rounded-full bg-[#E0F2FE] px-4 py-1.5 text-base sm:text-lg font-extrabold text-[#0B1F3A]">
                  Flat: {user.flatLabel}
                </p>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-2xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-4">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            Gate Alerts (Push Notifications)
          </h2>
          {!pushSupported ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-3.5 text-base sm:text-lg font-medium text-[#334E6F]">
              Web Push notifications are not supported in this browser.
            </p>
          ) : (
            <>
              <p className="text-base sm:text-lg text-[#0B1F3A] flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#334E6F]">Permission:</span>
                <strong className="inline-flex items-center rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-0.5 text-base font-extrabold capitalize text-[#0B1F3A]">
                  {pushPermission}
                </strong>
              </p>
              <button
                type="button"
                onClick={handleEnableNotifications}
                disabled={pushBusy}
                className="min-h-14 sm:min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-3.5 text-lg sm:text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/20 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pushBusy
                  ? 'Enabling...'
                  : pushPermission === 'granted'
                    ? 'Refresh notification subscription'
                    : 'Enable notifications'}
              </button>
            </>
          )}
          {pushStatus && (
            <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
              {pushStatus}
            </p>
          )}
          {pushError && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]"
            >
              {pushError}
            </p>
          )}
        </section>

        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            Visit Requests (Last 7 Days)
          </h2>
          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]"
            >
              {error}
            </p>
          )}
          {loading ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
              Loading visit requests...
            </p>
          ) : visits.length === 0 ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
              No visit requests for your flat in the last 7 days.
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
                      Phone: {visit.visitorPhone || 'Not provided'}
                    </p>
                    <p className="text-base font-medium text-[#334E6F]">
                      Time: {formatDateTime(visit.createdAt)}
                    </p>
                    <p className="text-base sm:text-lg text-[#0B1F3A]">
                      Status:{' '}
                      <strong
                        className={
                          myHouse?.status === 'approved'
                            ? 'text-[#0284C7] font-extrabold'
                            : 'text-[#0B1F3A] font-extrabold'
                        }
                      >
                        {formatHouseStatus(myHouse?.status)}
                      </strong>{' '}
                      <span className="text-[#334E6F]">| Gate: {visit.gateStatus}</span>
                    </p>
                    <Link
                      to={`/resident/visit/${visit.id}`}
                      className="mt-1 flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition text-center"
                    >
                      View details &amp; respond
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <div className="[&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
