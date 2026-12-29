import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import SignOutButton from '../../components/SignOutButton.jsx'
import VisitorPhoto from '../../components/VisitorPhoto.jsx'
import { useAuth } from '../../context/authHelpers.js'
import {
  createVisit,
  findVisitor,
  getVisitorProfile,
  listVerifiedResidents,
  markIn,
  markOut,
  markVisitorOtpVerified,
  removeVisitor,
  sendVisitPush,
} from '../../services/index.js'
import { getVisitorBadge } from '../../utils/visitorStatus.js'

const SIMULATED_OTP = '123456'

function formatPushNotice(pushRes, directionLabel) {
  if (pushRes?.sent > 0) {
    return pushRes.failed > 0
      ? `Marked ${directionLabel}. Push alert sent to ${pushRes.sent} device(s), failed on ${pushRes.failed}.`
      : `Marked ${directionLabel}. Push alert sent to ${pushRes.sent} device(s).`
  }
  if (pushRes?.failed > 0) {
    return `Marked ${directionLabel}, but push alert failed on ${pushRes.failed} device(s).`
  }
  if (pushRes?.skipped === 'no_subscriptions') {
    return `Marked ${directionLabel}. No resident devices have notifications enabled yet.`
  }
  if (pushRes?.skipped === 'no_verified_houses' || pushRes?.skipped === 'general_visit') {
    return `Marked ${directionLabel}.`
  }
  return `Marked ${directionLabel}.`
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

export default function VisitorProfile() {
  const { visitorId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()

  const isOnShift = Boolean(user?.isOnShift)
  const societyId = user?.societyId || null

  // Search/browse state (/guard/visitor)
  const [searchQuery, setSearchQuery] = useState('')
  const [results, setResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState(null)

  // Single profile state (/guard/visitor/:visitorId)
  const [visitor, setVisitor] = useState(null)
  const [residents, setResidents] = useState([])
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  // Inline OTP verification state
  const [showOtpForm, setShowOtpForm] = useState(false)
  const [otpInput, setOtpInput] = useState('')
  const [otpError, setOtpError] = useState(null)

  // Inline remove confirmation state
  const [confirmRemove, setConfirmRemove] = useState(false)

  const loadSearch = useCallback(
    async (queryText) => {
      if (!isOnShift || !societyId) return
      setSearchLoading(true)
      setSearchError(null)
      try {
        const { visitors } = await findVisitor({ societyId, query: queryText })
        setResults(visitors)
      } catch (err) {
        setSearchError(err?.message || 'Could not search visitor profiles.')
      } finally {
        setSearchLoading(false)
      }
    },
    [isOnShift, societyId],
  )

  const loadProfile = useCallback(async () => {
    if (!isOnShift || !visitorId) return
    setProfileLoading(true)
    setProfileError(null)
    try {
      const { visitor: loaded } = await getVisitorProfile({ visitorId })
      setVisitor(loaded)
      if (!loaded) {
        setResidents([])
        setProfileError('Saved visitor profile not found.')
        return
      }
      if (loaded.verifiedHouses.length > 0) {
        const { residents: rows } = await listVerifiedResidents({ visitorId: loaded.id })
        setResidents(rows)
      } else {
        setResidents([])
      }
    } catch (err) {
      setProfileError(err?.message || 'Could not load visitor profile.')
    } finally {
      setProfileLoading(false)
    }
  }, [isOnShift, visitorId])

  useEffect(() => {
    if (!isOnShift || visitorId || !societyId) return undefined
    let cancelled = false

    const timer = setTimeout(() => {
      if (cancelled) return
      setSearchLoading(true)
      setSearchError(null)
      findVisitor({ societyId, query: searchQuery })
        .then(({ visitors }) => {
          if (!cancelled) setResults(visitors)
        })
        .catch((err) => {
          if (!cancelled) setSearchError(err?.message || 'Could not search visitor profiles.')
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false)
        })
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [isOnShift, visitorId, societyId, searchQuery])

  useEffect(() => {
    if (!isOnShift || !visitorId) return undefined
    let cancelled = false

    getVisitorProfile({ visitorId })
      .then(async ({ visitor: loaded }) => {
        if (cancelled) return
        setShowOtpForm(false)
        setOtpInput('')
        setOtpError(null)
        setConfirmRemove(false)
        setNotice(null)
        setVisitor(loaded)
        if (!loaded) {
          setResidents([])
          setProfileError('Saved visitor profile not found.')
          return
        }
        setProfileError(null)
        if (loaded.verifiedHouses.length > 0) {
          const { residents: rows } = await listVerifiedResidents({ visitorId: loaded.id })
          if (!cancelled) setResidents(rows)
        } else {
          setResidents([])
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setProfileError(err?.message || 'Could not load visitor profile.')
        }
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isOnShift, visitorId])

  async function handleReturnIn() {
    if (!visitor || !societyId) return
    setActionBusy(true)
    setProfileError(null)
    setNotice(null)
    try {
      const hasVerifiedHouses = visitor.verifiedHouses.length > 0
      const canGeneralReturn = !hasVerifiedHouses && visitor.isGeneralVisitor && visitor.otpVerified

      if (!hasVerifiedHouses && !canGeneralReturn) {
        setProfileError(
          'No flat has accepted this visitor yet. Start a new visit request from Guard Home.',
        )
        return
      }

      const { visit } = await createVisit({
        societyId,
        visitorId: visitor.id,
        visitorName: visitor.name,
        visitorPhone: visitor.phone,
        purpose: visitor.occupation || visitor.purpose || 'Visitor',
        visitType: hasVerifiedHouses ? 'houses' : 'general',
        houses: hasVerifiedHouses
          ? visitor.verifiedHouses.map((h) => ({ block: h.block, flat: h.flat }))
          : [],
        visitorPhotoPath: visitor.photoUrl,
      })

      await markIn({ visitId: visit.id })
      await loadProfile()

      if (hasVerifiedHouses) {
        try {
          const pushRes = await sendVisitPush({ visitId: visit.id, event: 'return_in' })
          setNotice(formatPushNotice(pushRes, 'IN'))
        } catch (pushErr) {
          setNotice(
            `Marked IN, but push alert could not be sent: ${pushErr?.message || 'Unknown error.'}`,
          )
        }
      } else {
        setNotice('Marked IN (general visit — no resident push sent).')
      }
    } catch (err) {
      setProfileError(err?.message || 'Could not mark visitor IN.')
      await loadProfile()
    } finally {
      setActionBusy(false)
    }
  }

  async function handleMarkOut() {
    if (!visitor?.activeVisit) return
    const active = visitor.activeVisit
    setActionBusy(true)
    setProfileError(null)
    setNotice(null)
    try {
      await markOut({ visitId: active.id })
      await loadProfile()

      if (active.visitType === 'houses' && visitor.verifiedHouses.length > 0) {
        try {
          const pushRes = await sendVisitPush({ visitId: active.id, event: 'return_out' })
          setNotice(formatPushNotice(pushRes, 'OUT'))
        } catch (pushErr) {
          setNotice(
            `Marked OUT, but push alert could not be sent: ${pushErr?.message || 'Unknown error.'}`,
          )
        }
      } else {
        setNotice('Marked OUT.')
      }
    } catch (err) {
      setProfileError(err?.message || 'Could not mark visitor OUT.')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleVerifyOtpSubmit(event) {
    event.preventDefault()
    if (!visitor) return
    const cleanOtp = otpInput.replace(/\D/g, '')
    if (cleanOtp !== SIMULATED_OTP) {
      setOtpError(`Incorrect OTP. Simulated OTP for testing is ${SIMULATED_OTP}.`)
      return
    }
    setActionBusy(true)
    setOtpError(null)
    setNotice(null)
    try {
      await markVisitorOtpVerified({ visitorId: visitor.id })
      setShowOtpForm(false)
      setOtpInput('')
      await loadProfile()
      setNotice('Visitor phone OTP verified.')
    } catch (err) {
      setOtpError(err?.message || 'Could not verify visitor OTP.')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleConfirmRemove() {
    if (!visitor) return
    setActionBusy(true)
    setProfileError(null)
    try {
      await removeVisitor({ visitorId: visitor.id })
      navigate('/guard/visitor', { replace: true })
    } catch (err) {
      setProfileError(err?.message || 'Could not remove visitor profile.')
      setActionBusy(false)
    }
  }

  const badge = visitor ? getVisitorBadge(visitor) : null
  const isInside = Boolean(visitor?.activeVisit)
  const canReturnInHouses = Boolean(visitor && visitor.verifiedHouses.length > 0)
  const canReturnInGeneral = Boolean(
    visitor && !canReturnInHouses && visitor.isGeneralVisitor && visitor.otpVerified,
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
        <div className="relative mx-auto w-full max-w-2xl flex items-center gap-3.5">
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
              Visitor Profile
            </h1>
          </div>
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-2xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        {!isOnShift ? (
          <p className="rounded-2xl bg-white border-2 border-[#BAE6FD] px-5 py-6 text-center text-xl font-bold text-[#0B1F3A] shadow-lg shadow-[#0B1F3A]/8">
            You are off shift
          </p>
        ) : !visitorId ? (
          <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-4">
            <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
              Saved Visitor Profiles
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                loadSearch(searchQuery)
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="search"
                placeholder="Search by name or phone (e.g. Maid Sunita)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="min-h-14 flex-1 min-w-0 rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-semibold text-[#0B1F3A] placeholder:text-[#334E6F]/60 placeholder:font-medium focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="min-h-14 rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition"
                >
                  Clear
                </button>
              )}
            </form>

            {searchError && (
              <p
                role="alert"
                className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]"
              >
                {searchError}
              </p>
            )}

            {searchLoading ? (
              <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
                Searching profiles...
              </p>
            ) : results.length === 0 ? (
              <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-lg font-medium text-[#334E6F]">
                No saved visitor profiles matched.
              </p>
            ) : (
              <ul className="flex flex-col gap-3.5">
                {results.map((item) => {
                  const itemBadge = getVisitorBadge(item)
                  return (
                    <li
                      key={item.id}
                      className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex gap-3.5 items-start"
                    >
                      <VisitorPhoto
                        path={item.photoUrl}
                        alt={item.name}
                        className="w-20 h-20 object-cover rounded-2xl border-2 border-[#7DD3FC] bg-white shrink-0"
                      />
                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        <p className="text-xl font-extrabold text-[#0B1F3A] break-words">
                          <strong>{item.name}</strong>
                          {item.occupation ? ` — ${item.occupation}` : ''}
                        </p>
                        <p className="text-base font-medium text-[#334E6F]">
                          Phone: {item.phone || 'Not provided'}
                        </p>
                        <div className="flex gap-2 items-center flex-wrap">
                          {itemBadge && <span className={itemBadge.className}>{itemBadge.label}</span>}
                          <span className="inline-flex items-center rounded-full bg-white border border-[#7DD3FC] px-3 py-0.5 text-sm font-bold text-[#0B1F3A]">
                            {item.activeVisit ? 'Status: Inside' : 'Status: Outside'}
                          </span>
                          {item.isGeneralVisitor && (
                            <span className="inline-flex items-center rounded-full bg-[#E0F2FE] px-3 py-0.5 text-sm font-bold text-[#0B1F3A]">
                              General visitor
                            </span>
                          )}
                        </div>
                        <Link
                          to={`/guard/visitor/${item.id}`}
                          className="mt-1 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#0B1F3A] px-4 py-2 text-base font-bold text-white hover:bg-[#132F55] transition"
                        >
                          Open profile
                        </Link>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-4">
            {profileLoading && (
              <p className="rounded-2xl bg-white border border-[#BAE6FD] px-5 py-4 text-lg font-medium text-[#334E6F] shadow-lg shadow-[#0B1F3A]/8">
                Loading visitor profile...
              </p>
            )}
            {profileError && (
              <p
                role="alert"
                className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
              >
                {profileError}
              </p>
            )}
            {notice && (
              <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A]">
                {notice}
              </p>
            )}

            {!profileLoading && visitor && (
              <>
                <div className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-4">
                  <VisitorPhoto
                    path={visitor.photoUrl}
                    alt={visitor.name}
                    className="w-44 h-44 object-cover rounded-3xl border-4 border-[#BAE6FD] bg-[#F0F7FF] shadow-md mx-auto"
                  />
                  <div className="flex gap-2.5 items-center justify-center flex-wrap">
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B1F3A] text-center">
                      {visitor.name}
                    </h2>
                    {badge && <span className={badge.className}>{badge.label}</span>}
                  </div>

                  <div className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex flex-col gap-2 text-base sm:text-lg text-[#0B1F3A]">
                    <p>
                      <strong>Occupation:</strong> {visitor.occupation || visitor.purpose || 'Not specified'}
                    </p>
                    <p>
                      <strong>Phone:</strong> {visitor.phone || 'Not provided'}
                    </p>
                    <p>
                      <strong>OTP:</strong> {visitor.otpVerified ? 'Verified' : 'Pending'}
                    </p>
                    <p>
                      <strong>Current status:</strong>{' '}
                      {isInside
                        ? `Inside (since ${formatDateTime(visitor.activeVisit.inAt || visitor.activeVisit.createdAt)})`
                        : 'Outside'}
                    </p>
                    {visitor.verifiedHouses.length > 0 ? (
                      <p>
                        <strong>Accepted flats:</strong>{' '}
                        {visitor.verifiedHouses.map((h) => `${h.block}-${h.flat}`).join(', ')}
                      </p>
                    ) : visitor.isGeneralVisitor ? (
                      <p>
                        <strong>Type:</strong> General visitor (no approving flat; OTP required for IN)
                      </p>
                    ) : (
                      <p>
                        <strong>Accepted flats:</strong> None yet
                      </p>
                    )}
                  </div>

                  {isInside ? (
                    <button
                      type="button"
                      onClick={handleMarkOut}
                      disabled={actionBusy}
                      className="min-h-16 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#0B1F3A] px-6 py-4 text-2xl font-extrabold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {actionBusy ? 'Updating...' : 'OUT'}
                    </button>
                  ) : canReturnInHouses || canReturnInGeneral ? (
                    <button
                      type="button"
                      onClick={handleReturnIn}
                      disabled={actionBusy}
                      className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-2xl font-extrabold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {actionBusy ? 'Updating...' : 'IN'}
                    </button>
                  ) : visitor.isGeneralVisitor && !visitor.otpVerified ? (
                    <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]">
                      Verify OTP below before marking this general visitor IN.
                    </p>
                  ) : (
                    <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
                      No flat has accepted this visitor yet. Create a first-time visit request from{' '}
                      <Link to="/guard" className="font-extrabold underline decoration-2">
                        Guard Home
                      </Link>
                      .
                    </p>
                  )}
                </div>

                {!visitor.otpVerified && (
                  <div className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-3">
                    {!showOtpForm ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowOtpForm(true)
                          setOtpError(null)
                        }}
                        disabled={actionBusy}
                        className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition disabled:opacity-50"
                      >
                        Verify OTP
                      </button>
                    ) : (
                      <form onSubmit={handleVerifyOtpSubmit} className="flex flex-col gap-3">
                        <p className="text-base sm:text-lg font-semibold text-[#334E6F]">
                          Simulated OTP: {SIMULATED_OTP}
                        </p>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="Enter 6-digit OTP"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value)}
                          disabled={actionBusy}
                          required
                          className="h-16 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 text-center text-3xl font-extrabold tracking-[0.28em] sm:tracking-[0.4em] tabular-nums text-[#0B1F3A] placeholder:text-lg placeholder:font-medium placeholder:tracking-normal placeholder:text-[#334E6F]/60 focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
                        />
                        {otpError && (
                          <p
                            role="alert"
                            className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base font-bold text-[#0B1F3A]"
                          >
                            {otpError}
                          </p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="submit"
                            disabled={actionBusy}
                            className="min-h-14 rounded-2xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white hover:bg-[#132F55] transition disabled:opacity-50"
                          >
                            {actionBusy ? 'Verifying...' : 'Confirm OTP'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowOtpForm(false)
                              setOtpInput('')
                              setOtpError(null)
                            }}
                            disabled={actionBusy}
                            className="min-h-14 rounded-2xl bg-white border-2 border-[#0B1F3A]/25 px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {residents.length > 0 && (
                  <div className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-3">
                    <h3 className="text-xl font-extrabold text-[#0B1F3A]">Call resident</h3>
                    <ul className="flex flex-col gap-2.5">
                      {residents.map((resident) => (
                        <li key={`${resident.houseId}-${resident.userId}`}>
                          {resident.phone ? (
                            <a
                              href={`tel:${resident.phone}`}
                              className="flex min-h-14 items-center gap-3 rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition break-words"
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
                                Call {resident.name} ({resident.block}-{resident.flat}: {resident.phone})
                              </span>
                            </a>
                          ) : (
                            <span className="block rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-3 text-base font-medium text-[#334E6F]">
                              {resident.name} ({resident.block}-{resident.flat}) — phone not available
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-3">
                  {!confirmRemove ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(true)}
                      disabled={actionBusy}
                      className="min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50"
                    >
                      Remove profile
                    </button>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <p className="rounded-2xl bg-[#F0F7FF] border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]">
                        Remove {visitor.name}&apos;s saved profile? Past visit logs are kept.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={handleConfirmRemove}
                          disabled={actionBusy}
                          className="min-h-14 rounded-2xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white hover:bg-[#132F55] transition disabled:opacity-50"
                        >
                          {actionBusy ? 'Removing...' : 'Confirm remove'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(false)}
                          disabled={actionBusy}
                          className="min-h-14 rounded-2xl bg-white border-2 border-[#0B1F3A]/25 px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        <div className="flex flex-col gap-3">
          <nav className="flex flex-col gap-3">
            {visitorId && (
              <Link
                to="/guard/visitor"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
              >
                All Saved Visitors
              </Link>
            )}
            <Link
              to="/guard"
              className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
            >
              Back to Guard Home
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
