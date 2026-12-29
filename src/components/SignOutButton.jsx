import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'

export default function SignOutButton() {
  const { signOutUser } = useAuth()
  const { t, trErr } = useLanguage()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function handleSignOut() {
    setBusy(true)
    setError(null)
    try {
      await signOutUser()
      navigate('/login', { replace: true })
    } catch (err) {
      setError(trErr(err?.message, 'common.signOutError'))
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-center gap-2 w-full">
      {confirming ? (
        <div
          role="group"
          aria-label={t('common.signOutConfirmTitle')}
          className="w-full rounded-2xl bg-red-50 border border-red-200 p-3 flex flex-col gap-2.5 items-center"
        >
          <p className="text-sm font-bold text-red-900">{t('common.signOutConfirmTitle')}</p>
          <div className="flex w-full gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="flex-1 min-h-10 rounded-xl bg-white border border-slate-300 px-3 py-2 text-sm font-bold text-[#0B1F3A] hover:bg-slate-50 transition disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className="flex-1 min-h-10 rounded-xl bg-red-600 px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-red-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busy ? t('common.signingOut') : t('common.signOutConfirmBtn')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setError(null)
            setConfirming(true)
          }}
          disabled={busy}
          className="inline-flex min-h-10 items-center justify-center rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-200 transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('common.signOut')}
        </button>
      )}
      {error && (
        <p
          role="alert"
          className="w-full rounded-2xl bg-red-50 border-2 border-red-400 px-3.5 py-2.5 text-sm font-bold text-red-800"
        >
          {error}
        </p>
      )}
    </div>
  )
}
