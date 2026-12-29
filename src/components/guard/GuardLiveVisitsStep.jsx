import { useState } from 'react'
import VisitorPhoto from '../VisitorPhoto.jsx'
import { formatShortDateTime } from './guardHelpers.js'
import { GuardShieldIcon, PhoneGlyph } from './GuardIcons.jsx'

function getHouseChipClass(status) {
  switch (status) {
    case 'approved':
      return 'bg-[#dcfce7] border-[#16a34a]/50 text-[#14532d]'
    case 'rejected':
      return 'bg-red-50 border-red-300 text-[#991b1b]'
    case 'unexpected':
      return 'bg-amber-100 border-amber-400 text-amber-900'
    default:
      return 'bg-[#DCEEFF] border-[#93C5FD] text-[#0B1F3A]'
  }
}

function getHouseStatusText(status) {
  switch (status) {
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Declined'
    case 'unexpected':
      return 'Alert'
    default:
      return 'Waiting'
  }
}

function getVisitDecision(visit) {
  if (visit.visitType === 'general') {
    return visit.visitorOtpVerified
      ? { canMarkIn: true, note: 'OTP verified — ready to mark in.' }
      : { canMarkIn: false, note: 'OTP required before marking in.' }
  }
  const houses = visit.houses || []
  const anyApproved = houses.some((h) => h.status === 'approved')
  const anyUnexpected = houses.some((h) => h.status === 'unexpected')
  const allNo =
    houses.length > 0 && houses.every((h) => h.status === 'rejected' || h.status === 'unexpected')

  if (anyApproved) {
    const flats = houses
      .filter((h) => h.status === 'approved')
      .map((h) => `${h.block}-${h.flat}`)
      .join(', ')
    return {
      canMarkIn: true,
      note: anyUnexpected ? `Approved: ${flats} (alert elsewhere)` : `Approved: ${flats}`,
    }
  }
  if (allNo) {
    return {
      canMarkIn: false,
      note: anyUnexpected ? 'Unexpected visitor alert' : 'Declined by resident(s)',
    }
  }
  return {
    canMarkIn: false,
    note: anyUnexpected ? 'Waiting (alert reported)' : 'Waiting for approval',
  }
}

/**
 * Live Gate Visits screen with compact cards, small shields, internal scroll,
 * and pinned New Visitor button.
 */
export default function GuardLiveVisitsStep({
  visits,
  loading,
  error,
  notice,
  userIsOnShift,
  actionVisitId,
  residentsByVisit,
  onRefresh,
  onMarkIn,
  onMarkOut,
  onLoadResidents,
  onNewVisitor,
}) {
  const [filter, setFilter] = useState('all') // 'all' | 'waiting' | 'in'

  const filteredVisits = (visits || []).filter((visit) => {
    if (filter === 'waiting') return visit.gateStatus === 'waiting'
    if (filter === 'in') return visit.gateStatus === 'in'
    return true
  })

  const waitingCount = (visits || []).filter((v) => v.gateStatus === 'waiting').length
  const insideCount = (visits || []).filter((v) => v.gateStatus === 'in').length

  return (
    <main className="flex-1 min-h-0 flex flex-col gap-2.5 p-4 overflow-hidden">
      <div className="shrink-0 flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold text-[#0B1F3A]">Live Gate Visits</h2>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-[10px] border-2 border-[#93C5FD] bg-white px-2.5 py-1 text-xs font-bold text-[#0B1F3A] hover:bg-[#DCEEFF]/50 transition"
        >
          Refresh
        </button>
      </div>

      {/* Compact filter pills */}
      <div className="shrink-0 flex gap-1.5">
        {[
          { id: 'all', label: `All (${visits.length})` },
          { id: 'waiting', label: `Waiting (${waitingCount})` },
          { id: 'in', label: `Inside (${insideCount})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`rounded-full px-3 py-1 text-[11px] font-bold border transition ${
              filter === item.id
                ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0B1F3A]'
                : 'bg-white border-[#93C5FD] text-[#0B1F3A]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {!userIsOnShift && (
        <p className="shrink-0 rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A]">
          Off shift — view only.
        </p>
      )}
      {notice && (
        <p className="shrink-0 rounded-[12px] bg-[#DCEEFF] border border-[#93C5FD] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A]">
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="shrink-0 rounded-[12px] bg-red-50 border border-red-400 px-3 py-1.5 text-xs font-semibold text-[#c62828]"
        >
          {error}
        </p>
      )}

      {/* Scrollable visit card list */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pr-0.5">
        {loading ? (
          <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">Loading visits…</p>
        ) : filteredVisits.length === 0 ? (
          <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">
            {filter === 'all'
              ? 'No visits yet. Add a new visitor.'
              : 'No visits in this filter.'}
          </p>
        ) : (
          filteredVisits.map((visit) => {
            const decision = getVisitDecision(visit)
            const busy = actionVisitId === visit.id
            const isGeneral = visit.visitType === 'general'
            const isApproved = isGeneral
              ? Boolean(visit.visitorOtpVerified)
              : (visit.houses || []).some((h) => h.status === 'approved')
            const shieldVariant =
              visit.visitorOtpVerified && (visit.gateStatus === 'in' || isApproved)
                ? 'green'
                : isApproved
                  ? 'gold'
                  : null
            const shieldTitle =
              shieldVariant === 'green' ? 'Verified' : 'Resident approved'
            const residents = residentsByVisit[visit.id]

            return (
              <article
                key={visit.id}
                className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-2.5 flex flex-col gap-2"
              >
                <div className="flex items-start gap-2.5">
                  <VisitorPhoto
                    path={visit.visitorPhotoPath}
                    alt={visit.visitorName}
                    className="w-11 h-11 rounded-[10px] object-cover border border-[#93C5FD] bg-[#DCEEFF] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-[14px] leading-tight text-[#0B1F3A] truncate">
                      {visit.visitorName}
                    </p>
                    <p className="text-xs text-[#0B1F3A]/80 truncate mt-0.5">
                      {visit.purpose}
                      {isGeneral ? ' · General' : ''}
                    </p>
                    <p className="text-[11px] text-[#0B1F3A]/60 mt-0.5">
                      {formatShortDateTime(visit.createdAt)}
                      {visit.gateStatus === 'in' && (
                        <span className="ml-1.5 font-bold text-[#15803d]">
                          · {visit.visitorOtpVerified ? 'Inside, Verified' : 'Inside, Unverified'}
                        </span>
                      )}
                      {visit.gateStatus === 'out' && (
                        <span className="ml-1.5 font-semibold text-[#0B1F3A]/70">· Out</span>
                      )}
                    </p>
                  </div>

                  {shieldVariant ? (
                    <GuardShieldIcon
                      variant={shieldVariant}
                      className="w-6 h-7 shrink-0"
                      title={shieldTitle}
                    />
                  ) : (
                    <span className="shrink-0 rounded-full bg-[#DCEEFF] border border-[#93C5FD] px-2 py-0.5 text-[10px] font-bold text-[#0B1F3A] capitalize">
                      {visit.gateStatus}
                    </span>
                  )}
                </div>

                {/* Compact per-flat status chips */}
                {!isGeneral && (visit.houses || []).length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {visit.houses.map((h) => (
                      <span
                        key={h.houseId}
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${getHouseChipClass(h.status)}`}
                      >
                        {h.block}-{h.flat}: {getHouseStatusText(h.status)}
                      </span>
                    ))}
                  </div>
                )}

                {/* Decision summary & compact gate actions */}
                <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-[#DCEEFF]">
                  <span className="text-[#0B1F3A]/75 font-medium truncate">
                    {decision.note}
                  </span>
                  {userIsOnShift && visit.gateStatus === 'waiting' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isGeneral && !residents && (
                        <button
                          type="button"
                          onClick={() => onLoadResidents(visit.id)}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[#93C5FD] bg-[#DCEEFF] px-2 py-1 font-bold text-[#0B1F3A]"
                        >
                          <PhoneGlyph className="w-3 h-3" />
                          <span>Call</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onMarkIn(visit)}
                        disabled={busy || !decision.canMarkIn}
                        className="rounded-[8px] bg-[#38BDF8] px-2.5 py-1 font-bold text-[#0B1F3A] disabled:opacity-40"
                      >
                        {busy ? '…' : 'Mark In'}
                      </button>
                    </div>
                  )}
                  {userIsOnShift && visit.gateStatus === 'in' && (
                    <button
                      type="button"
                      onClick={() => onMarkOut(visit)}
                      disabled={busy}
                      className="shrink-0 rounded-[8px] border border-[#0B1F3A] bg-[#DCEEFF] px-2.5 py-1 font-bold text-[#0B1F3A] disabled:opacity-40"
                    >
                      {busy ? '…' : 'Mark Out'}
                    </button>
                  )}
                </div>

                {/* Expandable resident phone links */}
                {Array.isArray(residents) && residents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#DCEEFF]">
                    {residents.map((r) =>
                      r.phone ? (
                        <a
                          key={`${r.houseId}-${r.userId}`}
                          href={`tel:${r.phone}`}
                          className="inline-flex items-center gap-1 rounded-[8px] bg-[#DCEEFF] border border-[#93C5FD] px-2 py-1 text-[11px] font-bold text-[#0B1F3A]"
                        >
                          <PhoneGlyph className="w-3 h-3 text-[#0284C7]" />
                          <span>
                            {r.block}-{r.flat} {r.name}
                          </span>
                        </a>
                      ) : (
                        <span
                          key={`${r.houseId}-${r.userId}`}
                          className="rounded-[8px] bg-[#DCEEFF]/50 px-2 py-1 text-[11px] text-[#0B1F3A]/70"
                        >
                          {r.block}-{r.flat} {r.name} (No phone)
                        </span>
                      ),
                    )}
                  </div>
                )}
              </article>
            )
          })
        )}
      </div>

      {/* Pinned bottom button */}
      <button
        type="button"
        onClick={onNewVisitor}
        className="shrink-0 w-full rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 px-4 text-[15px] font-bold hover:brightness-95 active:scale-[0.99] transition"
      >
        New Visitor
      </button>
    </main>
  )
}
