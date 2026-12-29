import { useCallback, useEffect, useState } from 'react'
import {
  getSocietyShiftConfig,
  listGuardShiftRequests,
  listSocietyGuards,
  requestShiftCoverOrSwap,
  respondShiftRequest,
  setMyGuardShift,
} from '../services/index.js'

const THREE_SHIFT_OPTIONS = [
  { value: 'morning', label: 'Morning (06:00 - 14:00 IST)' },
  { value: 'evening', label: 'Evening (14:00 - 22:00 IST)' },
  { value: 'night', label: 'Night (22:00 - 06:00 IST)' },
  { value: 'custom', label: 'Custom daily times (IST)' },
]

const TWO_SHIFT_OPTIONS = [
  { value: 'day', label: 'Day (06:00 - 18:00 IST)' },
  { value: 'night', label: 'Night (18:00 - 06:00 IST)' },
  { value: 'custom', label: 'Custom daily times (IST)' },
]

function formatShiftTime(shift) {
  if (shift.shiftStartTime && shift.shiftEndTime) {
    return `${shift.shiftStartTime} - ${shift.shiftEndTime} IST (daily)`
  }
  if (shift.shiftStart && shift.shiftEnd) {
    return `${shift.shiftStart} to ${shift.shiftEnd}`
  }
  return 'Not set'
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

export default function GuardShiftControls({
  societyId,
  userId,
  shifts,
  shiftsLoading,
  onShiftChanged,
}) {
  // Set/change own shift form
  const [shiftsPerDay, setShiftsPerDay] = useState(3)
  const [shiftChoice, setShiftChoice] = useState('morning')
  const [customStart, setCustomStart] = useState('06:00')
  const [customEnd, setCustomEnd] = useState('14:00')
  const [gateName, setGateName] = useState('Main Gate')
  const [savingShift, setSavingShift] = useState(false)
  const [shiftNotice, setShiftNotice] = useState(null)
  const [shiftError, setShiftError] = useState(null)

  const shiftOptions = shiftsPerDay === 2 ? TWO_SHIFT_OPTIONS : THREE_SHIFT_OPTIONS
  const effectiveShiftChoice = shiftOptions.some((opt) => opt.value === shiftChoice)
    ? shiftChoice
    : shiftOptions[0].value

  // Colleague guards & cover/swap requests
  const [guards, setGuards] = useState([])
  const [requests, setRequests] = useState([])
  const [collabLoading, setCollabLoading] = useState(false)
  const [collabError, setCollabError] = useState(null)
  const [collabNotice, setCollabNotice] = useState(null)

  // Request creation form
  const [requestType, setRequestType] = useState('cover')
  const [myShiftId, setMyShiftId] = useState('')
  const [targetGuardId, setTargetGuardId] = useState('')
  const [targetShiftId, setTargetShiftId] = useState('')
  const [requestNote, setRequestNote] = useState('')
  const [sendingRequest, setSendingRequest] = useState(false)

  // Responding to pending requests
  const [responseNotes, setResponseNotes] = useState({})
  const [actingRequestId, setActingRequestId] = useState(null)

  const activeDailyShifts = shifts.filter((s) => s.isActive && s.shiftStartTime && s.shiftEndTime)
  const otherGuards = guards.filter((g) => g.userId !== userId)
  const selectedOtherGuard = otherGuards.find((g) => g.userId === targetGuardId) || null
  const otherGuardShifts = selectedOtherGuard?.shifts || []

  const effectiveMyShiftId =
    activeDailyShifts.some((s) => s.id === myShiftId)
      ? myShiftId
      : activeDailyShifts[0]?.id || ''
  const effectiveTargetGuardId =
    otherGuards.some((g) => g.userId === targetGuardId)
      ? targetGuardId
      : otherGuards[0]?.userId || ''
  const effectiveTargetGuard =
    otherGuards.find((g) => g.userId === effectiveTargetGuardId) || null
  const effectiveOtherShifts = effectiveTargetGuard?.shifts || []
  const effectiveTargetShiftId =
    effectiveOtherShifts.some((s) => s.id === targetShiftId)
      ? targetShiftId
      : effectiveOtherShifts[0]?.id || ''

  const loadCollabData = useCallback(async () => {
    if (!societyId) return
    setCollabLoading(true)
    setCollabError(null)
    try {
      const [guardsRes, requestsRes, configRes] = await Promise.all([
        listSocietyGuards({ societyId }),
        listGuardShiftRequests({ societyId }),
        getSocietyShiftConfig({ societyId }).catch(() => ({ shiftsPerDay: 3 })),
      ])
      setGuards(guardsRes.guards || [])
      setRequests(requestsRes.requests || [])
      setShiftsPerDay(configRes.shiftsPerDay === 2 ? 2 : 3)
    } catch (err) {
      setCollabError(err?.message || 'Could not load guards and shift requests.')
    } finally {
      setCollabLoading(false)
    }
  }, [societyId])

  useEffect(() => {
    if (!societyId) return undefined
    let cancelled = false
    Promise.all([
      listSocietyGuards({ societyId }),
      listGuardShiftRequests({ societyId }),
      getSocietyShiftConfig({ societyId }).catch(() => ({ shiftsPerDay: 3 })),
    ])
      .then(([guardsRes, requestsRes, configRes]) => {
        if (!cancelled) {
          setGuards(guardsRes.guards || [])
          setRequests(requestsRes.requests || [])
          setShiftsPerDay(configRes.shiftsPerDay === 2 ? 2 : 3)
          setCollabError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCollabError(err?.message || 'Could not load guards and shift requests.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [societyId])

  async function handleSaveOwnShift(event) {
    event.preventDefault()
    setSavingShift(true)
    setShiftError(null)
    setShiftNotice(null)
    try {
      await setMyGuardShift({
        societyId,
        shift: effectiveShiftChoice,
        gateName,
        shiftStartTime: effectiveShiftChoice === 'custom' ? customStart : null,
        shiftEndTime: effectiveShiftChoice === 'custom' ? customEnd : null,
      })
      setShiftNotice('Your shift has been updated.')
      if (typeof onShiftChanged === 'function') {
        await onShiftChanged()
      }
      await loadCollabData()
    } catch (err) {
      setShiftError(err?.message || 'Could not update your shift.')
    } finally {
      setSavingShift(false)
    }
  }

  async function handleSendRequest(event) {
    event.preventDefault()
    if (!societyId) return
    setSendingRequest(true)
    setCollabError(null)
    setCollabNotice(null)
    try {
      await requestShiftCoverOrSwap({
        societyId,
        targetGuardId: effectiveTargetGuardId,
        requestType,
        requesterShiftId: effectiveMyShiftId,
        targetShiftId: requestType === 'swap' ? effectiveTargetShiftId : null,
        note: requestNote,
      })
      setRequestNote('')
      setCollabNotice(
        `Pending ${requestType} request sent. It applies only after the other guard accepts.`,
      )
      await loadCollabData()
    } catch (err) {
      setCollabError(err?.message || 'Could not send shift request.')
    } finally {
      setSendingRequest(false)
    }
  }

  async function handleRespond(requestId, decision) {
    setActingRequestId(requestId)
    setCollabError(null)
    setCollabNotice(null)
    try {
      await respondShiftRequest({
        requestId,
        decision,
        note: responseNotes[requestId] || null,
      })
      setResponseNotes((prev) => ({ ...prev, [requestId]: '' }))
      setCollabNotice(
        decision === 'accept'
          ? 'Shift request accepted and applied. The secretary can see this change.'
          : decision === 'decline'
            ? 'Shift request declined.'
            : 'Shift request cancelled.',
      )
      if (decision === 'accept' && typeof onShiftChanged === 'function') {
        await onShiftChanged()
      }
      await loadCollabData()
    } catch (err) {
      setCollabError(err?.message || 'Could not respond to shift request.')
    } finally {
      setActingRequestId(null)
    }
  }

  const incomingPending = requests.filter(
    (r) => r.targetGuardId === userId && r.status === 'pending',
  )
  const otherRequests = requests.filter(
    (r) => !(r.targetGuardId === userId && r.status === 'pending'),
  )

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
        <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3A]">Your shifts</h2>
        {shiftsLoading ? (
          <p className="text-lg font-medium text-[#334E6F]">Loading your shifts...</p>
        ) : shifts.length === 0 ? (
          <p className="text-lg font-medium text-[#334E6F]">
            No shifts assigned yet. Set your shift below.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {shifts.map((shift) => (
              <li
                key={shift.id}
                className="rounded-2xl bg-[#F0F7FF] border-2 border-[#BAE6FD] p-4 flex flex-col gap-1"
              >
                <p className="text-xl font-extrabold text-[#0B1F3A]">
                  <strong>{shift.gateName}</strong>
                </p>
                <p className="text-base sm:text-lg font-medium text-[#334E6F]">
                  {formatShiftTime(shift)}
                </p>
                <p className="text-base font-bold text-[#0B1F3A]">
                  Active: {shift.isActive ? 'Yes' : 'No'}
                </p>
                {shift.changeNote && (
                  <p className="text-sm sm:text-base font-medium text-[#0284C7]">
                    {shift.changeNote}
                    {shift.updatedAt ? ` (${formatDateTime(shift.updatedAt)})` : ''}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={handleSaveOwnShift}
          className="flex flex-col gap-3.5 border-t-2 border-[#BAE6FD] pt-4"
        >
          <h3 className="text-xl font-extrabold text-[#0B1F3A]">Set or change my shift</h3>
          <label className="flex flex-col gap-1.5">
            <span className="text-base sm:text-lg font-bold text-[#0B1F3A]">
              Shift (Asia/Kolkata)
            </span>
            <select
              value={effectiveShiftChoice}
              onChange={(e) => setShiftChoice(e.target.value)}
              disabled={savingShift}
              className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
            >
              {shiftOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {effectiveShiftChoice === 'custom' && (
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-base font-bold text-[#0B1F3A]">Start time</span>
                <input
                  type="time"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  disabled={savingShift}
                  required
                  className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-3 py-2.5 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-base font-bold text-[#0B1F3A]">End time</span>
                <input
                  type="time"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  disabled={savingShift}
                  required
                  className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-3 py-2.5 text-lg font-bold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none"
                />
              </label>
            </div>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-base sm:text-lg font-bold text-[#0B1F3A]">Gate name</span>
            <input
              type="text"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              disabled={savingShift}
              required
              className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-lg font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60"
            />
          </label>

          {shiftNotice && (
            <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base font-bold text-[#0B1F3A]">
              {shiftNotice}
            </p>
          )}
          {shiftError && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base font-bold text-[#0B1F3A]"
            >
              {shiftError}
            </p>
          )}

          <button
            type="submit"
            disabled={savingShift}
            className="min-h-14 w-full rounded-2xl bg-[#0B1F3A] px-6 py-3.5 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {savingShift ? 'Saving shift...' : 'Save my shift'}
          </button>
        </form>
      </section>

      <section className="rounded-[1.75rem] bg-white border border-[#BAE6FD] p-5 sm:p-6 shadow-lg shadow-[#0B1F3A]/8 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3A]">
            Cover or Swap Shift
          </h2>
          <button
            type="button"
            onClick={loadCollabData}
            disabled={collabLoading}
            className="min-h-11 rounded-xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-2 text-base font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition disabled:opacity-50"
          >
            {collabLoading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {collabNotice && (
          <p className="rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 text-base font-bold text-[#0B1F3A]">
            {collabNotice}
          </p>
        )}
        {collabError && (
          <p
            role="alert"
            className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base font-bold text-[#0B1F3A]"
          >
            {collabError}
          </p>
        )}

        {incomingPending.length > 0 && (
          <div className="flex flex-col gap-3">
            <h3 className="text-lg font-extrabold text-[#0B1F3A]">
              Incoming requests (waiting for you)
            </h3>
            <ul className="flex flex-col gap-3">
              {incomingPending.map((req) => {
                const busy = actingRequestId === req.id
                return (
                  <li
                    key={req.id}
                    className="rounded-2xl bg-[#E0F2FE] border-2 border-[#0284C7] p-4 flex flex-col gap-2.5"
                  >
                    <p className="text-lg font-extrabold text-[#0B1F3A]">
                      {req.requesterGuardName} asked to{' '}
                      <span className="uppercase">{req.requestType}</span>
                    </p>
                    <p className="text-base font-semibold text-[#0B1F3A]">
                      Their shift: {req.requesterGateName} ({req.requesterStartTime} -{' '}
                      {req.requesterEndTime} IST)
                    </p>
                    {req.requestType === 'swap' && req.targetStartTime && (
                      <p className="text-base font-semibold text-[#0B1F3A]">
                        Your shift: {req.targetGateName} ({req.targetStartTime} -{' '}
                        {req.targetEndTime} IST)
                      </p>
                    )}
                    {req.note && (
                      <p className="text-base font-medium text-[#334E6F]">Note: {req.note}</p>
                    )}
                    <input
                      type="text"
                      placeholder="Optional reply note"
                      value={responseNotes[req.id] || ''}
                      onChange={(e) =>
                        setResponseNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      disabled={busy}
                      className="min-h-12 w-full rounded-xl border-2 border-[#7DD3FC] bg-white px-3.5 py-2 text-base font-semibold text-[#0B1F3A]"
                    />
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'accept')}
                        disabled={busy}
                        className="min-h-12 rounded-xl bg-[#0B1F3A] px-4 py-2 text-base font-bold text-white hover:bg-[#132F55] transition disabled:opacity-50"
                      >
                        {busy ? 'Saving...' : 'Accept'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'decline')}
                        disabled={busy}
                        className="min-h-12 rounded-xl bg-white border-2 border-[#0B1F3A] px-4 py-2 text-base font-bold text-[#0B1F3A] hover:bg-[#F0F7FF] transition disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {activeDailyShifts.length === 0 ? (
          <p className="text-base font-medium text-[#334E6F]">
            Set your own shift first before asking another guard to cover or swap.
          </p>
        ) : otherGuards.length === 0 ? (
          <p className="text-base font-medium text-[#334E6F]">
            No other approved guards in your society yet.
          </p>
        ) : (
          <form onSubmit={handleSendRequest} className="flex flex-col gap-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <label
                className={
                  requestType === 'cover'
                    ? 'flex items-center justify-center gap-2 min-h-12 rounded-xl border-2 border-[#0B1F3A] bg-[#E0F2FE] px-3 py-2 text-base font-bold text-[#0B1F3A] cursor-pointer'
                    : 'flex items-center justify-center gap-2 min-h-12 rounded-xl border-2 border-[#BAE6FD] bg-white px-3 py-2 text-base font-semibold text-[#0B1F3A] cursor-pointer'
                }
              >
                <input
                  type="radio"
                  name="shiftRequestType"
                  value="cover"
                  checked={requestType === 'cover'}
                  onChange={() => setRequestType('cover')}
                  className="accent-[#0B1F3A]"
                />
                <span>Cover</span>
              </label>
              <label
                className={
                  requestType === 'swap'
                    ? 'flex items-center justify-center gap-2 min-h-12 rounded-xl border-2 border-[#0B1F3A] bg-[#E0F2FE] px-3 py-2 text-base font-bold text-[#0B1F3A] cursor-pointer'
                    : 'flex items-center justify-center gap-2 min-h-12 rounded-xl border-2 border-[#BAE6FD] bg-white px-3 py-2 text-base font-semibold text-[#0B1F3A] cursor-pointer'
                }
              >
                <input
                  type="radio"
                  name="shiftRequestType"
                  value="swap"
                  checked={requestType === 'swap'}
                  onChange={() => setRequestType('swap')}
                  className="accent-[#0B1F3A]"
                />
                <span>Swap</span>
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-base font-bold text-[#0B1F3A]">My shift</span>
              <select
                value={effectiveMyShiftId}
                onChange={(e) => setMyShiftId(e.target.value)}
                disabled={sendingRequest}
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-base font-bold text-[#0B1F3A]"
              >
                {activeDailyShifts.map((shift) => (
                  <option key={shift.id} value={shift.id}>
                    {shift.gateName} ({shift.shiftStartTime} - {shift.shiftEndTime} IST)
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-base font-bold text-[#0B1F3A]">Ask guard</span>
              <select
                value={effectiveTargetGuardId}
                onChange={(e) => setTargetGuardId(e.target.value)}
                disabled={sendingRequest}
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-base font-bold text-[#0B1F3A]"
              >
                {otherGuards.map((g) => (
                  <option key={g.userId} value={g.userId}>
                    {g.name}
                    {g.shifts?.length
                      ? ` — ${g.shifts[0].shiftStartTime}-${g.shifts[0].shiftEndTime}`
                      : ' — no shift yet'}
                  </option>
                ))}
              </select>
            </label>

            {requestType === 'swap' && (
              <label className="flex flex-col gap-1.5">
                <span className="text-base font-bold text-[#0B1F3A]">
                  Their shift to swap with
                </span>
                {effectiveOtherShifts.length === 0 ? (
                  <p className="rounded-xl bg-[#F0F7FF] border border-[#BAE6FD] px-3.5 py-2.5 text-base font-medium text-[#334E6F]">
                    This guard has no active shift yet. Ask them to cover instead or set a shift.
                  </p>
                ) : (
                  <select
                    value={effectiveTargetShiftId}
                    onChange={(e) => setTargetShiftId(e.target.value)}
                    disabled={sendingRequest}
                    className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-base font-bold text-[#0B1F3A]"
                  >
                    {otherGuardShifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.gateName} ({s.shiftStartTime} - {s.shiftEndTime} IST)
                      </option>
                    ))}
                  </select>
                )}
              </label>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="text-base font-bold text-[#0B1F3A]">Note (optional)</span>
              <input
                type="text"
                placeholder="e.g. Going out for an errand"
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
                disabled={sendingRequest}
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-base font-semibold text-[#0B1F3A]"
              />
            </label>

            <button
              type="submit"
              disabled={
                sendingRequest ||
                !effectiveMyShiftId ||
                !effectiveTargetGuardId ||
                (requestType === 'swap' && !effectiveTargetShiftId)
              }
              className="min-h-14 w-full rounded-2xl bg-[#0B1F3A] px-6 py-3.5 text-lg font-bold text-white shadow-md hover:bg-[#132F55] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sendingRequest
                ? 'Sending...'
                : requestType === 'swap'
                  ? 'Send swap request'
                  : 'Send cover request'}
            </button>
          </form>
        )}

        {otherRequests.length > 0 && (
          <div className="flex flex-col gap-2.5 border-t-2 border-[#BAE6FD] pt-4">
            <h3 className="text-lg font-extrabold text-[#0B1F3A]">Recent shift requests</h3>
            <ul className="flex flex-col gap-2.5">
              {otherRequests.map((req) => {
                const isMinePending =
                  req.requesterGuardId === userId && req.status === 'pending'
                const busy = actingRequestId === req.id
                return (
                  <li
                    key={req.id}
                    className="rounded-2xl bg-[#F0F7FF] border border-[#BAE6FD] p-3.5 flex flex-col gap-1.5 text-base"
                  >
                    <p className="font-bold text-[#0B1F3A]">
                      <span className="uppercase">{req.requestType}</span>:{' '}
                      {req.requesterGuardName} → {req.targetGuardName}{' '}
                      <span className="inline-flex rounded-full bg-[#E0F2FE] border border-[#7DD3FC] px-2.5 py-0.5 text-sm font-extrabold uppercase">
                        {req.status}
                      </span>
                    </p>
                    <p className="text-[#334E6F]">
                      {req.requesterGateName} ({req.requesterStartTime}-{req.requesterEndTime})
                      {req.requestType === 'swap' && req.targetStartTime
                        ? ` ⇄ ${req.targetGateName} (${req.targetStartTime}-${req.targetEndTime})`
                        : ''}
                    </p>
                    {req.note && <p className="text-[#334E6F]">Note: {req.note}</p>}
                    {req.responseNote && (
                      <p className="text-[#0B1F3A]">Reply: {req.responseNote}</p>
                    )}
                    {isMinePending && (
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'cancel')}
                        disabled={busy}
                        className="mt-1 self-start min-h-11 rounded-xl bg-white border-2 border-[#0B1F3A]/30 px-4 py-1.5 text-sm font-bold text-[#0B1F3A] hover:border-[#0B1F3A] transition disabled:opacity-50"
                      >
                        {busy ? 'Cancelling...' : 'Cancel request'}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  )
}
