import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ShareSocietyCode from '../../components/ShareSocietyCode.jsx'
import SignOutButton from '../../components/SignOutButton.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { getSignedPhotoUrl, listJoinRequests, respondToJoin } from '../../services/index.js'

function MemberPhoto({ path, alt }) {
  const [url, setUrl] = useState(null)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    getSignedPhotoUrl({ path })
      .then((res) => {
        if (!cancelled) setUrl(res.url)
      })
      .catch(() => {
        if (!cancelled) setUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [path])

  if (!url) return null
  return (
    <img
      src={url}
      alt={alt}
      className="w-24 h-24 object-cover rounded-2xl border-2 border-[#7DD3FC] bg-white shadow-sm"
    />
  )
}

export default function JoinRequests() {
  const { user } = useAuth()
  const societyId = user?.societyId
  const [statusFilter, setStatusFilter] = useState('pending')
  const [requests, setRequests] = useState([])
  const [notes, setNotes] = useState({})
  const [loading, setLoading] = useState(true)
  const [actingId, setActingId] = useState(null)
  const [error, setError] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const loadRequests = useCallback(async () => {
    if (!societyId) return
    setLoading(true)
    setError(null)
    try {
      const result = await listJoinRequests({
        societyId,
        status: statusFilter,
      })
      setRequests(result.requests)
    } catch (err) {
      setError(err?.message || 'Could not load join requests.')
    } finally {
      setLoading(false)
    }
  }, [societyId, statusFilter])

  useEffect(() => {
    if (!societyId) return
    let cancelled = false
    listJoinRequests({
      societyId,
      status: statusFilter,
    })
      .then((result) => {
        if (!cancelled) {
          setRequests(result.requests)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || 'Could not load join requests.')
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [societyId, statusFilter])

  async function handleRespond(requestId, decision) {
    setActingId(requestId)
    setError(null)
    setFeedback(null)
    try {
      await respondToJoin({
        requestId,
        decision,
        note: notes[requestId] || null,
      })
      setFeedback(`Request ${decision === 'approve' ? 'approved' : 'rejected'}.`)
      setNotes((prev) => ({ ...prev, [requestId]: '' }))
      await loadRequests()
    } catch (err) {
      setError(err?.message || 'Could not update request.')
    } finally {
      setActingId(null)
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
                Join Requests
              </h1>
            </div>
          </div>

          {user?.societyName && (
            <p className="self-start rounded-full bg-white/15 border border-[#7DD3FC]/40 px-4 py-1.5 text-base sm:text-lg font-semibold text-white">
              Society: {user.societyName}
            </p>
          )}
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-2xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <div className="[&>div]:rounded-[1.75rem] [&>div]:bg-white [&>div]:border [&>div]:border-[#BAE6FD] [&>div]:p-5 [&>div]:shadow-xl [&>div]:shadow-[#0B1F3A]/10 [&>div]:flex [&>div]:flex-col [&>div]:gap-3.5 [&_p]:text-lg [&_p]:font-semibold [&_p]:text-[#0B1F3A] [&_strong]:inline-block [&_strong]:rounded-xl [&_strong]:bg-[#E0F2FE] [&_strong]:px-3 [&_strong]:py-1 [&_strong]:text-xl [&_strong]:font-extrabold [&_strong]:tracking-wider [&_div.flex.gap-2]:flex-col sm:[&_div.flex.gap-2]:flex-row [&_button]:min-h-14 [&_button]:flex-1 [&_button]:rounded-2xl [&_button]:bg-[#0B1F3A] [&_button]:px-5 [&_button]:py-3 [&_button]:text-lg [&_button]:font-bold [&_button]:text-white [&_button:hover]:bg-[#132F55] [&_a]:flex [&_a]:min-h-14 [&_a]:flex-1 [&_a]:items-center [&_a]:justify-center [&_a]:rounded-2xl [&_a]:bg-[#E0F2FE] [&_a]:border-2 [&_a]:border-[#7DD3FC] [&_a]:px-5 [&_a]:py-3 [&_a]:text-lg [&_a]:font-bold [&_a]:text-[#0B1F3A] [&_a:hover]:bg-[#BAE6FD] [&_p[role=alert]]:rounded-2xl [&_p[role=alert]]:bg-white [&_p[role=alert]]:border-2 [&_p[role=alert]]:border-[#0B1F3A] [&_p[role=alert]]:border-l-8 [&_p[role=alert]]:px-4 [&_p[role=alert]]:py-3 [&_p[role=alert]]:text-base [&_p[role=alert]]:font-bold">
          <ShareSocietyCode societyName={user?.societyName} societyCode={user?.societyCode} />
        </div>

        <nav className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link
            to="/secretary/guard-shifts"
            className="flex min-h-14 items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
          >
            Guard Shifts
          </Link>
          <div className="[&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-5 [&_button]:py-3 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
            <SignOutButton />
          </div>
        </nav>

        <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
          <label className="flex flex-col sm:flex-row sm:items-center gap-3">
            <span className="text-lg font-bold text-[#0B1F3A] shrink-0">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              disabled={loading}
              className="min-h-14 flex-1 rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
            >
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All</option>
            </select>
            <button
              type="button"
              onClick={loadRequests}
              disabled={loading}
              className="min-h-14 rounded-2xl bg-[#0B1F3A] px-6 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Refresh
            </button>
          </label>

          {feedback && (
            <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]">
              {feedback}
            </p>
          )}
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
              Loading join requests...
            </p>
          ) : requests.length === 0 ? (
            <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
              No {statusFilter === 'all' ? '' : `${statusFilter} `}requests found.
            </p>
          ) : (
            <ul className="flex flex-col gap-4">
              {requests.map((req) => {
                const isSelf = req.userId === user?.id
                const isBusy = actingId === req.id
                return (
                  <li
                    key={req.id}
                    className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 sm:p-5 flex flex-col gap-3"
                  >
                    <div className="flex gap-4 items-start">
                      {req.photoPath && <MemberPhoto path={req.photoPath} alt={req.name} />}
                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <p className="text-xl font-extrabold text-[#0B1F3A] break-words">
                          <strong>{req.name}</strong>
                        </p>
                        <p className="text-base font-bold text-[#0284C7] capitalize">
                          ({req.requestedRole}) — {req.status}
                        </p>
                        {req.phone && (
                          <p className="text-base sm:text-lg font-medium text-[#334E6F]">
                            Phone: {req.phone}
                          </p>
                        )}
                        {req.block && req.flat && (
                          <p className="text-base sm:text-lg font-semibold text-[#0B1F3A]">
                            Flat: {req.block}-{req.flat}
                          </p>
                        )}
                        {req.residentsCount != null && (
                          <p className="text-base font-medium text-[#334E6F]">
                            Residents count: {req.residentsCount}
                          </p>
                        )}
                        {req.note && (
                          <p className="text-base font-medium text-[#0B1F3A]">Note: {req.note}</p>
                        )}
                      </div>
                    </div>

                    {!isSelf && (
                      <div className="flex flex-col gap-3 pt-1">
                        <input
                          type="text"
                          placeholder="Optional note"
                          value={notes[req.id] || ''}
                          onChange={(e) =>
                            setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          disabled={isBusy}
                          className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-white px-4 py-3 text-lg font-semibold text-[#0B1F3A] placeholder:text-[#334E6F]/60 placeholder:font-medium focus:border-[#0B1F3A] focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleRespond(req.id, 'approve')}
                            disabled={isBusy || req.status === 'approved'}
                            className="min-h-14 rounded-2xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {isBusy ? 'Saving...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRespond(req.id, 'reject')}
                            disabled={isBusy || req.status === 'rejected'}
                            className="min-h-14 rounded-2xl bg-white border-2 border-[#0B1F3A] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#E0F2FE] active:scale-[0.99] transition disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {isBusy ? 'Saving...' : 'Reject'}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
