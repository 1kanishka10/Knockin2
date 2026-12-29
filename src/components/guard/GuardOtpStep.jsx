import { useLanguage } from '../../context/languageHelpers.js'
import { MicGlyph, StopGlyph } from './GuardIcons.jsx'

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
 * OTP Verification & Send for Approval step (Step 4 of 4).
 * Supports voice OTP entry (hi-IN) or numeric input. Primary action button
 * is pinned in a shrink-0 footer so the mobile keyboard never hides it.
 */
export default function GuardOtpStep({
  phone,
  visitorName,
  isGeneral,
  otpInput,
  otpTranscript,
  otpListening,
  otpError,
  saving,
  onOtpChange,
  onSpeakOtp,
  onSubmit,
  onSendUnverified,
  onBack,
}) {
  const { t } = useLanguage()

  return (
    <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3.5 pb-2 border-b border-[#DCEEFF]">
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold text-[#0B1F3A] leading-tight">{t('gui.otpTitle')}</h2>
          <p className="text-xs text-[#0B1F3A]/70 truncate">
            {visitorName || t('gui.visitorFallback')}
            {phone ? ` · ${phone}` : ''}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[#DCEEFF] border border-[#93C5FD] px-2.5 py-0.5 text-[11px] font-bold text-[#0B1F3A]">
          {t('gui.stepOf', { step: 4 })}
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col items-center justify-center gap-3">
        <button
          type="button"
          onClick={onSpeakOtp}
          disabled={saving}
          aria-label={otpListening ? t('gui.stopOtpListen') : t('gui.speakOtp')}
          className={`relative w-[138px] h-[138px] rounded-full flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-white border-[8px] border-white transition active:scale-95 disabled:opacity-50 ${
            otpListening
              ? 'bg-[#0284C7] shadow-[0_0_0_4px_#38BDF8,0_8px_18px_rgba(2,132,199,0.35)]'
              : 'bg-[#0B1F3A] shadow-[0_0_0_2px_#93C5FD,0_8px_18px_rgba(11,31,58,0.3)]'
          }`}
        >
          {otpListening && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2 rounded-full border-4 border-[#38BDF8] animate-ping opacity-45"
            />
          )}
          {otpListening ? <StopGlyph className="w-9 h-9" /> : <MicGlyph className="w-10 h-12" />}
          <span>{otpListening ? t('gui.micListening') : t('gui.speakOtp')}</span>
        </button>

        <div className="text-center">
          <p className="text-base font-bold text-[#0B1F3A]">{t('gui.pleaseTellOtp')}</p>
          {isGeneral && (
            <p className="text-xs text-[#0B1F3A]/70 mt-0.5">{t('gui.otpMandatoryGeneral')}</p>
          )}
        </div>

        {otpTranscript && (
          <p className="text-xs font-medium text-[#0B1F3A] bg-[#DCEEFF] rounded-[10px] px-3 py-1">
            {t('gui.heard', { text: otpTranscript })}
          </p>
        )}

        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={otpInput}
          onChange={(e) => onOtpChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onFocus={scrollFocusedIntoView}
          placeholder={t('gui.otpPlaceholder')}
          aria-label={t('gui.otpPlaceholder')}
          disabled={saving}
          className="w-full max-w-[230px] rounded-[12px] border-2 border-[#93C5FD] bg-white px-3 py-2 text-center text-2xl font-bold tracking-[0.26em] tabular-nums text-[#0B1F3A] placeholder:text-sm placeholder:font-medium placeholder:tracking-normal placeholder:text-[#0B1F3A]/45 focus:border-[#0B1F3A] focus:outline-none"
        />

        {otpError && (
          <p
            role="alert"
            className="w-full rounded-[12px] bg-red-50 border border-red-400 px-3 py-2 text-xs font-semibold text-[#c62828] text-center"
          >
            {otpError}
          </p>
        )}
      </div>

      {/* Pinned action bar */}
      <div className="shrink-0 px-4 py-2.5 border-t border-[#DCEEFF] bg-white flex flex-col gap-2">
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-2.5 px-4 text-[15px] font-bold hover:brightness-95 active:scale-[0.99] transition disabled:opacity-50"
        >
          {saving ? t('gui.sending') : t('gui.verifyAndSend')}
        </button>

        {!isGeneral && (
          <button
            type="button"
            onClick={onSendUnverified}
            disabled={saving}
            className="w-full rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-2 px-3 text-sm font-semibold hover:bg-[#DCEEFF]/40 transition disabled:opacity-50"
          >
            {t('gui.sendWithoutOtp')}
          </button>
        )}

        <button
          type="button"
          onClick={onBack}
          disabled={saving}
          className="w-full text-center text-xs font-semibold text-[#0B1F3A]/75 py-1 underline underline-offset-2 disabled:opacity-50"
        >
          {t('gui.backToProfile')}
        </button>
      </div>
    </form>
  )
}
