import { Navigate } from 'react-router-dom'
import { getDefaultRouteForUser, useAuth } from '../context/authHelpers.js'

export default function Splash() {
  const { user, loading, error, refreshUser } = useAuth()

  if (loading) {
    return (
      <main className="min-h-dvh w-full bg-[#0B1F3A] flex flex-col items-center justify-center px-6 py-10 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-[#38BDF8]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-[#7DD3FC]/15 blur-3xl"
        />
        <div className="relative flex flex-col items-center gap-6 text-center">
          <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-[#E0F2FE] text-[#0B1F3A] shadow-2xl shadow-[#071529]/40 ring-4 ring-[#7DD3FC]/40">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-14 w-14"
            >
              <path d="M4 20h16" />
              <path d="M6 20V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v15" />
              <circle cx="14.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
              <path d="M2.5 9.5c.8-1 1.8-1.5 2.5-1.5" />
              <path d="M21.5 9.5c-.8-1-1.8-1.5-2.5-1.5" />
            </svg>
          </div>
          <div className="flex flex-col items-center gap-2">
            <h1 className="text-5xl font-extrabold tracking-tight text-white leading-none">
              KnockIn
            </h1>
            <p className="text-lg sm:text-xl font-medium text-[#BAE6FD]">Loading...</p>
          </div>
          <div
            aria-hidden="true"
            className="h-10 w-10 rounded-full border-4 border-[#BAE6FD]/30 border-t-[#38BDF8] animate-spin"
          />
        </div>
      </main>
    )
  }

  if (error) {
    return (
      <main className="min-h-dvh w-full bg-[#F0F7FF] flex flex-col sm:items-center sm:justify-center sm:px-6 sm:py-10">
        <div className="w-full flex-1 flex flex-col sm:flex-none sm:max-w-md sm:rounded-[2rem] sm:overflow-hidden sm:bg-white sm:shadow-2xl sm:shadow-[#0B1F3A]/15 sm:border sm:border-[#BAE6FD]">
          <header className="relative overflow-hidden bg-[#0B1F3A] px-6 pt-12 pb-16 sm:pt-10 sm:pb-10 text-center rounded-b-[2.5rem] sm:rounded-b-none">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#38BDF8]/20 blur-2xl"
            />
            <div className="relative flex flex-col items-center gap-4">
              <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-[#E0F2FE] text-[#0B1F3A] shadow-lg ring-4 ring-[#7DD3FC]/40">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-11 w-11"
                >
                  <path d="M4 20h16" />
                  <path d="M6 20V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v15" />
                  <circle cx="14.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
                  <path d="M2.5 9.5c.8-1 1.8-1.5 2.5-1.5" />
                  <path d="M21.5 9.5c-.8-1-1.8-1.5-2.5-1.5" />
                </svg>
              </div>
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-none">
                KnockIn
              </h1>
            </div>
          </header>

          <section className="relative -mt-8 mx-4 mb-8 flex-1 sm:flex-none sm:mx-0 sm:mt-0 sm:mb-0 rounded-[2rem] sm:rounded-none bg-white px-6 py-8 shadow-xl shadow-[#0B1F3A]/10 sm:shadow-none border border-[#BAE6FD] sm:border-0 flex flex-col gap-5">
            <p
              role="alert"
              className="rounded-2xl bg-white border-2 border-[#0B1F3A] border-l-8 px-4 py-4 text-base sm:text-lg font-bold text-[#0B1F3A] shadow-sm"
            >
              {error}
            </p>
            <button
              type="button"
              onClick={refreshUser}
              className="min-h-16 w-full rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-bold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition"
            >
              Retry
            </button>
          </section>
        </div>
      </main>
    )
  }

  return <Navigate to={getDefaultRouteForUser(user)} replace />
}
