import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'

export default function SignOutButton() {
  const { signOutUser } = useAuth()
  const { t, trErr } = useLanguage()
  const navigate = useNavigate()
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
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={handleSignOut}
        disabled={busy}
        className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-5 py-2 text-sm sm:text-base font-bold text-white shadow-sm hover:bg-red-700 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-300 transition disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {busy ? t('common.signingOut') : t('common.signOut')}
      </button>
      {error && (
        <p
          role="alert"
          className="w-full rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3 text-base font-bold text-red-800"
        >
          {error}
        </p>
      )}
    </div>
  )
}
