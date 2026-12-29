import { useLanguage } from '../../context/languageHelpers.js'
import VisitorPhoto from '../VisitorPhoto.jsx'
import { sanitizePhoneDigits } from '../../utils/phone.js'
import { OCCUPATION_OPTIONS } from './guardHelpers.js'

function scrollFocusedIntoView(event) {
  const el = event?.currentTarget
  if (!el || typeof el.scrollIntoView !== 'function') return
  setTimeout(() => {
    try {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    } catch {
      // Ignore scroll errors.
    }
  }, 150)
}

/**
 * Full Visitor Profile step (Step 3 of 4).
 * Scrollable field list inside 100dvh with a pinned bottom action bar so
 * the mobile keyboard never hides the primary button.
 */
export default function GuardProfileStep({
  name,
  phone,
  occupation,
  visitType,
  houses,
  photoPreviewUrl,
  uploadedPhotoPath,
  speaking,
  formError,
  onNameChange,
  onPhoneChange,
  onOccupationSelect,
  onOccupationChange,
  onVisitTypeChange,
  onHouseChange,
  onAddHouse,
  onRemoveHouse,
  onRetakePhoto,
  onReadAloud,
  onClearAndReenter,
  onBack,
  onSubmit,
}) {
  const { t } = useLanguage()
  const selectedOccupation = OCCUPATION_OPTIONS.includes(occupation) ? occupation : 'Other'

  return (
    <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3.5 pb-2 border-b border-[#DCEEFF]">
        <div className="flex items-center gap-2.5 min-w-0">
          {photoPreviewUrl ? (
            <img
              src={photoPreviewUrl}
              alt={t('gui.visitorFallback')}
              className="w-11 h-11 rounded-[10px] object-cover border-2 border-[#93C5FD] shrink-0"
            />
          ) : uploadedPhotoPath ? (
            <VisitorPhoto
              path={uploadedPhotoPath}
              alt={name || t('gui.visitorFallback')}
              className="w-11 h-11 rounded-[10px] object-cover border-2 border-[#93C5FD] bg-[#DCEEFF] shrink-0"
            />
          ) : null}
          <div className="min-w-0">
            <h2 className="text-[17px] font-bold text-[#0B1F3A] leading-tight truncate">
              {t('gui.profileTitle')}
            </h2>
            <button
              type="button"
              onClick={onRetakePhoto}
              className="text-xs font-semibold text-[#0284C7] underline underline-offset-2"
            >
              {t('gui.retakePhoto')}
            </button>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-[#DCEEFF] border border-[#93C5FD] px-2.5 py-0.5 text-[11px] font-bold text-[#0B1F3A]">
          {t('gui.stepOf', { step: 3 })}
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
          {t('gui.visitorName')}
          <input
            type="text"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            onFocus={scrollFocusedIntoView}
            placeholder={t('gui.fullNamePlaceholder')}
            autoComplete="off"
            className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-medium text-[#0B1F3A] placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
          {t('gui.phoneNumber')}
          <input
            type="tel"
            inputMode="numeric"
            maxLength={10}
            value={phone}
            onChange={(e) => onPhoneChange(sanitizePhoneDigits(e.target.value))}
            onFocus={scrollFocusedIntoView}
            placeholder={t('gui.tenDigitPlaceholder')}
            autoComplete="off"
            className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-medium tabular-nums text-[#0B1F3A] placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-bold text-[#0B1F3A]">
          {t('gui.occPurpose')}
          <div className="flex gap-2">
            <select
              value={selectedOccupation}
              onChange={(e) => onOccupationSelect(e.target.value)}
              onFocus={scrollFocusedIntoView}
              className="w-[44%] rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-sm font-medium text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none"
            >
              {OCCUPATION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {t(`occ.${opt}`)}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={occupation}
              onChange={(e) => onOccupationChange(e.target.value)}
              onFocus={scrollFocusedIntoView}
              placeholder={t('gui.purposePlaceholder')}
              className="flex-1 min-w-0 rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-sm font-medium text-[#0B1F3A] placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
            />
          </div>
        </label>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold text-[#0B1F3A]">{t('gui.destination')}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onVisitTypeChange('houses')}
              className={`flex-1 rounded-[12px] border-2 py-2 px-3 text-sm font-semibold transition ${
                visitType !== 'general'
                  ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0B1F3A]'
                  : 'bg-white border-[#93C5FD] text-[#0B1F3A]'
              }`}
            >
              {t('gui.specificFlats')}
            </button>
            <button
              type="button"
              onClick={() => onVisitTypeChange('general')}
              className={`flex-1 rounded-[12px] border-2 py-2 px-3 text-sm font-semibold transition ${
                visitType === 'general'
                  ? 'bg-[#38BDF8] border-[#38BDF8] text-[#0B1F3A]'
                  : 'bg-white border-[#93C5FD] text-[#0B1F3A]'
              }`}
            >
              {t('gui.general')}
            </button>
          </div>

          {visitType !== 'general' && (
            <div className="flex flex-col gap-2 pt-0.5">
              {houses.map((house, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={t('gui.blockPlaceholder')}
                    value={house.block}
                    onChange={(e) => onHouseChange(idx, 'block', e.target.value)}
                    onFocus={scrollFocusedIntoView}
                    aria-label={`Block ${idx + 1}`}
                    className="w-[36%] rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-sm font-medium text-[#0B1F3A] placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder={t('gui.flatPlaceholder')}
                    value={house.flat}
                    onChange={(e) => onHouseChange(idx, 'flat', e.target.value)}
                    onFocus={scrollFocusedIntoView}
                    aria-label={`Flat ${idx + 1}`}
                    className="flex-1 min-w-0 rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 py-2 text-sm font-medium text-[#0B1F3A] placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
                  />
                  {houses.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveHouse(idx)}
                      aria-label={`${t('common.remove')} ${idx + 1}`}
                      className="rounded-[12px] border-2 border-[#93C5FD] bg-white px-2.5 text-sm font-bold text-[#0B1F3A]"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={onAddHouse}
                className="self-start rounded-[8px] border border-[#FFD700] bg-[#FFD700] px-3 py-1.5 text-xs font-bold text-[#0B1F3A] shadow-sm hover:brightness-95 active:scale-[0.98] transition"
              >
                {t('gui.addAnotherFlat')}
              </button>
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onReadAloud}
            className="flex-1 rounded-[12px] border-2 border-[#93C5FD] bg-[#DCEEFF] py-2 px-3 text-xs font-bold text-[#0B1F3A] hover:brightness-95 transition"
          >
            {speaking ? t('gui.speaking') : t('gui.reviewReadAloud')}
          </button>
          <button
            type="button"
            onClick={onClearAndReenter}
            className="flex-1 rounded-[12px] border-2 border-[#93C5FD] bg-white py-2 px-3 text-xs font-bold text-[#0B1F3A] hover:bg-[#DCEEFF]/40 transition"
          >
            {t('gui.clearReenter')}
          </button>
        </div>

        {formError && (
          <p
            role="alert"
            className="rounded-[12px] bg-red-50 border border-red-400 px-3 py-2 text-xs font-semibold text-[#c62828]"
          >
            {formError}
          </p>
        )}
      </div>

      {/* Pinned footer bar: always stays above mobile keyboard */}
      <div className="shrink-0 px-4 py-2.5 border-t border-[#DCEEFF] bg-white flex gap-2.5">
        <button
          type="button"
          onClick={onBack}
          className="rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2.5 px-4 text-sm font-semibold"
        >
          {t('common.back')}
        </button>
        <button
          type="submit"
          className="flex-1 rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 px-4 text-[15px] font-bold hover:brightness-95 active:scale-[0.99] transition"
        >
          {t('gui.continueOtp')}
        </button>
      </div>
    </form>
  )
}
