import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import GuardShell from '../../components/guard/GuardShell.jsx'
import { formatShortDateTime, translateOccupation } from '../../components/guard/guardHelpers.js'
import { GuardShieldIcon, PendingStatusBadge, PhoneGlyph } from '../../components/guard/GuardIcons.jsx'
import VisitorPhoto from '../../components/VisitorPhoto.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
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
  if (hasVerifiedHouse && visitor?.otpVerified) return 'green'
  if (hasVerifiedHouse) return 'gold'
  return 'pending'
}

export default function VisitorProfile() {
  const { visitorId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { user, refreshUser } = useAuth()
  const { lang, t, trErr } = useLanguage()
  const openedFromLive = location.state?.from === 'live'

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
        setProfileError(t('gui.errProfileNotFound'))
        return
      }
      if (isOnShift && loaded.verifiedHouses.length > 0) {
        const { residents: rows } = await listVerifiedResidents({ visitorId: loaded.id })
        setResidents(rows || [])
      } else {
        setResidents([])
      }
    } catch (err) {
      setProfileError(trErr(err?.message, 'gui.errLoadProfile'))
    } finally {
      setProfileLoading(false)
    }
  }, [isApprovedGuard, isOnShift, visitorId, t, trErr])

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
          if (!cancelled) setSearchError(trErr(err?.message, 'gui.errSearchProfiles'))
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false)
        })
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [isApprovedGuard, visitorId, societyId, searchQuery, trErr])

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
          setProfileError(t('gui.errProfileNotFound'))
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
        if (!cancelled) setProfileError(trErr(err?.message, 'gui.errLoadProfile'))
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isApprovedGuard, isOnShift, visitorId, t, trErr])

  async function handleReturnIn() {
    if (!visitor || !societyId) return
    setActionBusy(true)
    setProfileError(null)
    setNotice(null)
    try {
      const hasVerifiedHouses = visitor.verifiedHouses.length > 0
      const canGeneralReturn = !hasVerifiedHouses && visitor.isGeneralVisitor && visitor.otpVerified

      if (!hasVerifiedHouses && !canGeneralReturn) {
        setProfileError(t('gui.errNoApprovedFlat'))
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
        setNotice(t('gui.noticeMarkedInPush'))
      } else {
        setNotice(t('gui.noticeMarkedInGen'))
      }
    } catch (err) {
      setProfileError(trErr(err?.message, 'gui.errMarkIn'))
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
        setNotice(t('gui.noticeMarkedOutPush'))
      } else {
        setNotice(t('gui.noticeMarkedOut'))
      }
    } catch (err) {
      setProfileError(trErr(err?.message, 'gui.errMarkOut'))
    } finally {
      setActionBusy(false)
    }
  }

  async function handleVerifyOtpSubmit(event) {
    event.preventDefault()
    if (!visitor) return
    const cleanOtp = otpInput.replace(/\D/g, '')
    if (cleanOtp !== SIMULATED_OTP) {
      setOtpError(t('gui.errIncorrectOtp'))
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
      setNotice(t('gui.otpVerified'))
    } catch (err) {
      setOtpError(trErr(err?.message, 'gui.errVerifyOtp'))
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
      setProfileError(trErr(err?.message, 'gui.errRemoveProfile'))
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
            <h2 className="text-[18px] font-bold text-[#0B1F3A]">{t('gui.tabSavedVisitors')}</h2>
            {!isOnShift && (
              <span className="rounded-full bg-[#DCEEFF] border border-[#93C5FD] px-2.5 py-0.5 text-[10px] font-bold text-[#0B1F3A]">
                {t('gui.readOnly')}
              </span>
            )}
          </div>

          <div className="shrink-0 flex gap-2">
            <input
              type="search"
              placeholder={t('gui.searchSavedPlaceholder')}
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
                {t('common.clear')}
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
              <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">{t('gui.searching')}</p>
            ) : results.length === 0 ? (
              <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">
                {t('gui.noSavedMatch')}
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
                        {itemShield === 'green' || itemShield === 'gold' ? (
                          <GuardShieldIcon variant={itemShield} className="w-4 h-[18px] shrink-0" />
                        ) : (
                          <PendingStatusBadge />
                        )}
                      </div>
                      <p className="text-xs text-[#0B1F3A]/75 truncate">
                        {translateOccupation(item.occupation || item.purpose, t) ||
                          t('gui.visitorFallback')}{' '}
                        · <span className="tabular-nums">{item.phone || t('gui.noPhone')}</span>
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.activeVisit
                          ? 'bg-[#16a34a] text-white'
                          : 'bg-[#DCEEFF] text-[#0B1F3A]'
                      }`}
                    >
                      {item.activeVisit ? t('status.inside') : t('status.outside')}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate('/guard', { state: { view: 'home' } })}
            className="shrink-0 w-full rounded-[12px] border-2 border-[#16a34a] bg-[#16a34a] text-white py-2.5 px-4 text-sm font-bold hover:brightness-95 active:scale-[0.99] transition"
          >
            {t('gui.backToHome')}
          </button>
        </main>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3">
            {!isOnShift && (
              <p className="rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-2 text-xs font-semibold text-[#0B1F3A]">
                {t('gui.offShiftViewOnly')}
              </p>
            )}
            {profileLoading && (
              <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">
                {t('gui.loadingProfile')}
              </p>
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
                      {shieldVariant === 'green' || shieldVariant === 'gold' ? (
                        <GuardShieldIcon variant={shieldVariant} className="w-5 h-6 shrink-0" />
                      ) : (
                        <PendingStatusBadge />
                      )}
                    </div>
                    <p className="text-xs font-medium text-[#0B1F3A]/80">
                      {translateOccupation(visitor.occupation || visitor.purpose, t) ||
                        t('gui.visitorFallback')}
                    </p>
                    <p className="text-xs font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
                      {visitor.phone || t('gui.phoneNotProvided')}
                    </p>
                  </div>
                </div>

                <div className="rounded-[14px] bg-[#DCEEFF] border border-[#93C5FD] p-3 text-xs flex flex-col gap-1.5 text-[#0B1F3A]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{t('gui.otpStatus')}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        visitor.otpVerified
                          ? 'bg-[#16a34a] text-white'
                          : 'bg-[#c62828] text-white'
                      }`}
                    >
                      {visitor.otpVerified ? t('status.verified') : t('status.pending')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{t('gui.currentStatus')}</span>
                    <span className="font-semibold">
                      {isInside
                        ? t('gui.insideSince', {
                            time: formatShortDateTime(
                              visitor.activeVisit.inAt || visitor.activeVisit.createdAt,
                              lang,
                            ),
                          })
                        : t('status.outside')}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold shrink-0">{t('gui.approvedFlats')}</span>
                    <span className="font-semibold text-right">
                      {visitor.verifiedHouses.length > 0
                        ? visitor.verifiedHouses.map((h) => `${h.block}-${h.flat}`).join(', ')
                        : visitor.isGeneralVisitor
                          ? t('gui.generalVisit')
                          : t('gui.noneYet')}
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
                        className="w-full rounded-[10px] border-2 border-[#0B1F3A] bg-[#0B1F3A] py-2 text-xs font-bold text-white hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50"
                      >
                        {t('gui.verifyOtpBtn')}
                      </button>
                    ) : (
                      <form onSubmit={handleVerifyOtpSubmit} className="flex flex-col gap-2">
                        <p className="text-xs font-medium text-[#0B1F3A]/80">
                          {t('gui.enterVisitorOtp')}
                        </p>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpInput}
                          onChange={(e) =>
                            setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder={t('gui.otpPlaceholder')}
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
                            {actionBusy ? t('gui.verifying') : t('gui.confirmOtp')}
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
                            {t('common.cancel')}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Verified residents call list */}
                {residents.length > 0 && (
                  <div className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-3 flex flex-col gap-2">
                    <p className="text-xs font-bold text-[#0B1F3A]">{t('gui.callResident')}</p>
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
                            {r.name} ({r.block}-{r.flat}) — {t('gui.noPhone')}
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
                        {t('gui.removeProfile')}
                      </button>
                    ) : (
                      <div className="rounded-[12px] bg-red-50 border border-red-400 p-2.5 flex flex-col gap-2">
                        <p className="text-xs font-semibold text-[#c62828]">
                          {t('gui.confirmRemovePrompt', { name: visitor.name })}
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={handleConfirmRemove}
                            disabled={actionBusy}
                            className="flex-1 rounded-[10px] bg-[#c62828] py-1.5 text-xs font-bold text-white disabled:opacity-50"
                          >
                            {actionBusy ? t('gui.removing') : t('gui.confirmRemove')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemove(false)}
                            className="flex-1 rounded-[10px] border border-[#93C5FD] bg-white py-1.5 text-xs font-semibold text-[#0B1F3A]"
                          >
                            {t('common.cancel')}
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
                {actionBusy ? t('gui.updating') : t('gui.markOut')}
              </button>
            )}
            {isOnShift && visitor && !isInside && (canReturnInHouses || canReturnInGeneral) && (
              <button
                type="button"
                onClick={handleReturnIn}
                disabled={actionBusy}
                className="w-full rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 text-[15px] font-bold disabled:opacity-50"
              >
                {actionBusy ? t('gui.updating') : t('gui.markIn')}
              </button>
            )}
            <div className="flex gap-2">
              {openedFromLive ? (
                <button
                  type="button"
                  onClick={() => navigate('/guard', { state: { view: 'live' } })}
                  className="flex-1 rounded-[12px] border-2 border-[#16a34a] bg-[#16a34a] text-white py-2 text-xs font-bold hover:brightness-95 active:scale-[0.99] transition"
                >
                  {t('common.back')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('/guard/visitor')}
                    className="flex-1 rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2 text-xs font-bold"
                  >
                    {t('gui.allSavedVisitors')}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/guard', { state: { view: 'home' } })}
                    className="flex-1 rounded-[12px] border-2 border-[#16a34a] bg-[#16a34a] text-white py-2 text-xs font-bold hover:brightness-95 active:scale-[0.99] transition"
                  >
                    {t('gui.backToHome')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </GuardShell>
  )
}
