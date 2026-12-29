import { useState } from 'react'
import { useLanguage } from '../../context/languageHelpers.js'
import VisitorPhoto from '../VisitorPhoto.jsx'
import { formatShortDateTime, translateOccupation } from './guardHelpers.js'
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

function getHouseStatusText(status, t) {
  switch (status) {
    case 'approved':
      return t('gui.houseApproved')
    case 'rejected':
      return t('gui.houseDeclined')
    case 'unexpected':
      return t('gui.houseAlert')
    default:
      return t('gui.houseWaiting')
  }
}

function getVisitDecision(visit, t) {
  if (visit.visitType === 'general') {
    return visit.visitorOtpVerified
      ? { canMarkIn: true, note: t('gui.noteOtpReady') }
      : { canMarkIn: false, note: t('gui.noteOtpRequired') }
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
      note: anyUnexpected
        ? t('gui.noteApprovedAlert', { flats })
        : t('gui.noteApprovedFlats', { flats }),
    }
  }
  if (allNo) {
    return {
      canMarkIn: false,
      note: anyUnexpected ? t('gui.noteUnexpectedAlert') : t('gui.noteDeclined'),
    }
  }
  return {
    canMarkIn: false,
    note: anyUnexpected ? t('gui.noteWaitingAlert') : t('gui.noteWaitingApproval'),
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
  onOpenVisit,
}) {
  const { lang, t } = useLanguage()
  const [filter, setFilter] = useState('all') // 'all' | 'waiting' | 'in'
  const [selectedSnapshot, setSelectedSnapshot] = useState(null)

  const filteredVisits = (visits || []).filter((visit) => {
    if (filter === 'waiting') return visit.gateStatus === 'waiting'
    if (filter === 'in') return visit.gateStatus === 'in'
    return true
  })

  const waitingCount = (visits || []).filter((v) => v.gateStatus === 'waiting').length
  const insideCount = (visits || []).filter((v) => v.gateStatus === 'in').length

  if (selectedSnapshot) {
    const isGeneralSnap = selectedSnapshot.visitType === 'general'
    const housesSnap = selectedSnapshot.houses || []
    return (
      <main className="flex-1 min-h-0 flex flex-col gap-3 p-4 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <VisitorPhoto
              path={selectedSnapshot.visitorPhotoPath}
              alt={selectedSnapshot.visitorName}
              className="w-20 h-20 rounded-[14px] object-cover border-2 border-[#93C5FD] bg-[#DCEEFF] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-[#0B1F3A] truncate">
                {selectedSnapshot.visitorName}
              </h2>
              <p className="text-xs font-medium text-[#0B1F3A]/80">
                {translateOccupation(selectedSnapshot.purpose, t) || t('gui.visitorFallback')}
              </p>
              <p className="text-xs font-semibold text-[#0B1F3A] tabular-nums mt-0.5">
                {selectedSnapshot.visitorPhone || t('gui.phoneNotProvided')}
              </p>
            </div>
          </div>

          <div className="rounded-[14px] bg-[#DCEEFF] border border-[#93C5FD] p-3 text-xs flex flex-col gap-1.5 text-[#0B1F3A]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{t('gui.otpStatus')}</span>
              <span className="font-semibold">
                {selectedSnapshot.visitorOtpVerified ? t('status.verified') : t('status.pending')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{t('gui.currentStatus')}</span>
              <span className="font-semibold capitalize">{selectedSnapshot.gateStatus}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{t('gui.destination')}</span>
              <span className="font-semibold text-right">
                {isGeneralSnap
                  ? t('gui.generalVisit')
                  : housesSnap.map((h) => `${h.block}-${h.flat}`).join(', ') || t('gui.noneYet')}
              </span>
            </div>
            <p className="text-[11px] text-[#0B1F3A]/70 pt-1 border-t border-[#93C5FD]/50">
              {formatShortDateTime(selectedSnapshot.createdAt, lang)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSelectedSnapshot(null)}
          className="shrink-0 w-full rounded-[12px] border-2 border-[#16a34a] bg-[#16a34a] text-white py-2.5 px-4 text-sm font-bold hover:brightness-95 active:scale-[0.99] transition"
        >
          {t('common.back')}
        </button>
      </main>
    )
  }

  return (
    <main className="flex-1 min-h-0 flex flex-col gap-2.5 p-4 overflow-hidden">
      <div className="shrink-0 flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-bold text-[#0B1F3A]">{t('gui.liveVisitsTitle')}</h2>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-[10px] border-2 border-[#93C5FD] bg-white px-2.5 py-1 text-xs font-bold text-[#0B1F3A] hover:bg-[#DCEEFF]/50 transition"
        >
          {t('common.refresh')}
        </button>
      </div>

      {/* Compact filter pills */}
      <div className="shrink-0 flex gap-1.5">
        {[
          { id: 'all', label: t('gui.filterAllCount', { count: visits.length }) },
          { id: 'waiting', label: t('gui.filterWaitingCount', { count: waitingCount }) },
          { id: 'in', label: t('gui.filterInsideCount', { count: insideCount }) },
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
          {t('gui.offShiftViewOnly')}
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
          <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">{t('gui.loadingVisits')}</p>
        ) : filteredVisits.length === 0 ? (
          <p className="text-sm text-[#0B1F3A]/70 py-8 text-center">
            {filter === 'all' ? t('gui.noVisitsYet') : t('gui.noVisitsFilter')}
          </p>
        ) : (
          filteredVisits.map((visit) => {
            const decision = getVisitDecision(visit, t)
            const busy = actionVisitId === visit.id
            const isGeneral = visit.visitType === 'general'
            const houses = visit.houses || []
            const isApproved = isGeneral
              ? true
              : houses.some((h) => h.status === 'approved')
            const allDeclined =
              !isGeneral &&
              !isApproved &&
              houses.length > 0 &&
              houses.every((h) => h.status === 'rejected' || h.status === 'unexpected')
            const shieldVariant =
              isApproved && visit.visitorOtpVerified
                ? 'green'
                : isApproved
                  ? 'gold'
                  : allDeclined
                    ? 'declined'
                    : 'pending'
            const shieldTitle =
              shieldVariant === 'green'
                ? t('gui.shieldVerified')
                : shieldVariant === 'gold'
                  ? t('gui.shieldApproved')
                  : shieldVariant === 'declined'
                    ? t('gui.shieldDeclined')
                    : t('gui.shieldPending')
            const residents = residentsByVisit[visit.id]

            const handleCardClick = () => {
              if (visit.visitorId && typeof onOpenVisit === 'function') {
                onOpenVisit(visit)
              } else {
                setSelectedSnapshot(visit)
              }
            }

            return (
              <article
                key={visit.id}
                role="button"
                tabIndex={0}
                onClick={handleCardClick}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleCardClick()
                  }
                }}
                className="rounded-[14px] border-2 border-[#93C5FD] bg-white p-2.5 flex flex-col gap-2 cursor-pointer hover:bg-[#DCEEFF]/25 active:scale-[0.995] transition"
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
                      {translateOccupation(visit.purpose, t)}
                      {isGeneral ? ` · ${t('gui.general')}` : ''}
                    </p>
                    <p className="text-[11px] text-[#0B1F3A]/60 mt-0.5">
                      {formatShortDateTime(visit.createdAt, lang)}
                      {visit.gateStatus === 'in' && (
                        <span className="ml-1.5 font-bold text-[#15803d]">
                          ·{' '}
                          {visit.visitorOtpVerified
                            ? t('gui.insideVerified')
                            : t('gui.insideUnverified')}
                        </span>
                      )}
                      {visit.gateStatus === 'out' && (
                        <span className="ml-1.5 font-semibold text-[#0B1F3A]/70">
                          · {t('status.out')}
                        </span>
                      )}
                    </p>
                  </div>

                  <GuardShieldIcon
                    variant={shieldVariant}
                    className="w-6 h-7 shrink-0"
                    title={shieldTitle}
                  />
                </div>

                {/* Compact per-flat status chips */}
                {!isGeneral && (visit.houses || []).length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {visit.houses.map((h) => (
                      <span
                        key={h.houseId}
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${getHouseChipClass(h.status)}`}
                      >
                        {h.block}-{h.flat}: {getHouseStatusText(h.status, t)}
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
                          onClick={(e) => {
                            e.stopPropagation()
                            onLoadResidents(visit.id)
                          }}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[#93C5FD] bg-[#DCEEFF] px-2 py-1 font-bold text-[#0B1F3A]"
                        >
                          <PhoneGlyph className="w-3 h-3" />
                          <span>{t('gui.call')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onMarkIn(visit)
                        }}
                        disabled={busy || !decision.canMarkIn}
                        className="rounded-[8px] bg-[#38BDF8] px-2.5 py-1 font-bold text-[#0B1F3A] disabled:opacity-40"
                      >
                        {busy ? '…' : t('gui.markIn')}
                      </button>
                    </div>
                  )}
                  {userIsOnShift && visit.gateStatus === 'in' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onMarkOut(visit)
                      }}
                      disabled={busy}
                      className="shrink-0 rounded-[8px] border border-[#0B1F3A] bg-[#DCEEFF] px-2.5 py-1 font-bold text-[#0B1F3A] disabled:opacity-40"
                    >
                      {busy ? '…' : t('gui.markOut')}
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
                          onClick={(e) => e.stopPropagation()}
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
                          {r.block}-{r.flat} {r.name} ({t('gui.noPhone')})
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
        {t('gui.tabNewVisitor')}
      </button>
    </main>
  )
}
