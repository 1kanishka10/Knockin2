import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import GuardShell from '../../components/guard/GuardShell.jsx'
import { formatShortDateTime } from '../../components/guard/guardHelpers.js'
import { GuardShieldIcon, PhoneGlyph } from '../../components/guard/GuardIcons.jsx'
import VisitorPhoto from '../../components/VisitorPhoto.jsx'
import { useAuth } from '../../context/authHelpers.js'
import {
  createVisit,
  findVisitor,
  getMyGuardShifts,
  getVisitorProfile,
  listVerifiedResidents,
  markIn,
  markOut,
  markVisitorOtpVerified,
  removeVisitor,
  sendVisitPush,
} from '../../services/index.js'

const SIMULATED_OTP = '123456'

function getShieldVariant(visitor) {
  const hasVerifiedHouse = (visitor?.verifiedHouses?.length || 0) > 0
  if (!hasVerifiedHouse && !visitor?.otpVerified) return null
  if (hasVerifiedHouse && visitor?.otpVerified) return 'green'
  if (hasVerifiedHouse) return 'gold'
  return 'green'
}

export default function VisitorProfile() {
  const { visitorId } = useParams()
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()

  const isApprovedGuard = user?.role === 'guard' && user?.membershipStatus === 'approved'
  const isOnShift = Boolean(user?.isOnShift)
  const societyId = user?.societyId || null

  const [shifts, setShifts] = useState([])

  // Search / browse state (/guard/visitor)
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

  // Inline OTP verification
  const [showOtpForm, setShowOtpForm] = useState(false)
  const [otpInput, setOtpInput] = useState('')
  const [otpError, setOtpError] = useState(null)

  // Inline remove confirmation
  const [confirmRemove, setConfirmRemove] = useState(false)

  const loadShifts = useCallback(async () => {
    try {
      const res = await getMyGuardShifts()
      setShifts(res.shifts || [])
    } catch {
      // Ignore shift fetch error in profile view.
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    getMyGuardShifts()
      .then((res) => {
        if (!cancelled) setShifts(res.shifts || [])
      })
      .catch(() => {
        // Ignore shift fetch error in profile view.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleRefreshShift = useCallback(async () => {
    await refreshUser()
    await loadShifts()
  }, [refreshUser, loadShifts])

  const loadProfile = useCallback(async () => {
    if (!isApprovedGuard || !visitorId) return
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
      if (isOnShift && loaded.verifiedHouses.length > 0) {
        const { residents: rows } = await listVerifiedResidents({ visitorId: loaded.id })
        setResidents(rows || [])
      } else {
        setResidents([])
      }
    } catch (err) {
      setProfileError(err?.message || 'Could not load visitor profile.')
    } finally {
      setProfileLoading(false)
    }
  }, [isApprovedGuard, isOnShift, visitorId])

  useEffect(() => {
    if (!isApprovedGuard || visitorId || !societyId) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      setSearchLoading(true)
      setSearchError(null)
      findVisitor({ societyId, query: searchQuery })
        .then(({ visitors }) => {
          if (!cancelled) setResults(visitors || [])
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
  }, [isApprovedGuard, visitorId, societyId, searchQuery])

  useEffect(() => {
    if (!isApprovedGuard || !visitorId) return undefined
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
        if (isOnShift && loaded.verifiedHouses.length > 0) {
          const { residents: rows } = await listVerifiedResidents({ visitorId: loaded.id })
          if (!cancelled) setResidents(rows || [])
        } else {
          setResidents([])
        }
      })
      .catch((err) => {
        if (!cancelled) setProfileError(err?.message || 'Could not load visitor profile.')
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isApprovedGuard, isOnShift, visitorId])

  async function handleReturnIn() {
    if (!visitor || !societyId) return
    setActionBusy(true)
    setProfileError(null)
    setNotice(null)
    try {
      const hasVerifiedHouses = visitor.verifiedHouses.length > 0
      const canGeneralReturn = !hasVerifiedHouses && visitor.isGeneralVisitor && visitor.otpVerified

      if (!hasVerifiedHouses && !canGeneralReturn) {
        setProfileError('No approved flat yet. Create a new visit request from Home.')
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
        sendVisitPush({ visitId: visit.id, event: 'return_in' }).catch(() => {})
        setNotice('Marked IN. Residents notified.')
      } else {
        setNotice('Marked IN (general visit).')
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
        sendVisitPush({ visitId: active.id, event: 'return_out' }).catch(() => {})
        setNotice('Marked OUT. Residents notified.')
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
      setOtpError(`Incorrect OTP. Demo OTP is ${SIMULATED_OTP}.`)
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
      setNotice('OTP verified.')
    } catch (err) {
      setOtpError(err?.message || 'Could not verify OTP.')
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

  const shieldVariant = visitor ? getShieldVariant(visitor) : null
  const isInside = Boolean(visitor?.activeVisit)
  const canReturnInHouses = Boolean(visitor && visitor.verifiedHouses.length > 0)
  const canReturnInGeneral = Boolean(
    visitor && !canReturnInHouses && visitor.isGeneralVisitor && visitor.otpVerified,
  )

  return (
    <GuardShell
      user={user}
      shifts={shifts}
      onRefreshShift={handleRefreshShift}
      activeNav="saved"
    >
      {!visitorId ? (
        <main className="flex-1 min-h-0 flex flex-col gap-3 p-4 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold text-[#0B1F3A]">Saved Visitors</h2>
            {!isOnShift && (
              <span className="rounded-full bg-[#DCEEFF] border border-[#93C5FD] px-2.5 py-0.5 text-[10px] font-bold text-[#0B1F3A]">
                Read Only
              </span>
            )}
          </div>

          <div className="shrink-0 flex gap-2">
            <input
              type="search"
              placeholder="Search by Phone or Name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 min-w-0 rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-medium text-[#0B1F3A] placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="shrink-0 rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-semibold text-[#0B1F3A]"
              >
                Clear
              </button>
            )}
          </div>

          {searchError && (
            <p
              role="alert"
              className="shrink-0 rounded-[12px] bg-red-50 border border-red-400 px-3 py-2 text-xs font-semibold text-[#c62828]"
            >
              {searchError}
            </p>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pr-0.5">
            {searchLoading ? (
              <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">Searching…</p>
            ) : results.length === 0 ? (
              <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">
                No matching saved visitors found.
              </p>
            ) : (
              results.map((item) => {
                const itemShield = getShieldVariant(item)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(`/guard/visitor/${item.id}`)}
                    className="w-full text-left rounded-[14px] border-2 border-[#93C5FD] bg-white p-2.5 flex items-center gap-2.5 hover:bg-[#DCEEFF]/40 active:scale-[0.99] transition"
                  >
                    <VisitorPhoto
                      path={item.photoUrl}
                      alt={item.name}
                      className="w-11 h-11 rounded-[10px] object-cover border border-[#93C5FD] bg-[#DCEEFF] shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-[#0B1F3A] truncate">
                          {item.name}
                        </span>
                        {itemShield && (
                          <GuardShieldIcon variant={itemShield} className="w-4 h-[18px] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-[#0B1F3A]/75 truncate">
                        {item.occupation || item.purpose || 'Visitor'} ·{' '}
                        <span className="tabular-nums">{item.phone || 'No Phone'}</span>
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.activeVisit
                          ? 'bg-[#16a34a] text-white'
                          : 'bg-[#DCEEFF] text-[#0B1F3A]'
                      }`}
                    >
                      {item.activeVisit ? 'Inside' : 'Outside'}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate('/guard', { state: { view: 'home' } })}
            className="shrink-0 w-full rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2.5 px-4 text-sm font-semibold"
          >
            Back to Home
          </button>
        </main>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3">
            {!isOnShift && (
              <p className="rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-2 text-xs font-semibold text-[#0B1F3A]">
                Off shift — view only.
              </p>
            )}
            {profileLoading && (
              <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">Loading profile…</p>
            )}
            {profileError && (
              <p
                role="alert"
                className="rounded-[12px] bg-red-50 border border-red-400 px-3 py-2 text-xs font-semibold text-[#c62828]"
              >
                {profileError}
              </p>
            )}
            {notice && (
              <p className="rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-2 text-xs font-semibold text-[#0B1F3A]">
                {notice}
              </p>
            )}

            {!profileLoading && visitor && (
              <>
                <div className="flex items-center gap-3">
                  <VisitorPhoto
                    path={visitor.photoUrl}
                    alt={visitor.name}
                    className="w-20 h-20 rounded-[14px] object-cover border-2 border-[#93C5FD] bg-[#DCEEFF] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-lg font-bold text-[#0B1F3A] truncate">
                        {visitor.name}
                      </h2>
                      {shieldVariant && (
                        <GuardShieldIcon variant={shieldVariant} className="w-5 h-6 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs font-medium text-[#0B1F3A]/80">
                      {visitor.occupation || visitor.purpose || 'Visitor'}
                    </p>
                    <p className="text-xs font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
                      {visitor.phone || 'Phone not provided'}
                    </p>
                  </div>
                </div>

                <div className="rounded-[14px] bg-[#DCEEFF] border border-[#93C5FD] p-3 text-xs flex flex-col gap-1.5 text-[#0B1F3A]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">OTP Status</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        visitor.otpVerified
                          ? 'bg-[#16a34a] text-white'
                          : 'bg-[#c62828] text-white'
                      }`}
                    >
                      {visitor.otpVerified ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">Current Status</span>
                    <span className="font-semibold">
                      {isInside
                        ? `Inside since ${formatShortDateTime(
                            visitor.activeVisit.inAt || visitor.activeVisit.createdAt,
                          )}`
                        : 'Outside'}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold shrink-0">Approved Flats</span>
                    <span className="font-semibold text-right">
                      {visitor.verifiedHouses.length > 0
                        ? visitor.verifiedHouses.map((h) => `${h.block}-${h.flat}`).join(', ')
                        : visitor.isGeneralVisitor
                          ? 'General Visit'
                          : 'None yet'}
                    </span>
                  </div>
                </div>

                {/* Inline OTP verification */}
                {isOnShift && !visitor.otpVerified && (
                  <div className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-3 flex flex-col gap-2">
                    {!showOtpForm ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowOtpForm(true)
                          setOtpError(null)
                        }}
                        disabled={actionBusy}
                        className="w-full rounded-[10px] border-2 border-[#93C5FD] bg-[#DCEEFF] py-2 text-xs font-bold text-[#0B1F3A] disabled:opacity-50"
                      >
                        Verify OTP (Demo: {SIMULATED_OTP})
                      </button>
                    ) : (
                      <form onSubmit={handleVerifyOtpSubmit} className="flex flex-col gap-2">
                        <p className="text-xs font-medium text-[#0B1F3A]/80">
                          Demo OTP: <strong className="tabular-nums">{SIMULATED_OTP}</strong>
                        </p>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpInput}
                          onChange={(e) =>
                            setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder="6-Digit OTP"
                          className="w-full rounded-[10px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-center text-lg font-bold tracking-[0.25em] tabular-nums text-[#0B1F3A]"
                        />
                        {otpError && (
                          <p role="alert" className="text-xs font-semibold text-[#c62828]">
                            {otpError}
                          </p>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={actionBusy}
                            className="flex-1 rounded-[10px] bg-[#38BDF8] py-2 text-xs font-bold text-[#0B1F3A] disabled:opacity-50"
                          >
                            {actionBusy ? 'Verifying…' : 'Confirm OTP'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowOtpForm(false)
                              setOtpInput('')
                              setOtpError(null)
                            }}
                            className="flex-1 rounded-[10px] border-2 border-[#93C5FD] bg-white py-2 text-xs font-semibold text-[#0B1F3A]"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Verified residents call list */}
                {residents.length > 0 && (
                  <div className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-3 flex flex-col gap-2">
                    <p className="text-xs font-bold text-[#0B1F3A]">Call Resident</p>
                    <div className="flex flex-col gap-1.5">
                      {residents.map((r) =>
                        r.phone ? (
                          <a
                            key={`${r.houseId}-${r.userId}`}
                            href={`tel:${r.phone}`}
                            className="flex items-center gap-2 rounded-[10px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-2 text-xs font-bold text-[#0B1F3A]"
                          >
                            <PhoneGlyph className="w-3.5 h-3.5 text-[#0284C7]" />
                            <span className="truncate">
                              {r.name} ({r.block}-{r.flat})
                            </span>
                            <span className="ml-auto tabular-nums text-[#0B1F3A]/80">
                              {r.phone}
                            </span>
                          </a>
                        ) : (
                          <span
                            key={`${r.houseId}-${r.userId}`}
                            className="rounded-[10px] bg-[#DCEEFF]/50 px-3 py-2 text-xs text-[#0B1F3A]/75"
                          >
                            {r.name} ({r.block}-{r.flat}) — No phone
                          </span>
                        ),
                      )}
                    </div>
                  </div>
                )}

                {/* Remove profile */}
                {isOnShift && (
                  <div className="pt-1">
                    {!confirmRemove ? (
                      <button
                        type="button"
                        onClick={() => setConfirmRemove(true)}
                        disabled={actionBusy}
                        className="w-full rounded-[12px] border-2 border-[#c62828]/50 bg-white py-2 text-xs font-bold text-[#c62828] disabled:opacity-50"
                      >
                        Remove Saved Profile
                      </button>
                    ) : (
                      <div className="rounded-[12px] bg-red-50 border border-red-400 p-2.5 flex flex-col gap-2">
                        <p className="text-xs font-semibold text-[#c62828]">
                          Remove {visitor.name} from saved visitors?
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={handleConfirmRemove}
                            disabled={actionBusy}
                            className="flex-1 rounded-[10px] bg-[#c62828] py-1.5 text-xs font-bold text-white disabled:opacity-50"
                          >
                            {actionBusy ? 'Removing…' : 'Confirm Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemove(false)}
                            className="flex-1 rounded-[10px] border border-[#93C5FD] bg-white py-1.5 text-xs font-semibold text-[#0B1F3A]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Pinned bottom action bar */}
          <div className="shrink-0 p-3 border-t border-[#DCEEFF] bg-white flex flex-col gap-2">
            {isOnShift && visitor && isInside && (
              <button
                type="button"
                onClick={handleMarkOut}
                disabled={actionBusy}
                className="w-full rounded-[12px] border-2 border-[#0B1F3A] bg-[#DCEEFF] text-[#0B1F3A] py-2.5 text-[15px] font-bold disabled:opacity-50"
              >
                {actionBusy ? 'Updating…' : 'Mark Out'}
              </button>
            )}
            {isOnShift && visitor && !isInside && (canReturnInHouses || canReturnInGeneral) && (
              <button
                type="button"
                onClick={handleReturnIn}
                disabled={actionBusy}
                className="w-full rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 text-[15px] font-bold disabled:opacity-50"
              >
                {actionBusy ? 'Updating…' : 'Mark In'}
              </button>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/guard/visitor')}
                className="flex-1 rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2 text-xs font-bold"
              >
                All Saved Visitors
              </button>
              <button
                type="button"
                onClick={() => navigate('/guard', { state: { view: 'home' } })}
                className="flex-1 rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2 text-xs font-bold"
              >
                Home
              </button>
            </div>
          </div>
        </div>
      )}
    </GuardShell>
  )
}
