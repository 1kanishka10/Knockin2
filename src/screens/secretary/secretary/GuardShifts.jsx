import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ShareSocietyCode from '../../components/ShareSocietyCode.jsx'
import SignOutButton from '../../components/SignOutButton.jsx'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
import {
  appointGuard,
  getSocietyShiftConfig,
  listApprovedMembers,
  listGuardShiftRequests,
  listGuardShifts,
  removeGuardShift,
  setSocietyShiftCount,
} from '../../services/index.js'

const THREE_SHIFT_OPTIONS = [
  { value: 'morning', labelKey: 'shift.morning' },
  { value: 'evening', labelKey: 'shift.evening' },
  { value: 'night', labelKey: 'shift.night3' },
]

const TWO_SHIFT_OPTIONS = [
  { value: 'day', labelKey: 'shift.day' },
  { value: 'night', labelKey: 'shift.night2' },
]

function formatShiftTime(shift, t) {
  if (shift.shiftStartTime && shift.shiftEndTime) {
    return `${shift.shiftStartTime} - ${shift.shiftEndTime} IST`
  }
  if (shift.shiftStart && shift.shiftEnd) {
    return `${shift.shiftStart} - ${shift.shiftEnd}`
  }
  return t('common.notSet')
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

export default function GuardShifts() {
  const { user } = useAuth()
  const { t, trErr } = useLanguage()
  const societyId = user?.societyId
  const [members, setMembers] = useState([])
  const [shifts, setShifts] = useState([])
  const [shiftRequests, setShiftRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [removingId, setRemovingId] = useState(null)
  const [error, setError] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const [selectedUserId, setSelectedUserId] = useState('')
  const [shiftsPerDay, setShiftsPerDay] = useState(3)
  const [savingShiftMode, setSavingShiftMode] = useState(false)
  const [shiftSlot, setShiftSlot] = useState('morning')
  const [gateName, setGateName] = useState('Main Gate')

  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [mode3Open, setMode3Open] = useState(false)
  const [mode2Open, setMode2Open] = useState(false)
  const [appointOpen, setAppointOpen] = useState(false)
  const [assignedOpen, setAssignedOpen] = useState(false)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [openMenuId, setOpenMenuId] = useState(null)

  const shiftOptions = shiftsPerDay === 2 ? TWO_SHIFT_OPTIONS : THREE_SHIFT_OPTIONS
  const effectiveShiftSlot = shiftOptions.some((opt) => opt.value === shiftSlot)
    ? shiftSlot
    : shiftOptions[0].value

  const loadData = useCallback(async () => {
    if (!societyId) return
    setLoading(true)
    setError(null)
    try {
      const [membersRes, shiftsRes, requestsRes, configRes] = await Promise.all([
        listApprovedMembers({ societyId }),
        listGuardShifts({ societyId }),
        listGuardShiftRequests({ societyId }).catch(() => ({ requests: [] })),
        getSocietyShiftConfig({ societyId }).catch(() => ({ shiftsPerDay: 3 })),
      ])
      setMembers(membersRes.members)
      setShifts(shiftsRes.shifts)
      setShiftRequests(requestsRes.requests || [])
      setShiftsPerDay(configRes.shiftsPerDay === 2 ? 2 : 3)
      setSelectedUserId((current) => current || membersRes.members[0]?.userId || '')
    } catch (err) {
      setError({ raw: err?.message, fallback: 'secShift.errLoad' })
    } finally {
      setLoading(false)
    }
  }, [societyId])

  useEffect(() => {
    if (!societyId) return
    let cancelled = false
    Promise.all([
      listApprovedMembers({ societyId }),
      listGuardShifts({ societyId }),
      listGuardShiftRequests({ societyId }).catch(() => ({ requests: [] })),
      getSocietyShiftConfig({ societyId }).catch(() => ({ shiftsPerDay: 3 })),
    ])
      .then(([membersRes, shiftsRes, requestsRes, configRes]) => {
        if (!cancelled) {
          setMembers(membersRes.members)
          setShifts(shiftsRes.shifts)
          setShiftRequests(requestsRes.requests || [])
          setShiftsPerDay(configRes.shiftsPerDay === 2 ? 2 : 3)
          setSelectedUserId((current) => current || membersRes.members[0]?.userId || '')
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError({ raw: err?.message, fallback: 'secShift.errLoad' })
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
  }, [societyId])

  async function handleShiftModeChange(nextCount) {
    if (!societyId || nextCount === shiftsPerDay) return
    setSavingShiftMode(true)
    setError(null)
    setFeedback(null)
    try {
      const updated = await setSocietyShiftCount({ societyId, shiftsPerDay: nextCount })
      setShiftsPerDay(updated.shiftsPerDay)
      setShiftSlot(updated.shiftsPerDay === 2 ? 'day' : 'morning')
      setFeedback(updated.shiftsPerDay === 2 ? 'secShift.mode2Saved' : 'secShift.mode3Saved')
    } catch (err) {
      setError({ raw: err?.message, fallback: 'secShift.errMode' })
    } finally {
      setSavingShiftMode(false)
    }
  }

  async function handleAppoint(event) {
    event.preventDefault()
    if (!societyId) return
    setSubmitting(true)
    setError(null)
    setFeedback(null)
    try {
      await appointGuard({
        societyId,
        userId: selectedUserId,
        shift: effectiveShiftSlot,
        gateName,
      })
      setFeedback('secShift.appointed')
      await loadData()
    } catch (err) {
      setError({ raw: err?.message, fallback: 'secShift.errAppoint' })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRemove(shiftId) {
    setRemovingId(shiftId)
    setError(null)
    setFeedback(null)
    try {
      await removeGuardShift({ shiftId })
      setFeedback('secShift.removed')
      await loadData()
    } catch (err) {
      setError({ raw: err?.message, fallback: 'secShift.errRemove' })
    } finally {
      setRemovingId(null)
    }
  }

  return (
    <main className="min-h-dvh w-full bg-[#DCEEFF] flex flex-col overflow-x-hidden">
      <header className="bg-[#0B1F3A] px-4 py-3 shadow-md">
        <div className="mx-auto w-full max-w-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-2.5 py-1.5 shadow-sm">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-7 w-auto max-w-[110px] object-contain"
              />
            </div>
            {user?.name && (
              <span className="truncate text-base font-bold text-white">
                {user.name}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 active:scale-95 transition disabled:opacity-50"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-xl px-3 py-3 flex flex-col gap-2.5">
        <div className="[&>div]:rounded-2xl [&>div]:bg-white [&>div]:border [&>div]:border-[#93C5FD] [&>div]:p-3 [&>div]:shadow-sm [&>div]:flex [&>div]:flex-col [&>div]:gap-2 [&_p:not([role=alert])]:flex [&_p:not([role=alert])]:items-center [&_p:not([role=alert])]:justify-between [&_p:not([role=alert])]:gap-2 [&_p:not([role=alert])]:text-sm [&_p:not([role=alert])]:font-bold [&_p:not([role=alert])]:text-[#0B1F3A] [&_strong]:inline-block [&_strong]:rounded-xl [&_strong]:bg-[#FFD700] [&_strong]:text-[#263238] [&_strong]:px-3.5 [&_strong]:py-1 [&_strong]:text-xl [&_strong]:font-extrabold [&_strong]:tracking-widest [&_div.flex.gap-2]:flex-row [&_button]:min-h-10 [&_button]:flex-1 [&_button]:rounded-xl [&_button]:bg-[#0B1F3A] [&_button]:px-3 [&_button]:py-2 [&_button]:text-sm [&_button]:font-bold [&_button]:text-white [&_button:hover]:bg-[#132F55] [&_a]:flex [&_a]:min-h-10 [&_a]:flex-1 [&_a]:items-center [&_a]:justify-center [&_a]:rounded-xl [&_a]:bg-[#DCEEFF] [&_a]:border [&_a]:border-[#93C5FD] [&_a]:px-3 [&_a]:py-2 [&_a]:text-sm [&_a]:font-bold [&_a]:text-[#0B1F3A] [&_a:hover]:bg-[#93C5FD]/40">
          <ShareSocietyCode societyName={user?.societyName} societyCode={user?.societyCode} />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setAssignedOpen((prev) => !prev)}
            className="flex min-h-11 items-center justify-center rounded-2xl bg-[#0B1F3A] px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#132F55] active:scale-[0.99] transition text-center"
          >
            {t('secShift.title')}
          </button>
          <Link
            to="/secretary/join-requests"
            className="flex min-h-11 items-center justify-center rounded-2xl bg-white border border-[#93C5FD] px-3 py-2 text-sm font-bold text-[#0B1F3A] shadow-sm hover:bg-[#93C5FD]/30 active:scale-[0.99] transition text-center"
          >
            {t('secShift.joinRequests')}
          </Link>
        </div>

        {feedback && (
          <p className="rounded-xl bg-white border border-[#38BDF8] px-3 py-2 text-sm font-bold text-[#0B1F3A]">
            {t(feedback)}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 border border-[#DC2626] px-3 py-2 text-sm font-bold text-[#DC2626]"
          >
            {trErr(error.raw, error.fallback)}
          </p>
        )}

        {loading ? (
          <p className="rounded-2xl bg-white border border-[#93C5FD] px-4 py-3 text-sm font-medium text-[#0B1F3A]">
            {t('secShift.loading')}
          </p>
        ) : (
          <>
            {/* Daily Shift Schedule */}
            <section className="rounded-2xl bg-white border border-[#93C5FD] shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setScheduleOpen((v) => !v)}
                aria-expanded={scheduleOpen}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-base font-extrabold text-[#0B1F3A] hover:bg-[#DCEEFF]/50 transition"
              >
                <span>{t('secShift.scheduleTitle')}</span>
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={scheduleOpen ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'}
                  aria-hidden="true"
                >
                  <path d="m6 8 4 4 4-4" />
                </svg>
              </button>
              {scheduleOpen && (
                <div className="px-3 pb-3 flex flex-col gap-2 border-t border-[#DCEEFF] pt-2.5">
                  {/* 3 Shifts row */}
                  <div
                    className={
                      shiftsPerDay === 3
                        ? 'rounded-xl border-2 border-[#0B1F3A] bg-[#93C5FD]/35 overflow-hidden'
                        : 'rounded-xl border border-[#93C5FD] bg-[#DCEEFF]/40 overflow-hidden'
                    }
                  >
                    <div className="flex items-center justify-between px-3 py-2.5 gap-2">
                      <button
                        type="button"
                        onClick={() => handleShiftModeChange(3)}
                        disabled={savingShiftMode}
                        className="flex-1 text-left text-sm font-extrabold text-[#0B1F3A] disabled:opacity-60"
                      >
                        {t('secShift.mode3Title')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode3Open((v) => !v)}
                        aria-expanded={mode3Open}
                        aria-label={t('secShift.mode3Title')}
                        className="p-1 text-[#0B1F3A]"
                      >
                        <svg
                          viewBox="0 0 20 20"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className={mode3Open ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'}
                        >
                          <path d="m6 8 4 4 4-4" />
                        </svg>
                      </button>
                    </div>
                    {mode3Open && (
                      <div className="px-3 pb-2.5 text-xs font-semibold text-[#0B1F3A] flex flex-col gap-0.5 border-t border-[#93C5FD]/50 pt-1.5">
                        <span>{t('shift.morning')}</span>
                        <span>{t('shift.evening')}</span>
                        <span>{t('shift.night3')}</span>
                      </div>
                    )}
                  </div>

                  {/* 2 Shifts row */}
                  <div
                    className={
                      shiftsPerDay === 2
                        ? 'rounded-xl border-2 border-[#0B1F3A] bg-[#93C5FD]/35 overflow-hidden'
                        : 'rounded-xl border border-[#93C5FD] bg-[#DCEEFF]/40 overflow-hidden'
                    }
                  >
                    <div className="flex items-center justify-between px-3 py-2.5 gap-2">
                      <button
                        type="button"
                        onClick={() => handleShiftModeChange(2)}
                        disabled={savingShiftMode}
                        className="flex-1 text-left text-sm font-extrabold text-[#0B1F3A] disabled:opacity-60"
                      >
                        {t('secShift.mode2Title')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode2Open((v) => !v)}
                        aria-expanded={mode2Open}
                        aria-label={t('secShift.mode2Title')}
                        className="p-1 text-[#0B1F3A]"
                      >
                        <svg
                          viewBox="0 0 20 20"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className={mode2Open ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'}
                        >
                          <path d="m6 8 4 4 4-4" />
                        </svg>
                      </button>
                    </div>
                    {mode2Open && (
                      <div className="px-3 pb-2.5 text-xs font-semibold text-[#0B1F3A] flex flex-col gap-0.5 border-t border-[#93C5FD]/50 pt-1.5">
                        <span>{t('shift.day')}</span>
                        <span>{t('shift.night2')}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Appoint Member as Guard */}
            <section className="rounded-2xl bg-white border border-[#93C5FD] shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setAppointOpen((v) => !v)}
                aria-expanded={appointOpen}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-base font-extrabold text-[#0B1F3A] hover:bg-[#DCEEFF]/50 transition"
              >
                <span>{t('secShift.appointTitle')}</span>
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={appointOpen ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'}
                  aria-hidden="true"
                >
                  <path d="m6 8 4 4 4-4" />
                </svg>
              </button>
              {appointOpen && (
                <div className="px-3 pb-3 border-t border-[#DCEEFF] pt-2.5">
                  {members.length === 0 ? (
                    <p className="rounded-xl bg-[#DCEEFF]/50 border border-[#93C5FD] px-3 py-2.5 text-sm font-medium text-[#0B1F3A]">
                      {t('secShift.noMembers')}
                    </p>
                  ) : (
                    <form onSubmit={handleAppoint} className="flex flex-col gap-2.5">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-bold text-[#0B1F3A]">
                          {t('secShift.approvedMember')}
                        </span>
                        <select
                          value={selectedUserId}
                          onChange={(e) => setSelectedUserId(e.target.value)}
                          disabled={submitting}
                          required
                          className="min-h-10 w-full rounded-xl border border-[#93C5FD] bg-[#DCEEFF]/40 px-3 py-2 text-sm font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none disabled:opacity-60"
                        >
                          {members.map((member) => (
                            <option key={member.userId} value={member.userId}>
                              {member.name} ({t(`role.${member.role}`)}
                              {member.block && member.flat ? `, ${member.block}-${member.flat}` : ''})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-bold text-[#0B1F3A]">
                          {t('secShift.shiftIst')}
                        </span>
                        <select
                          value={effectiveShiftSlot}
                          onChange={(e) => setShiftSlot(e.target.value)}
                          disabled={submitting}
                          required
                          className="min-h-10 w-full rounded-xl border border-[#93C5FD] bg-[#DCEEFF]/40 px-3 py-2 text-sm font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none disabled:opacity-60"
                        >
                          {shiftOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {t(opt.labelKey)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-bold text-[#0B1F3A]">
                          {t('secShift.gateName')}
                        </span>
                        <input
                          type="text"
                          value={gateName}
                          onChange={(e) => setGateName(e.target.value)}
                          disabled={submitting}
                          required
                          className="min-h-10 w-full rounded-xl border border-[#93C5FD] bg-[#DCEEFF]/40 px-3 py-2 text-sm font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none disabled:opacity-60"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="mt-1 min-h-11 w-full rounded-xl bg-[#0B1F3A] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {submitting ? t('secShift.appointing') : t('secShift.appointBtn')}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </section>

            {/* Assigned Shifts */}
            <section className="rounded-2xl bg-white border border-[#93C5FD] shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setAssignedOpen((v) => !v)}
                aria-expanded={assignedOpen}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-base font-extrabold text-[#0B1F3A] hover:bg-[#DCEEFF]/50 transition"
              >
                <span>{t('secShift.assignedTitle')}</span>
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={assignedOpen ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'}
                  aria-hidden="true"
                >
                  <path d="m6 8 4 4 4-4" />
                </svg>
              </button>
              {assignedOpen && (
                <div className="px-3 pb-3 border-t border-[#DCEEFF] pt-2.5">
                  {shifts.length === 0 ? (
                    <p className="rounded-xl bg-[#DCEEFF]/50 border border-[#93C5FD] px-3 py-2.5 text-sm font-medium text-[#0B1F3A]">
                      {t('secShift.noShifts')}
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {shifts.map((shift) => (
                        <li
                          key={shift.id}
                          className="relative rounded-xl bg-[#DCEEFF]/40 border border-[#93C5FD] p-3 flex flex-col gap-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-extrabold text-[#0B1F3A] break-words">
                              {shift.guardName} — {shift.gateName}
                            </p>
                            <div className="relative shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenMenuId((cur) => (cur === shift.id ? null : shift.id))
                                }
                                aria-label="Shift options"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#0B1F3A] hover:bg-[#93C5FD]/40"
                              >
                                <svg
                                  viewBox="0 0 20 20"
                                  fill="currentColor"
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                >
                                  <circle cx="10" cy="4" r="1.5" />
                                  <circle cx="10" cy="10" r="1.5" />
                                  <circle cx="10" cy="16" r="1.5" />
                                </svg>
                              </button>
                              {openMenuId === shift.id && (
                                <div className="absolute right-0 top-8 z-10 min-w-[110px] rounded-xl bg-white border border-[#93C5FD] shadow-lg p-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null)
                                      handleRemove(shift.id)
                                    }}
                                    disabled={removingId === shift.id}
                                    className="w-full rounded-lg px-3 py-1.5 text-left text-xs font-bold text-[#DC2626] hover:bg-red-50 disabled:opacity-50"
                                  >
                                    {removingId === shift.id
                                      ? t('common.removing')
                                      : t('common.remove')}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                          {shift.guardPhone && (
                            <p className="text-xs font-medium text-[#0B1F3A]">
                              {t('common.phone')}: {shift.guardPhone}
                            </p>
                          )}
                          <p className="text-xs font-medium text-[#0B1F3A]">
                            {formatShiftTime(shift, t)}
                          </p>
                          <p className="text-xs font-bold text-[#0B1F3A]">
                            {t('common.active')}: {shift.isActive ? t('common.yes') : t('common.no')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            {/* Shift Requests */}
            <section className="rounded-2xl bg-white border border-[#93C5FD] shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setRequestsOpen((v) => !v)}
                aria-expanded={requestsOpen}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-base font-extrabold text-[#0B1F3A] hover:bg-[#DCEEFF]/50 transition"
              >
                <span>{t('secShift.requestsTitle')}</span>
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={requestsOpen ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'}
                  aria-hidden="true"
                >
                  <path d="m6 8 4 4 4-4" />
                </svg>
              </button>
              {requestsOpen && (
                <div className="px-3 pb-3 border-t border-[#DCEEFF] pt-2.5">
                  {shiftRequests.length === 0 ? (
                    <p className="rounded-xl bg-[#DCEEFF]/50 border border-[#93C5FD] px-3 py-2.5 text-sm font-medium text-[#0B1F3A]">
                      {t('secShift.noRequests')}
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {shiftRequests.map((req) => (
                        <li
                          key={req.id}
                          className="rounded-xl bg-[#DCEEFF]/40 border border-[#93C5FD] p-3 flex flex-col gap-1 text-xs"
                        >
                          <p className="font-extrabold text-[#0B1F3A] flex flex-wrap items-center gap-1.5">
                            <span className="uppercase">
                              {req.requestType === 'swap' ? t('gsc.swap') : t('gsc.cover')}
                            </span>
                            <span>
                              {req.requesterGuardName} → {req.targetGuardName}
                            </span>
                            <span
                              className={
                                req.status === 'pending'
                                  ? 'inline-flex rounded-full bg-[#DC2626] px-2 py-0.5 text-[11px] font-extrabold uppercase text-white'
                                  : 'inline-flex rounded-full bg-[#93C5FD]/40 px-2 py-0.5 text-[11px] font-extrabold uppercase text-[#0B1F3A]'
                              }
                            >
                              {t(`status.${req.status}`)}
                            </span>
                          </p>
                          <p className="text-[#0B1F3A] font-medium">
                            {req.requesterGateName} ({req.requesterStartTime} - {req.requesterEndTime}{' '}
                            IST)
                            {req.requestType === 'swap' && req.targetStartTime
                              ? ` ⇄ ${req.targetGateName} (${req.targetStartTime} - ${req.targetEndTime} IST)`
                              : ''}
                          </p>
                          {req.note && (
                            <p className="text-[#0B1F3A]">
                              {t('common.note')}: {req.note}
                            </p>
                          )}
                          {req.responseNote && (
                            <p className="text-[#0B1F3A]">
                              {t('common.reply')}: {req.responseNote}
                            </p>
                          )}
                          <p className="text-[11px] text-[#0B1F3A]/80">
                            {t('secShift.requestedAt', { time: formatDateTime(req.createdAt) })}
                            {req.respondedAt
                              ? ` | ${t('secShift.respondedAt', { time: formatDateTime(req.respondedAt) })}`
                              : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </>
        )}

        <div className="pt-1">
          <SignOutButton />
        </div>
      </div>
    </main>
  )
}
