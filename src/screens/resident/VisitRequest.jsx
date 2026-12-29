import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import SignOutButton from '../../components/SignOutButton.jsx'
import { useAuth } from '../../context/authHelpers.js'
import {
  getOnShiftGuards,
  getSignedPhotoUrl,
  getVisit,
  respondToVisit,
  subscribeToVisit,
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

export default function VisitRequest() {
  const { visitId } = useParams()
  const { user } = useAuth()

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
          setError(loaded ? null : 'Visit request not found or older than 7 days.')
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || 'Could not load visit request.')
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
          setPhotoError('Could not load visitor photo.')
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
      setFeedback(`Response saved: ${formatHouseStatus(status)}.`)
    } catch (err) {
      setError(err?.message || 'Could not save your response.')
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
        <div className="relative mx-auto w-full max-w-xl flex items-center gap-3.5">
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
              Visit Request
            </h1>
          </div>
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        {loading && (
          <p className="rounded-2xl bg-white border border-[#BAE6FD] px-5 py-4 text-lg font-medium text-[#334E6F] shadow-lg shadow-[#0B1F3A]/8">
            Loading visit request...
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
          >
            {error}
          </p>
        )}
        {feedback && (
          <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A]">
            {feedback}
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
              <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-6 text-center text-base sm:text-lg font-medium text-[#334E6F]">
                {photoError || 'No visitor photo available.'}
              </p>
            )}

            <div className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 sm:p-5 flex flex-col gap-2 text-lg text-[#0B1F3A]">
              <p className="text-xl sm:text-2xl font-extrabold break-words">
                <strong>Name:</strong> {visit.visitorName}
              </p>
              <p>
                <strong>Phone:</strong> {visit.visitorPhone || 'Not provided'}
              </p>
              <p>
                <strong>Occupation / Purpose:</strong> {visit.purpose}
              </p>
              {user?.flatLabel && (
                <p>
                  <strong>Your Flat:</strong> {user.flatLabel}
                </p>
              )}
              <p>
                <strong>Requested At:</strong> {formatDateTime(visit.createdAt)}
              </p>
              <p>
                <strong>Your Status:</strong>{' '}
                <span className="font-extrabold text-[#0284C7]">
                  {myHouse ? formatHouseStatus(myHouse.status) : 'Not linked to your flat'}
                </span>
              </p>
              <p>
                <strong>Gate Status:</strong>{' '}
                <span className="inline-flex items-center rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-0.5 text-base font-extrabold uppercase tracking-wide text-[#0B1F3A]">
                  {visit.gateStatus}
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
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => handleRespond('rejected')}
                  disabled={responding}
                  className="min-h-14 sm:min-h-16 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() => handleRespond('unexpected', "Wasn't expecting this")}
                  disabled={responding}
                  className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A] px-6 py-3.5 text-lg sm:text-xl font-bold text-[#0B1F3A] hover:bg-[#F0F7FF] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#BAE6FD] transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Wasn&apos;t expecting this
                </button>
              </div>
            )}
          </section>
        )}

        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-3.5">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            Call Guard
          </h2>
          {guards.length === 0 ? (
            <p className="text-base sm:text-lg font-medium text-[#334E6F]">
              No guard on shift phone available right now.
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
                      <span>
                        Call {guard.name} ({guard.gateName}: {guard.phone})
                      </span>
                    </a>
                  ) : (
                    <span className="block rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-3 text-base sm:text-lg font-medium text-[#334E6F]">
                      {guard.name} ({guard.gateName}) — phone not available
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
              Back to Resident Home
            </Link>
          </nav>
          <div className="[&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
            <SignOutButton />
          </div>
        </div>
      </div>
    </main>
  )
}
