import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import SignOutButton from '../components/SignOutButton.jsx'
import { useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'
import { createSociety } from '../services/index.js'

export default function CreateSociety() {
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()
  const { t, trErr } = useLanguage()

  const [userName, setUserName] = useState(user?.name || '')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [totalFlats, setTotalFlats] = useState('')
  const [secretaryFlat, setSecretaryFlat] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  async function handleSubmit(event) {
    event.preventDefault()
    setLoading(true)
    setError(null)
    try {
      await createSociety({
        userName,
        name,
        address,
        totalFlats: totalFlats === '' ? 0 : Number(totalFlats),
        secretaryFlat: secretaryFlat || null,
      })
      await refreshUser()
      navigate('/secretary/join-requests', { replace: true })
    } catch (err) {
      setError(err?.message || 'Could not create society.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col">
      <header className="relative overflow-hidden bg-[#0B1F3A] px-5 pt-8 pb-16 rounded-b-[2.5rem] shadow-xl shadow-[#0B1F3A]/15">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-14 h-52 w-52 rounded-full bg-[#38BDF8]/20 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-14 h-48 w-48 rounded-full bg-[#7DD3FC]/15 blur-2xl"
        />
        <div className="relative mx-auto w-full max-w-xl flex flex-wrap items-center gap-3.5">
          <div className="inline-flex shrink-0 items-center justify-center rounded-2xl bg-white px-3.5 py-2 shadow-md ring-2 ring-[#7DD3FC]/50">
            <img
              src="/knockin-logo.png"
              alt="Knockin"
              className="h-10 sm:h-12 w-auto max-w-[160px] object-contain"
            />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#BAE6FD] leading-tight">
            {t('cs.title')}
          </h1>
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-7 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-5">
          {user?.phone && (
            <p className="rounded-2xl bg-[#E0F2FE] border border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A] break-all">
              {t('cs.verifiedPhone', { phone: user.phone })}
            </p>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('cs.yourName')}</span>
              <input
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('cs.societyName')}</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('cs.societyAddress')}</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('cs.totalFlats')}</span>
              <input
                type="number"
                min="0"
                value={totalFlats}
                onChange={(e) => setTotalFlats(e.target.value)}
                disabled={loading}
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold tabular-nums text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">
                {t('cs.yourFlat')}
              </span>
              <input
                type="text"
                value={secretaryFlat}
                onChange={(e) => setSecretaryFlat(e.target.value)}
                disabled={loading}
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="mt-2 min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? t('cs.submitting') : t('cs.submit')}
            </button>
          </form>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
            >
              {trErr(error, 'cs.errCreate')}
            </p>
          )}
        </section>

        <div className="flex flex-col gap-3">
          <nav>
            <Link
              to="/create-or-join"
              className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
            >
              {t('cs.back')}
            </Link>
          </nav>
          <div className="[&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
            <SignOutButton />
          </div>
        </div>
      </div>
    </main>
  )
}
