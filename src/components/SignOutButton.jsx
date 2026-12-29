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
    <div>
      <button type="button" onClick={handleSignOut} disabled={busy}>
        {busy ? t('common.signingOut') : t('common.signOut')}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
