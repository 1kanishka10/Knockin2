import { Link } from 'react-router-dom'
import SignOutButton from '../components/SignOutButton.jsx'
import { useAuth } from '../context/authHelpers.js'
import { useLanguage } from '../context/languageHelpers.js'

export default function CreateOrJoin() {
  const { user } = useAuth()
  const { t } = useLanguage()

  return (
    <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col sm:items-center sm:justify-center sm:px-6 sm:py-10">
      <div className="w-full flex-1 flex flex-col sm:flex-none sm:max-w-md sm:rounded-[2rem] sm:overflow-hidden sm:bg-white sm:shadow-2xl sm:shadow-[#0B1F3A]/15 sm:border sm:border-[#BAE6FD]">
        <header className="relative overflow-hidden bg-[#0B1F3A] px-6 pt-6 pb-10 sm:pt-10 sm:pb-10 text-center rounded-b-[2rem] sm:rounded-b-none">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#38BDF8]/20 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-12 h-44 w-44 rounded-full bg-[#7DD3FC]/15 blur-2xl"
          />

          <div className="relative flex flex-col items-center gap-2.5 sm:gap-4">
            <div className="inline-flex items-center justify-center rounded-2xl sm:rounded-3xl bg-white px-4 py-2.5 sm:px-6 sm:py-4 shadow-lg ring-4 ring-[#7DD3FC]/40">
              <img
                src="/knockin-logo.png"
                alt="Knockin"
                className="h-11 sm:h-20 w-auto max-w-[200px] sm:max-w-[240px] object-contain"
              />
            </div>
            <h1 className="text-base sm:text-xl font-semibold text-[#BAE6FD]">
              {t('coj.title')}
            </h1>
          </div>
        </header>

        <section className="relative -mt-6 mx-4 mb-4 flex-1 sm:flex-none sm:mx-0 sm:mt-0 sm:mb-0 rounded-[1.5rem] sm:rounded-none bg-white px-4 py-5 sm:px-6 sm:py-8 shadow-xl shadow-[#0B1F3A]/10 sm:shadow-none border border-[#BAE6FD] sm:border-0 flex flex-col gap-3 sm:gap-5">
          {user?.phone && (
            <p className="rounded-2xl bg-[#E0F2FE] border border-[#7DD3FC] px-3 py-2.5 sm:px-4 sm:py-3.5 text-center text-sm sm:text-lg font-bold text-[#0B1F3A] break-all">
              {t('coj.signedInAs', { phone: user.phone })}
            </p>
          )}

          <nav className="flex flex-col gap-2.5 sm:gap-4">
            <Link
              to="/create-society"
              className="flex min-h-12 sm:min-h-16 w-full items-center justify-center rounded-2xl bg-[#0B1F3A] px-4 py-3 sm:px-6 sm:py-4 text-base sm:text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition text-center"
            >
              {t('coj.createSociety')}
            </Link>
            <Link
              to="/join-society"
              className="flex min-h-12 sm:min-h-16 w-full items-center justify-center rounded-2xl bg-[#E0F2FE] border-2 border-[#7DD3FC] px-4 py-3 sm:px-6 sm:py-4 text-base sm:text-xl font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition text-center"
            >
              {t('coj.joinSociety')}
            </Link>
          </nav>

          <div className="pt-1 sm:pt-2">
            <SignOutButton />
          </div>
        </section>
      </div>
    </main>
  )
}
