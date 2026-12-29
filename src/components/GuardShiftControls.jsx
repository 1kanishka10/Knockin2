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
  { value: 'morning', label: 'Morning (6:00 AM – 2:00 PM)' },
  { value: 'evening', label: 'Evening (2:00 PM – 10:00 PM)' },
  { value: 'night', label: 'Night (10:00 PM – 6:00 AM)' },
  { value: 'custom', label: 'Custom Time' },
]

const TWO_SHIFT_OPTIONS = [
  { value: 'day', label: 'Day (8:00 AM – 8:00 PM)' },
  { value: 'night', label: 'Night (8:00 PM – 8:00 AM)' },
  { value: 'custom', label: 'Custom Time' },
]

function formatShiftTime(shift) {
  if (shift.shiftStartTime && shift.shiftEndTime) {
    return `${shift.shiftStartTime} – ${shift.shiftEndTime} IST (Daily)`
  }
  if (shift.shiftStart && shift.shiftEnd) {
    return `${shift.shiftStart} – ${shift.shiftEnd}`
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
    return ''
  }
}

export default function GuardShiftControls({
  societyId,
  userId,
  shifts,
  shiftsLoading,
  onShiftChanged,
  section = 'both', // 'both' | 'shift' | 'swap'
}) {
  const showShift = section === 'both' || section === 'shift'
  const showSwap = section === 'both' || section === 'swap'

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

  const [guards, setGuards] = useState([])
  const [requests, setRequests] = useState([])
  const [collabLoading, setCollabLoading] = useState(false)
  const [collabError, setCollabError] = useState(null)
  const [collabNotice, setCollabNotice] = useState(null)

  const [requestType, setRequestType] = useState('cover')
  const [myShiftId, setMyShiftId] = useState('')
  const [targetGuardId, setTargetGuardId] = useState('')
  const [targetShiftId, setTargetShiftId] = useState('')
  const [requestNote, setRequestNote] = useState('')
  const [sendingRequest, setSendingRequest] = useState(false)

  const [responseNotes, setResponseNotes] = useState({})
  const [actingRequestId, setActingRequestId] = useState(null)

  const activeDailyShifts = (shifts || []).filter(
    (s) => s.isActive && s.shiftStartTime && s.shiftEndTime,
  )
  const otherGuards = guards.filter((g) => g.userId !== userId)
  const effectiveMyShiftId = activeDailyShifts.some((s) => s.id === myShiftId)
    ? myShiftId
    : activeDailyShifts[0]?.id || ''
  const effectiveTargetGuardId = otherGuards.some((g) => g.userId === targetGuardId)
    ? targetGuardId
    : otherGuards[0]?.userId || ''
  const effectiveTargetGuard =
    otherGuards.find((g) => g.userId === effectiveTargetGuardId) || null
  const effectiveOtherShifts = effectiveTargetGuard?.shifts || []
  const effectiveTargetShiftId = effectiveOtherShifts.some((s) => s.id === targetShiftId)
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
      setCollabError(err?.message || 'Could not load shift collaboration data.')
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
          setCollabError(err?.message || 'Could not load shift collaboration data.')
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
      setShiftNotice('Shift updated.')
      if (typeof onShiftChanged === 'function') {
        await onShiftChanged()
      }
      await loadCollabData()
    } catch (err) {
      setShiftError(err?.message || 'Could not save your shift.')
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
        requestType === 'swap' ? 'Swap request sent.' : 'Cover request sent.',
      )
      await loadCollabData()
    } catch (err) {
      setCollabError(err?.message || 'Could not send request.')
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
          ? 'Request accepted.'
          : decision === 'decline'
            ? 'Request declined.'
            : 'Request cancelled.',
      )
      if (decision === 'accept' && typeof onShiftChanged === 'function') {
        await onShiftChanged()
      }
      await loadCollabData()
    } catch (err) {
      setCollabError(err?.message || 'Could not respond to request.')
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
    <div className="flex flex-col gap-3">
      {showShift && (
        <section className="flex flex-col gap-3">
          <h2 className="text-[18px] font-bold text-[#0B1F3A]">Set or Change My Shift</h2>

          <div className="rounded-[14px] bg-[#DCEEFF] border border-[#93C5FD] p-3 flex flex-col gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]/75">
              Your Shifts
            </p>
            {shiftsLoading ? (
              <p className="text-sm text-[#0B1F3A]/75">Loading shifts…</p>
            ) : shifts.length === 0 ? (
              <p className="text-sm text-[#0B1F3A]/75">No shift set yet.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {shifts.map((shift) => (
                  <li
                    key={shift.id}
                    className="rounded-[10px] bg-white border border-[#93C5FD] p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm text-[#0B1F3A]">{shift.gateName}</strong>
                      <span className="inline-flex items-center gap-1 font-bold text-[#0B1F3A]">
                        <span
                          className={`inline-block w-2 h-2 rounded-full ${
                            shift.isActive ? 'bg-[#16a34a]' : 'bg-slate-400'
                          }`}
                        />
                        {shift.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="text-[#0B1F3A]/80 mt-0.5">{formatShiftTime(shift)}</p>
                    {shift.changeNote && (
                      <p className="text-[#0284C7] mt-0.5">
                        {shift.changeNote}
                        {shift.updatedAt ? ` (${formatDateTime(shift.updatedAt)})` : ''}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form
            onSubmit={handleSaveOwnShift}
            className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-3 flex flex-col gap-2.5"
          >
            <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
              Shift (IST)
              <select
                value={effectiveShiftChoice}
                onChange={(e) => setShiftChoice(e.target.value)}
                disabled={savingShift}
                className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-medium text-[#0B1F3A]"
              >
                {shiftOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {effectiveShiftChoice === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
                  Start Time
                  <input
                    type="time"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    disabled={savingShift}
                    required
                    className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-sm font-medium text-[#0B1F3A]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
                  End Time
                  <input
                    type="time"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    disabled={savingShift}
                    required
                    className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-sm font-medium text-[#0B1F3A]"
                  />
                </label>
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
              Gate Name
              <input
                type="text"
                value={gateName}
                onChange={(e) => setGateName(e.target.value)}
                disabled={savingShift}
                required
                className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-medium text-[#0B1F3A]"
              />
            </label>

            {shiftNotice && (
              <p className="rounded-[10px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A]">
                {shiftNotice}
              </p>
            )}
            {shiftError && (
              <p
                role="alert"
                className="rounded-[10px] bg-red-50 border border-red-400 px-3 py-1.5 text-xs font-semibold text-[#c62828]"
              >
                {shiftError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingShift}
              className="w-full rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 px-4 text-sm font-bold disabled:opacity-50"
            >
              {savingShift ? 'Saving…' : 'Save Shift'}
            </button>
          </form>
        </section>
      )}

      {showSwap && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold text-[#0B1F3A]">Cover / Swap Shift</h2>
            <button
              type="button"
              onClick={loadCollabData}
              disabled={collabLoading}
              className="rounded-[10px] border-2 border-[#93C5FD] bg-white px-2.5 py-1 text-xs font-bold text-[#0B1F3A] disabled:opacity-50"
            >
              {collabLoading ? '…' : 'Refresh'}
            </button>
          </div>

          {collabNotice && (
            <p className="rounded-[10px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A]">
              {collabNotice}
            </p>
          )}
          {collabError && (
            <p
              role="alert"
              className="rounded-[10px] bg-red-50 border border-red-400 px-3 py-1.5 text-xs font-semibold text-[#c62828]"
            >
              {collabError}
            </p>
          )}

          {incomingPending.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]/75">
                Incoming Requests
              </p>
              {incomingPending.map((req) => {
                const busy = actingRequestId === req.id
                return (
                  <div
                    key={req.id}
                    className="rounded-[12px] bg-[#DCEEFF] border-2 border-[#38BDF8] p-3 flex flex-col gap-2 text-xs"
                  >
                    <p className="font-bold text-sm text-[#0B1F3A]">
                      {req.requesterGuardName} requested a {req.requestType}
                    </p>
                    <p className="text-[#0B1F3A]/85">
                      Their shift: {req.requesterGateName} ({req.requesterStartTime}–
                      {req.requesterEndTime} IST)
                    </p>
                    {req.requestType === 'swap' && req.targetStartTime && (
                      <p className="text-[#0B1F3A]/85">
                        Your shift: {req.targetGateName} ({req.targetStartTime}–
                        {req.targetEndTime} IST)
                      </p>
                    )}
                    {req.note && <p className="text-[#0B1F3A]/75">Note: {req.note}</p>}
                    <input
                      type="text"
                      placeholder="Reply note (optional)"
                      value={responseNotes[req.id] || ''}
                      onChange={(e) =>
                        setResponseNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      disabled={busy}
                      className="rounded-[10px] border-2 border-[#93C5FD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0B1F3A]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'accept')}
                        disabled={busy}
                        className="flex-1 rounded-[10px] bg-[#38BDF8] text-[#0B1F3A] py-2 font-bold disabled:opacity-50"
                      >
                        {busy ? '…' : 'Accept'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'decline')}
                        disabled={busy}
                        className="flex-1 rounded-[10px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2 font-semibold disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {activeDailyShifts.length === 0 ? (
            <p className="rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] p-3 text-xs font-medium text-[#0B1F3A]">
              Set your shift first before requesting a cover or swap.
            </p>
          ) : otherGuards.length === 0 ? (
            <p className="rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] p-3 text-xs font-medium text-[#0B1F3A]">
              No other approved guards found in this society.
            </p>
          ) : (
            <form
              onSubmit={handleSendRequest}
              className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-3 flex flex-col gap-2.5"
            >
              <div className="flex gap-2">
                {['cover', 'swap'].map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setRequestType(type)}
                    className={`flex-1 rounded-[10px] border-2 py-2 text-sm font-semibold capitalize ${
                      requestType === type
                        ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0B1F3A]'
                        : 'bg-white border-[#93C5FD] text-[#0B1F3A]'
                    }`}
                  >
                    {type}
                  </button>
                ))}
              </div>

              <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
                My Shift
                <select
                  value={effectiveMyShiftId}
                  onChange={(e) => setMyShiftId(e.target.value)}
                  disabled={sendingRequest}
                  className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-xs font-medium text-[#0B1F3A]"
                >
                  {activeDailyShifts.map((shift) => (
                    <option key={shift.id} value={shift.id}>
                      {shift.gateName} ({shift.shiftStartTime}–{shift.shiftEndTime})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
                Ask Guard
                <select
                  value={effectiveTargetGuardId}
                  onChange={(e) => setTargetGuardId(e.target.value)}
                  disabled={sendingRequest}
                  className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-xs font-medium text-[#0B1F3A]"
                >
                  {otherGuards.map((g) => (
                    <option key={g.userId} value={g.userId}>
                      {g.name}
                      {g.shifts?.length
                        ? ` — ${g.shifts[0].shiftStartTime}-${g.shifts[0].shiftEndTime}`
                        : ' — No shift'}
                    </option>
                  ))}
                </select>
              </label>

              {requestType === 'swap' && (
                <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
                  Their Shift to Swap
                  {effectiveOtherShifts.length === 0 ? (
                    <p className="text-xs font-normal text-[#0B1F3A]/70">
                      Selected guard has no shift set.
                    </p>
                  ) : (
                    <select
                      value={effectiveTargetShiftId}
                      onChange={(e) => setTargetShiftId(e.target.value)}
                      disabled={sendingRequest}
                      className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-xs font-medium text-[#0B1F3A]"
                    >
                      {effectiveOtherShifts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.gateName} ({s.shiftStartTime}–{s.shiftEndTime})
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              )}

              <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
                Note (Optional)
                <input
                  type="text"
                  placeholder="Short reason"
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  disabled={sendingRequest}
                  className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-xs font-medium text-[#0B1F3A]"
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
                className="w-full rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 px-4 text-sm font-bold disabled:opacity-45"
              >
                {sendingRequest
                  ? 'Sending…'
                  : requestType === 'swap'
                    ? 'Send Swap Request'
                    : 'Send Cover Request'}
              </button>
            </form>
          )}

          {otherRequests.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]/75">
                Recent Requests
              </p>
              {otherRequests.map((req) => {
                const isMinePending =
                  req.requesterGuardId === userId && req.status === 'pending'
                const busy = actingRequestId === req.id
                return (
                  <div
                    key={req.id}
                    className="rounded-[12px] bg-[#DCEEFF]/60 border border-[#93C5FD] p-2.5 text-xs flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0B1F3A] capitalize truncate">
                        {req.requestType}: {req.requesterGuardName} → {req.targetGuardName}
                      </span>
                      <span className="shrink-0 rounded-full bg-white border border-[#93C5FD] px-2 py-0.5 text-[10px] font-bold uppercase text-[#0B1F3A]">
                        {req.status}
                      </span>
                    </div>
                    <p className="text-[#0B1F3A]/75">
                      {req.requesterGateName} ({req.requesterStartTime}–{req.requesterEndTime})
                      {req.requestType === 'swap' && req.targetStartTime
                        ? ` ⇄ ${req.targetGateName} (${req.targetStartTime}–${req.targetEndTime})`
                        : ''}
                    </p>
                    {req.note && <p className="text-[#0B1F3A]/75">Note: {req.note}</p>}
                    {req.responseNote && (
                      <p className="text-[#0B1F3A]">Reply: {req.responseNote}</p>
                    )}
                    {isMinePending && (
                      <button
                        type="button"
                        onClick={() => handleRespond(req.id, 'cancel')}
                        disabled={busy}
                        className="mt-1 self-start rounded-[8px] border border-[#93C5FD] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B1F3A] disabled:opacity-50"
                      >
                        {busy ? '…' : 'Cancel Request'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
