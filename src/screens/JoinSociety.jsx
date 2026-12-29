import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import LiveCamera from '../components/LiveCamera.jsx'
import SignOutButton from '../components/SignOutButton.jsx'
import { useAuth } from '../context/authHelpers.js'
import { joinSociety, uploadMemberPhoto } from '../services/index.js'

export default function JoinSociety() {
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()

  const [societyName, setSocietyName] = useState('')
  const [societyCode, setSocietyCode] = useState('')
  const [name, setName] = useState(user?.name || '')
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
      setError('Please capture a live camera photo first.')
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
        block,
        flat,
        residentsCount: residentsCount === '' ? null : Number(residentsCount),
      })
      await refreshUser()
      navigate('/pending-approval', { replace: true })
    } catch (err) {
      setError(err?.message || 'Could not submit join request.')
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
        <div className="relative mx-auto w-full max-w-xl flex items-center gap-3.5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#E0F2FE] text-[#0B1F3A] shadow-md ring-2 ring-[#7DD3FC]/50">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-8 w-8"
            >
              <path d="M4 20h16" />
              <path d="M6 20V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v15" />
              <circle cx="14.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
              <path d="M2.5 9.5c.8-1 1.8-1.5 2.5-1.5" />
              <path d="M21.5 9.5c-.8-1-1.8-1.5-2.5-1.5" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xl font-extrabold tracking-tight text-white leading-none">
              KnockIn
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold text-[#BAE6FD] leading-tight">
              {isReapply ? 'Re-apply to Society' : 'Join Society'}
            </h1>
          </div>
        </div>
      </header>

      <div className="relative -mt-8 mx-auto w-full max-w-xl px-4 sm:px-6 pb-10 flex flex-col gap-5">
        <section className="rounded-[2rem] bg-white border border-[#BAE6FD] p-5 sm:p-7 shadow-xl shadow-[#0B1F3A]/10 flex flex-col gap-5">
          <p className="rounded-2xl bg-[#E0F2FE] border border-[#7DD3FC] px-4 py-3 text-base sm:text-lg font-semibold text-[#0B1F3A]">
            All members join as residents. Secretary can appoint guards after approval.
          </p>
          {isReapply && (
            <p className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3 text-base sm:text-lg font-bold text-[#0B1F3A]">
              Your previous request was rejected. You can submit a new request below.
            </p>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-lg font-bold text-[#0B1F3A]">Society name</span>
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
              <span className="text-lg font-bold text-[#0B1F3A]">Society join code</span>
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
              <span className="text-lg font-bold text-[#0B1F3A]">Your name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
                required
                className="min-h-14 w-full rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] px-4 py-3 text-xl font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#BAE6FD] disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-2">
                <span className="text-lg font-bold text-[#0B1F3A]">Block / Wing</span>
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
                <span className="text-lg font-bold text-[#0B1F3A]">Flat number</span>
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
                Number of residents (optional)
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

            <div className="[&_section]:rounded-2xl [&_section]:border-2 [&_section]:border-[#7DD3FC] [&_section]:bg-[#F0F7FF] [&_section]:p-4 [&_section]:flex [&_section]:flex-col [&_section]:gap-3 [&_span]:text-lg [&_span]:font-bold [&_span]:text-[#0B1F3A] [&_video]:w-full [&_video]:max-w-sm [&_video]:rounded-2xl [&_video]:border-2 [&_video]:border-[#0B1F3A] [&_video]:mx-auto [&_img]:w-44 [&_img]:h-44 [&_img]:object-cover [&_img]:rounded-2xl [&_img]:border-2 [&_img]:border-[#0B1F3A] [&_img]:mx-auto [&_button]:min-h-14 [&_button]:w-full [&_button]:rounded-2xl [&_button]:bg-[#E0F2FE] [&_button]:border-2 [&_button]:border-[#0B1F3A] [&_button]:px-5 [&_button]:py-3 [&_button]:text-lg [&_button]:font-bold [&_button]:text-[#0B1F3A] [&_button:hover]:bg-[#BAE6FD] [&_button:disabled]:opacity-50 [&_button:disabled]:cursor-not-allowed [&_div.flex.gap-2]:flex-col sm:[&_div.flex.gap-2]:flex-row [&_p[role=alert]]:rounded-2xl [&_p[role=alert]]:bg-white [&_p[role=alert]]:border-2 [&_p[role=alert]]:border-[#0B1F3A] [&_p[role=alert]]:border-l-8 [&_p[role=alert]]:px-4 [&_p[role=alert]]:py-3 [&_p[role=alert]]:text-base [&_p[role=alert]]:font-bold [&_p[role=alert]]:text-[#0B1F3A]">
              <LiveCamera
                label="Live camera photo (required)"
                facingMode="user"
                alt="Captured selfie preview"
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
              {loading ? 'Uploading & submitting...' : isReapply ? 'Apply Again' : 'Submit Join Request'}
            </button>
          </form>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-3.5 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
            >
              {error}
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
                Back to Pending Approval
              </Link>
            ) : (
              <Link
                to="/create-or-join"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-6 py-3.5 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] transition text-center"
              >
                Back to Create or Join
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
