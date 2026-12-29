import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import LiveCamera from '../components/LiveCamera.jsx'
import SignOutButton from '../components/SignOutButton.jsx'
import { useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'
import { joinSociety, uploadMemberPhoto } from '../services/index.js'

export default function JoinSociety() {
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()
  const { t, trErr } = useLanguage()

  const [societyName, setSocietyName] = useState('')
  const [societyCode, setSocietyCode] = useState('')
  const [name, setName] = useState(user?.name || '')
  const [role, setRole] = useState('resident')
  const [block, setBlock] = useState('')
  const [flat, setFlat] = useState('')
  const [residentsCount, setResidentsCount] = useState('')

  const [photoBlob, setPhotoBlob] = useState(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const isReapply = user?.membershipStatus === 'rejected'

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl)
      }
    }
  }, [photoPreviewUrl])

  function handlePhotoCapture(blob) {
    setPhotoBlob(blob)
    setPhotoPreviewUrl(URL.createObjectURL(blob))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)

    if (!photoBlob) {
      setError({ fallback: 'js.errPhotoRequired' })
      return
    }

    setLoading(true)
    try {
      const { path } = await uploadMemberPhoto({ file: photoBlob })
      await joinSociety({
        societyName,
        societyCode,
        name,
        photoPath: path,
        role,
        block: role === 'resident' ? block : null,
        flat: role === 'resident' ? flat : null,
        residentsCount:
          role === 'resident' && residentsCount !== '' ? Number(residentsCount) : null,
      })
      await refreshUser()
      navigate('/pending-approval', { replace: true })
    } catch (err) {
      setError({ raw: err?.message, fallback: 'js.errSubmit' })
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
            {isReapply ? t('js.titleReapply') : t('js.title')}
          </h1>
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-7 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-5">
          <p className="rounded-2xl bg-[#E0F2FE] border border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
            {t('js.info')}
          </p>
          {isReapply && (
            <p className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]">
              {t('js.reapplyBanner')}
            </p>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="text-lg font-bold text-[#0B1F3A] mb-1">{t('js.joiningAs')}</legend>
              <div className="grid grid-cols-2 gap-3">
                <label
                  className={
                    role === 'resident'
                      ? 'flex items-center justify-center gap-2.5 min-h-14 rounded-2xl border-2 border-[#0B1F3A] bg-[#E0F2FE] px-4 py-3 text-lg font-extrabold text-[#0B1F3A] cursor-pointer transition'
                      : 'flex items-center justify-center gap-2.5 min-h-14 rounded-2xl border-2 border-[#BAE6FD] bg-[#F0F7FF] px-4 py-3 text-lg font-semibold text-[#0B1F3A] cursor-pointer hover:border-[#7DD3FC] transition'
                  }
                >
                  <input
                    type="radio"
                    name="joinRole"
                    value="resident"
                    checked={role === 'resident'}
                    onChange={() => setRole('resident')}
                    disabled={loading}
                    className="h-5 w-5 shrink-0 accent-[#0B1F3A]"
                  />
                  <span>{t('role.resident')}</span>
                </label>
                <label
                  className={
                    role === 'guard'
                      ? 'flex items-center justify-center gap-2.5 min-h-14 rounded-2xl border-2 border-[#0B1F3A] bg-[#E0F2FE] px-4 py-3 text-lg font-extrabold text-[#0B1F3A] cursor-pointer transition'
                      : 'flex items-center justify-center gap-2.5 min-h-14 rounded-2xl border-2 border-[#BAE6FD] bg-[#F0F7FF] px-4 py-3 text-lg font-semibold text-[#0B1F3A] cursor-pointer hover:border-[#7DD3FC] transition'
                  }
                >
                  <input
                    type="radio"
                    name="joinRole"
                    value="guard"
                    checked={role === 'guard'}
                    onChange={() => setRole('guard')}
                    disabled={loading}
                    className="h-5 w-5 shrink-0 accent-[#0B1F3A]"
                  />
                  <span>{t('role.guard')}</span>
                </label>
              </div>
            </fieldset>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('js.societyName')}</span>
              <input
                type="text"
                value={societyName}
                onChange={(e) => setSocietyName(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('js.joinCode')}</span>
              <input
                type="text"
                value={societyCode}
                onChange={(e) => setSocietyCode(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-bold tracking-wider text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">{t('js.yourName')}</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            {role === 'resident' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">{t('js.block')}</span>
                    <input
                      type="text"
                      value={block}
                      onChange={(e) => setBlock(e.target.value)}
                      disabled={loading}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>
                  <label className="flex flex-col gap-2">
                    <span className="text-lg font-bold text-[#0B1F3A]">{t('js.flat')}</span>
                    <input
                      type="text"
                      value={flat}
                      onChange={(e) => setFlat(e.target.value)}
                      disabled={loading}
                      required
                      className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </label>
                </div>
                <label className="flex flex-col gap-2">
                  <span className="text-lg font-bold text-[#0B1F3A]">
                    {t('js.residentsCount')}
                  </span>
                  <input
                    type="number"
                    min="1"
                    value={residentsCount}
                    onChange={(e) => setResidentsCount(e.target.value)}
                    disabled={loading}
                    className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold tabular-nums text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </label>
              </>
            )}

            <div className="[&_section]:rounded-2xl [&_section]:border-2 [&_section]:border-[#7DD3FC] [&_section]:bg-[#F0F7FF] [&_section]:p-4 [&_section]:flex [&_section]:flex-col [&_section]:gap-3 [&_span]:text-lg [&_span]:font-bold [&_span]:text-[#0B1F3A] [&_video]:w-full [&_video]:max-w-sm [&_video]:rounded-2xl [&_video]:border-2 [&_video]:border-[#0B1F3A] [&_video]:mx-auto [&_img]:w-44 [&_img]:h-44 [&_img]:object-cover [&_img]:rounded-2xl [&_img]:border-2 [&_img]:border-[#0B1F3A] [&_img]:mx-auto [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-[#E0F2FE] [&_button]:border-2 [&_button]:border-[#0B1F3A] [&_button]:px-5 [&_button]:py-3 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:bg-[#BAE6FD] [&_button:disabled]:opacity-50 [&_button:disabled]:cursor-not-allowed [&_div.flex.gap-2]:flex-col sm:[&_div.flex.gap-2]:flex-row [&_p[role=alert]]:rounded-2xl [&_p[role=alert]]:bg-white [&_p[role=alert]]:border-2 [&_p[role=alert]]:border-[#0B1F3A] [&_p[role=alert]]:border-l-8 [&_p[role=alert]]:px-4 [&_p[role=alert]]:py-3 [&_p[role=alert]]:text-base [&_p[role=alert]]:font-bold [&_p[role=alert]]:text-[#0B1F3A]">
              <LiveCamera
                label={t('js.photoLabel')}
                facingMode="user"
                alt={t('js.photoAlt')}
                disabled={loading}
                onCapture={handlePhotoCapture}
                previewUrl={photoPreviewUrl}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? t('js.submitting') : isReapply ? t('js.submitReapply') : t('js.submit')}
            </button>
          </form>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
            >
              {trErr(error.raw, error.fallback)}
            </p>
          )}
        </section>

        <div className="flex flex-col gap-3">
          <nav>
            {isReapply ? (
              <Link
                to="/pending-approval"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
              >
                {t('js.backPending')}
              </Link>
            ) : (
              <Link
                to="/create-or-join"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
              >
                {t('js.backCoj')}
              </Link>
            )}
          </nav>
          <div className="[&_div]:flex [&_div]:flex-col [&_div]:gap-2 [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-white [&_button]:border-2 [&_button]:border-[#0B1F3A]/25 [&_button]:px-6 [&_button]:py-3.5 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:border-[#0B1F3A] [&_button:hover]:bg-[#F0F7FF] [&_button:disabled]:opacity-50 [&_p]:rounded-2xl [&_p]:bg-white [&_p]:border-2 [&_p]:border-[#0B1F3A] [&_p]:border-l-8 [&_p]:px-4 [&_p]:py-3 [&_p]:text-base [&_p]:font-bold [&_p]:text-[#0B1F3A]">
            <SignOutButton />
          </div>
        </div>
      </div>
    </main>
  )
}
