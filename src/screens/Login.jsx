import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getDefaultRouteForUser, useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'
import { sendOtp, verifyOtp } from '../services/index.js'
import { sanitizePhoneDigits } from '../utils/phone.js'

export default function Login() {
  const navigate = useNavigate()
  const { setUser } = useAuth()
  const { t, trErr } = useLanguage()

  const [phone, setPhone] = useState('')
  const [normalizedPhone, setNormalizedPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [step, setStep] = useState('phone')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [info, setInfo] = useState(null)

  async function handleSendOtp(event) {
    event.preventDefault()
    setError(null)
    setInfo(null)
    const cleanPhone = sanitizePhoneDigits(phone)
    if (cleanPhone.length !== 10) {
      setError({ fallback: 'phone.errTenDigits' })
      return
    }
    setLoading(true)
    try {
      const result = await sendOtp({ phone: cleanPhone })
      setNormalizedPhone(result.phone)
      setStep('otp')
      setInfo({ key: 'login.otpSentInfo', vars: { phone: result.phone } })
    } catch (err) {
      setError({ raw: err?.message, fallback: 'login.errSendOtp' })
    } finally {
      setLoading(false)
    }
  }

  async function handleVerifyOtp(event) {
    event.preventDefault()
    setLoading(true)
    setError(null)
    setInfo(null)
    try {
      const result = await verifyOtp({ phone: normalizedPhone || phone, code: otp })
      if (!result.verified || !result.user) {
        setError({ raw: result.error, fallback: 'login.errInvalidOtp' })
        return
      }
      setUser(result.user)
      navigate(getDefaultRouteForUser(result.user), { replace: true })
    } catch (err) {
      setError({ raw: err?.message, fallback: 'login.errVerifyOtp' })
    } finally {
      setLoading(false)
    }
  }

  async function handleResend() {
    setLoading(true)
    setError(null)
    setInfo(null)
    try {
      const result = await sendOtp({ phone: normalizedPhone || phone })
      setNormalizedPhone(result.phone)
      setInfo({ key: 'login.otpResentInfo', vars: { phone: result.phone } })
    } catch (err) {
      setError({ raw: err?.message, fallback: 'login.errResendOtp' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col sm:items-center sm:justify-center sm:px-6 sm:py-10">
      <div className="w-full flex-1 flex flex-col sm:flex-none sm:max-w-md sm:rounded-[2rem] sm:overflow-hidden sm:bg-white sm:shadow-2xl sm:shadow-[#0B1F3A]/15 sm:border sm:border-[#BAE6FD]">
        <header className="relative overflow-hidden bg-[#0B1F3A] px-5 pt-5 pb-9 sm:pt-8 sm:pb-8 text-center rounded-b-[2rem] sm:rounded-b-none">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#38BDF8]/20 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-12 h-44 w-44 rounded-full bg-[#7DD3FC]/15 blur-2xl"
          />

          <div className="relative flex flex-col items-center gap-2">
            <div className="inline-flex items-center justify-center rounded-2xl bg-white px-4 py-2 shadow-lg shadow-[#071529]/30 ring-4 ring-[#7DD3FC]/40">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-11 sm:h-16 w-auto max-w-[180px] sm:max-w-[220px] object-contain"
              />
            </div>

            <p className="text-sm sm:text-base font-medium text-[#BAE6FD]">
              Your Home. Your Control.
            </p>
          </div>
        </header>

        <section className="relative -mt-8 mx-3 mb-8 flex-1 sm:flex-none sm:mx-0 sm:mt-0 sm:mb-0 rounded-[2rem] sm:rounded-none bg-white px-5 py-8 sm:px-8 sm:py-8 shadow-xl shadow-[#0B1F3A]/10 sm:shadow-none border border-[#BAE6FD] sm:border-0 flex flex-col gap-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0B1F3A] leading-tight">
                {t('login.title')}
              </h1>
              <p className="mt-1 text-base sm:text-lg font-medium text-[#334E6F]">
                {step === 'phone' ? t('login.step1') : t('login.step2')}
              </p>
            </div>
            <div aria-hidden="true" className="flex items-center gap-2">
              <span className="h-3 w-8 rounded-full bg-[#0B1F3A]" />
              <span
                className={
                  step === 'phone'
                    ? 'h-3 w-3 rounded-full bg-[#BAE6FD]'
                    : 'h-3 w-8 rounded-full bg-[#0284C7]'
                }
              />
            </div>
          </div>

          {step === 'phone' ? (
            <form onSubmit={handleSendOtp} className="flex flex-col gap-5">
              <label className="flex flex-col gap-2.5">
                <span className="text-lg sm:text-xl font-bold text-[#0B1F3A]">
                  {t('login.phoneLabel')}
                </span>
                <div className="flex items-center rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] focus-within:border-[#0B1F3A] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#BAE6FD] transition">
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder={t('login.phonePlaceholder')}
                    value={phone}
                    onChange={(e) => {
                      const next = sanitizePhoneDigits(e.target.value)
                      setPhone(next)
                      if (error?.fallback === 'phone.errTenDigits' && next.length === 10) {
                        setError(null)
                      }
                    }}
                    onBlur={() => {
                      if (phone.length > 0 && phone.length < 10) {
                        setError({ fallback: 'phone.errTenDigits' })
                      }
                    }}
                    disabled={loading}
                    required
                    className="h-16 w-full min-w-0 bg-transparent px-4 text-xl sm:text-2xl font-bold tracking-wide sm:tracking-wider tabular-nums text-[#0B1F3A] placeholder:text-[#334E6F]/60 placeholder:text-lg sm:placeholder:text-xl placeholder:font-medium placeholder:tracking-normal focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl sm:text-2xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {loading ? t('login.sendingOtp') : t('login.sendOtp')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="flex flex-col gap-3.5">
              <p className="text-sm font-semibold text-[#334E6F] text-center break-all">
                {t('login.sentTo', { phone: normalizedPhone })}
              </p>

              <label className="flex flex-col gap-1.5">
                <span className="text-base font-bold text-[#0B1F3A]">
                  {t('login.otpLabel')}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder={t('login.otpPlaceholder')}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  disabled={loading}
                  required
                  className="h-12 w-full rounded-xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-3 text-center text-2xl font-extrabold tracking-[0.28em] tabular-nums text-[#0B1F3A] placeholder:text-base placeholder:font-medium placeholder:tracking-normal placeholder:text-[#334E6F]/60 focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] transition disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </label>

              <button
                type="submit"
                disabled={loading}
                className="min-h-12 w-full rounded-xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white shadow-md shadow-[#0B1F3A]/20 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {loading ? t('login.verifying') : t('login.verifyOtp')}
              </button>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading}
                  className="min-h-11 px-1 text-sm font-bold text-[#0B1F3A] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('login.resendOtp')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep('phone')
                    setOtp('')
                    setError(null)
                    setInfo(null)
                  }}
                  disabled={loading}
                  className="min-h-11 px-1 text-sm font-bold text-[#334E6F] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7DD3FC] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('login.changeNumber')}
                </button>
              </div>
            </form>
          )}

          {info && info.key !== 'login.otpSentInfo' && (
            <p className="text-xs sm:text-sm font-semibold text-[#0284C7] text-center">
              {t(info.key, info.vars)}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="text-xs sm:text-sm font-bold text-red-700 text-center"
            >
              {trErr(error.raw, error.fallback)}
            </p>
          )}
        </section>
      </div>
    </main>
  )
}
