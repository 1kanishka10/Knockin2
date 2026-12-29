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
    return `${shift.shiftStartTime} - ${shift.shiftEndTime} IST (${t('common.daily')})`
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
              {t('secShift.title')}
            </h1>
          </div>

          {user?.societyName && (
            <p className="self-start rounded-full bg-white/15 border border-[#7DD3FC]/40 px-4 py-1.5 text-base sm:text-lg font-semibold text-white">
              {t('common.society')}: {user.societyName}
            </p>
          )}
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-2xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <div className="[&>div]:rounded-[1.75rem] [&>div]:bg-white [&>div]:border [&>div]:border-[#BAE6FD] [&>div]:p-5 [&>div]:shadow-xl [&>div]:shadow-[#0B1F3A]/10 [&>div]:flex [&>div]:flex-col [&>div]:gap-3.5 [&_p:not([role=alert])]:text-lg [&_p:not([role=alert])]:font-semibold [&_p:not([role=alert])]:text-[#0B1F3A] [&_strong]:inline-block [&_strong]:rounded-xl [&_strong]:bg-[#E0F2FE] [&_strong]:px-3 [&_strong]:py-1 [&_strong]:text-xl [&_strong]:font-extrabold [&_strong]:tracking-wider [&_div.flex.gap-2]:flex-col sm:[&_div.flex.gap-2]:flex-row [&_button]:min-h-14 [&_button]:flex-1 [&_button]:rounded-2xl [&_button]:bg-[#0B1F3A] [&_button]:px-5 [&_button]:py-3 [&_button]:text-lg [&_button]:font-bold [&_button]:text-white [&_button:hover]:bg-[#132F55] [&_a]:flex [&_a]:min-h-14 [&_a]:flex-1 [&_a]:items-center [&_a]:justify-center [&_a]:rounded-2xl [&_a]:bg-[#E0F2FE] [&_a]:border-2 [&_a]:border-[#7DD3FC] [&_a]:px-5 [&_a]:py-3 [&_a]:text-lg [&_a]:font-bold [&_a]:text-[#0B1F3A] [&_a:hover]:bg-[#BAE6FD]">
          <ShareSocietyCode societyName={user?.societyName} societyCode={user?.societyCode} />
        </div>

        <nav className="flex flex-col gap-3">
          <Link
            to="/secretary/join-requests"
            className="flex min-h-14 items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
          >
            {t('secShift.joinRequests')}
          </Link>
          <SignOutButton />
        </nav>

        {feedback && (
          <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A]">
            {t(feedback)}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3.5 text-base sm:text-lg font-bold text-red-800"
          >
            {trErr(error.raw, error.fallback)}
          </p>
        )}

        {loading ? (
          <p className="rounded-2xl bg-white border border-[#BAE6FD] px-5 py-5 text-lg font-medium text-[#334E6F] shadow-lg shadow-[#0B1F3A]/8">
            {t('secShift.loading')}
          </p>
        ) : (
          <>
            <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
                {t('secShift.scheduleTitle')}
              </h2>
              <p className="text-base font-medium text-[#334E6F]">
                {t('secShift.scheduleDesc')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                <button
                  type="button"
                  onClick={() => handleShiftModeChange(3)}
                  disabled={savingShiftMode}
                  aria-pressed={shiftsPerDay === 3}
                  className={
                    shiftsPerDay === 3
                      ? 'flex h-full flex-col items-start gap-2.5 rounded-2xl bg-[#0B1F3A] border-2 border-[#0B1F3A] p-4 text-left text-white shadow-md transition disabled:opacity-60'
                      : 'flex h-full flex-col items-start gap-2.5 rounded-2xl bg-[#F0F7FF] border-2 border-[#7DD3FC] p-4 text-left text-[#0B1F3A] hover:bg-[#E0F2FE] transition disabled:opacity-60'
                  }
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-lg sm:text-xl font-extrabold leading-tight">
                      {t('secShift.mode3Title')}
                    </span>
                    {shiftsPerDay === 3 && (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#38BDF8] text-[#0B1F3A]"
                      >
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                          <path d="M4.5 10.5 8 14l7.5-8" />
                        </svg>
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      shiftsPerDay === 3
                        ? 'text-xs font-bold uppercase tracking-wide text-[#BAE6FD]'
                        : 'text-xs font-bold uppercase tracking-wide text-[#0284C7]'
                    }
                  >
                    {t('secShift.mode3Sub')}
                  </span>
                  <div
                    className={
                      shiftsPerDay === 3
                        ? 'flex flex-col gap-1 text-sm sm:text-base font-semibold text-white/95'
                        : 'flex flex-col gap-1 text-sm sm:text-base font-semibold text-[#334E6F]'
                    }
                  >
                    <span>{t('shift.morning')}</span>
                    <span>{t('shift.evening')}</span>
                    <span>{t('shift.night3')}</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleShiftModeChange(2)}
                  disabled={savingShiftMode}
                  aria-pressed={shiftsPerDay === 2}
                  className={
                    shiftsPerDay === 2
                      ? 'flex h-full flex-col items-start gap-2.5 rounded-2xl bg-[#0B1F3A] border-2 border-[#0B1F3A] p-4 text-left text-white shadow-md transition disabled:opacity-60'
                      : 'flex h-full flex-col items-start gap-2.5 rounded-2xl bg-[#F0F7FF] border-2 border-[#7DD3FC] p-4 text-left text-[#0B1F3A] hover:bg-[#E0F2FE] transition disabled:opacity-60'
                  }
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-lg sm:text-xl font-extrabold leading-tight">
                      {t('secShift.mode2Title')}
                    </span>
                    {shiftsPerDay === 2 && (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#38BDF8] text-[#0B1F3A]"
                      >
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                          <path d="M4.5 10.5 8 14l7.5-8" />
                        </svg>
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      shiftsPerDay === 2
                        ? 'text-xs font-bold uppercase tracking-wide text-[#BAE6FD]'
                        : 'text-xs font-bold uppercase tracking-wide text-[#0284C7]'
                    }
                  >
                    {t('secShift.mode2Sub')}
                  </span>
                  <div
                    className={
                      shiftsPerDay === 2
                        ? 'flex flex-col gap-1 text-sm sm:text-base font-semibold text-white/95'
                        : 'flex flex-col gap-1 text-sm sm:text-base font-semibold text-[#334E6F]'
                    }
                  >
                    <span>{t('shift.day')}</span>
                    <span>{t('shift.night2')}</span>
                  </div>
                </button>
              </div>
            </section>

            <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
                {t('secShift.appointTitle')}
              </h2>
              {members.length === 0 ? (
                <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-base sm:text-lg font-medium text-[#334E6F]">
                  {t('secShift.noMembers')}
                </p>
              ) : (
                <form onSubmit={handleAppoint} className="flex flex-col gap-4">
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">
                      {t('secShift.approvedMember')}
                    </span>
                    <select
                      value={selectedUserId}
                      onChange={(e) => setSelectedUserId(e.target.value)}
                      disabled={submitting}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
                    >
                      {members.map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.name} ({t(`role.${member.role}`)}
                          {member.block && member.flat ? `, ${member.block}-${member.flat}` : ''})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">
                      {t('secShift.shiftIst')}
                    </span>
                    <select
                      value={effectiveShiftSlot}
                      onChange={(e) => setShiftSlot(e.target.value)}
                      disabled={submitting}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
                    >
                      {shiftOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.labelKey)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">
                      {t('secShift.gateName')}
                    </span>
                    <input
                      type="text"
                      value={gateName}
                      onChange={(e) => setGateName(e.target.value)}
                      disabled={submitting}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-1 min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting ? t('secShift.appointing') : t('secShift.appointBtn')}
                  </button>
                </form>
              )}
            </section>

            <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
                {t('secShift.assignedTitle')}
              </h2>
              {shifts.length === 0 ? (
                <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-base sm:text-lg font-medium text-[#334E6F]">
                  {t('secShift.noShifts')}
                </p>
              ) : (
                <ul className="flex flex-col gap-3.5">
                  {shifts.map((shift) => (
                    <li
                      key={shift.id}
                      className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 sm:p-5 flex flex-col gap-2"
                    >
                      <p className="text-xl font-extrabold text-[#0B1F3A] break-words">
                        <strong>{shift.guardName}</strong> — {shift.gateName}
                      </p>
                      {shift.guardPhone && (
                        <p className="text-base sm:text-lg font-medium text-[#334E6F]">
                          {t('common.phone')}: {shift.guardPhone}
                        </p>
                      )}
                      <p className="text-base sm:text-lg font-medium text-[#334E6F]">
                        {formatShiftTime(shift, t)}
                      </p>
                      <p className="text-base font-bold text-[#0B1F3A]">
                        {t('common.active')}: {shift.isActive ? t('common.yes') : t('common.no')}
                      </p>
                      {(shift.changeNote || shift.assignedByName) && (
                        <p className="text-sm sm:text-base font-semibold text-[#0284C7]">
                          {shift.changeNote ||
                            t('secShift.updatedBy', { name: shift.assignedByName })}
                          {shift.updatedAt ? ` (${formatDateTime(shift.updatedAt)})` : ''}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemove(shift.id)}
                        disabled={removingId === shift.id}
                        className="mt-1 min-h-14 w-full rounded-2xl bg-white border-2 border-[#0B1F3A] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#E0F2FE] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {removingId === shift.id ? t('common.removing') : t('common.remove')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
                {t('secShift.requestsTitle')}
              </h2>
              {shiftRequests.length === 0 ? (
                <p className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] px-4 py-4 text-base sm:text-lg font-medium text-[#334E6F]">
                  {t('secShift.noRequests')}
                </p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {shiftRequests.map((req) => (
                    <li
                      key={req.id}
                      className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex flex-col gap-1.5 text-base"
                    >
                      <p className="font-extrabold text-[#0B1F3A] flex flex-wrap items-center gap-2">
                        <span className="uppercase">
                          {req.requestType === 'swap' ? t('gsc.swap') : t('gsc.cover')}
                        </span>
                        <span>
                          {req.requesterGuardName} → {req.targetGuardName}
                        </span>
                        <span
                          className={
                            req.status === 'pending'
                              ? 'inline-flex rounded-full bg-red-600 px-2.5 py-0.5 text-sm font-extrabold uppercase text-white'
                              : 'inline-flex rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-2.5 py-0.5 text-sm font-extrabold uppercase text-[#0B1F3A]'
                          }
                        >
                          {t(`status.${req.status}`)}
                        </span>
                      </p>
                      <p className="text-[#334E6F] font-medium">
                        {req.requesterGateName} ({req.requesterStartTime} - {req.requesterEndTime}{' '}
                        IST)
                        {req.requestType === 'swap' && req.targetStartTime
                          ? ` ⇄ ${req.targetGateName} (${req.targetStartTime} - ${req.targetEndTime} IST)`
                          : ''}
                      </p>
                      {req.note && (
                        <p className="text-[#334E6F]">
                          {t('common.note')}: {req.note}
                        </p>
                      )}
                      {req.responseNote && (
                        <p className="text-[#0B1F3A]">
                          {t('common.reply')}: {req.responseNote}
                        </p>
                      )}
                      <p className="text-sm text-[#334E6F]">
                        {t('secShift.requestedAt', { time: formatDateTime(req.createdAt) })}
                        {req.respondedAt
                          ? ` | ${t('secShift.respondedAt', { time: formatDateTime(req.respondedAt) })}`
                          : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  )
}
