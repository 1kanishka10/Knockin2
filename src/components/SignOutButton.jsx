import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/authHelpers.js'

export default function SignOutButton() {
  const { signOutUser } = useAuth()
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
      setError(err?.message || 'Could not sign out.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <button type="button" onClick={handleSignOut} disabled={busy}>
        {busy ? 'Signing out...' : 'Sign out'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
