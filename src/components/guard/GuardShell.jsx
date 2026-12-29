import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/authHelpers.js'
import { useLanguage } from '../../context/languageHelpers.js'
import LanguageToggle from '../LanguageToggle.jsx'
import { formatShiftSummary, isCurrentlyOnShift } from './guardHelpers.js'
import { KnockinShieldMark, MenuPanelIcon } from './GuardIcons.jsx'

/**
 * Shared 100dvh mobile-portrait guard shell matching docs/guard-prototype.html.
 * - Header: menu icon, guard name, ••• button on ONE line (no EN | Hindi button).
 * - Shift card: green dot when on shift; closes on outside tap or when menu opens.
 * - Side menu: shield part of public/knockin-logo.png beside "Knockin".
 * - No page scrolling; children control their own internal scrolling and pinned bottom actions.
 */
export default function GuardShell({
  user,
  shifts = [],
  onRefreshShift,
  activeNav = 'home',
  onSelectNav,
  children,
}) {
  const navigate = useNavigate()
  const { signOutUser } = useAuth()
  const { t } = useLanguage()
  const [menuOpen, setMenuOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [signOutBusy, setSignOutBusy] = useState(false)
  const [signOutError, setSignOutError] = useState(null)

  const guardName = (user?.name || '').trim() || t('role.guard')
  const isOnShift = isCurrentlyOnShift(shifts, user?.isOnShift)
  const shiftSummary = formatShiftSummary(shifts, t)
  const activeGate = shifts.find((s) => s.isActive)?.gateName || shifts[0]?.gateName || ''

  // Close popovers on Escape key.
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setInfoOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  function handleOpenMenu() {
    setInfoOpen(false) // Written rule: shift card closes on menu open.
    setMenuOpen(true)
  }

  function handleToggleInfo() {
    setMenuOpen(false)
    setInfoOpen((prev) => !prev)
  }

  async function handleRefreshClick() {
    if (!onRefreshShift || refreshing) return
    setRefreshing(true)
    setJustRefreshed(false)
    try {
      await onRefreshShift()
      setJustRefreshed(true)
      setTimeout(() => setJustRefreshed(false), 1500)
    } finally {
      setRefreshing(false)
    }
  }

  function handleNav(target) {
    setMenuOpen(false)
    setInfoOpen(false)
    if (typeof onSelectNav === 'function') {
      onSelectNav(target)
      return
    }
    if (target === 'saved') {
      navigate('/guard/visitor')
    } else if (target === 'live') {
      navigate('/guard', { state: { view: 'live' } })
    } else if (target === 'shifts') {
      navigate('/guard', { state: { view: 'shifts' } })
    } else {
      navigate('/guard', { state: { view: 'home' } })
    }
  }

  async function handleSignOut() {
    setSignOutBusy(true)
    setSignOutError(null)
    try {
      await signOutUser()
      navigate('/login', { replace: true })
    } catch (err) {
      setSignOutError(err?.message || t('gui.signOutError'))
      setSignOutBusy(false)
    }
  }

  const navItems = [
    { id: 'home', label: t('gui.navHome') },
    { id: 'saved', label: t('gui.navSaved') },
    { id: 'live', label: t('gui.navLive') },
    { id: 'shifts', label: t('gui.navMyShift') },
  ]

  return (
    <div className="h-dvh w-full overflow-hidden bg-[#DCEEFF]/40 flex justify-center">
      <div className="relative flex flex-col h-dvh w-full max-w-[420px] bg-white text-[#0B1F3A] overflow-hidden shadow-xl">
        {/* Single-line header: menu, guard name, ••• */}
        <header className="shrink-0 bg-[#0B1F3A] text-white flex items-center gap-2.5 px-3 py-2.5 h-[54px] z-20">
          <button
            type="button"
            onClick={handleOpenMenu}
            aria-label={t('gui.openMenu')}
            className="shrink-0 inline-flex items-center justify-center rounded-[10px] border-2 border-[#93C5FD] bg-transparent text-white px-2.5 py-1.5 hover:bg-white/10 active:scale-95 transition"
          >
            <MenuPanelIcon />
          </button>

          <div className="flex-1 min-w-0 flex items-center gap-2">
            <span className="truncate font-bold text-[16px] leading-none">{guardName}</span>
            <button
              type="button"
              onClick={handleToggleInfo}
              aria-label={t('gui.shiftDetails')}
              aria-expanded={infoOpen}
              className="shrink-0 inline-flex items-center justify-center rounded-[10px] border-2 border-[#93C5FD] bg-transparent text-white text-xs font-bold leading-none px-2.5 py-1.5 tracking-widest hover:bg-white/10 active:scale-95 transition"
            >
              •••
            </button>
          </div>

          <LanguageToggle inline />
        </header>

        {/* Backdrop to close shift card on outside tap */}
        {infoOpen && (
          <button
            type="button"
            aria-label={t('gui.closeShiftDetails')}
            onClick={() => setInfoOpen(false)}
            className="fixed inset-0 z-20 bg-transparent cursor-default"
          />
        )}

        {/* Floating Shift Card */}
        {infoOpen && (
          <div
            role="dialog"
            aria-label={t('gui.shiftDetails')}
            className="absolute top-[58px] left-5 right-5 z-30 rounded-[14px] border-2 border-[#93C5FD] bg-white p-3.5 shadow-lg text-[#0B1F3A] flex flex-col gap-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[15px] font-bold">
                {t('gui.shiftLabel', { summary: shiftSummary })}
              </strong>
              <button
                type="button"
                onClick={handleRefreshClick}
                disabled={refreshing}
                aria-label={t('gui.refreshShift')}
                className="shrink-0 rounded-[10px] border-2 border-[#16a34a] bg-[#16a34a] text-white font-bold text-sm px-3 py-1 leading-none hover:brightness-95 active:scale-95 transition disabled:opacity-60"
              >
                {refreshing ? '…' : justRefreshed ? '✓' : '↻'}
              </button>
            </div>
            {(user?.societyName || activeGate) && (
              <p className="text-sm font-medium text-[#0B1F3A]/85 truncate">
                {user?.societyName || activeGate}
              </p>
            )}
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span
                aria-hidden="true"
                className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${
                  isOnShift ? 'bg-[#16a34a]' : 'bg-[#c62828]'
                }`}
              />
              <span>{isOnShift ? t('gui.onShift') : t('gui.offShift')}</span>
            </p>
          </div>
        )}

        {/* Side Menu Backdrop */}
        {menuOpen && (
          <button
            type="button"
            aria-label={t('gui.closeMenu')}
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 z-30 bg-[#0B1F3A]/35 cursor-default"
          />
        )}

        {/* Slide-out Side Menu */}
        <nav
          aria-label={t('gui.sideMenu')}
          aria-hidden={!menuOpen}
          className={`absolute inset-y-0 left-0 w-[78%] max-w-[310px] z-40 bg-white border-r-2 border-[#93C5FD] p-3.5 flex flex-col gap-1.5 shadow-2xl transition-transform duration-200 ease-out ${
            menuOpen ? 'translate-x-0' : '-translate-x-[105%] pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-2 pb-2 mb-1 border-b border-[#DCEEFF]">
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label={t('gui.closeMenu')}
              className="shrink-0 inline-flex items-center justify-center rounded-[10px] border-0 bg-transparent text-[#0B1F3A] p-1.5 hover:bg-[#DCEEFF] transition"
            >
              <MenuPanelIcon />
            </button>
            <KnockinShieldMark className="w-7 h-8" />
            <span className="text-[20px] font-extrabold tracking-tight text-[#0B1F3A] leading-none">
              Knockin
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1">
            {navItems.map((item) => {
              const isActive = activeNav === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full text-left rounded-[12px] px-3.5 py-2.5 text-[15px] font-semibold transition ${
                    isActive
                      ? 'bg-[#DCEEFF] text-[#0B1F3A]'
                      : 'bg-transparent text-[#0B1F3A] hover:bg-[#DCEEFF]/60'
                  }`}
                >
                  {item.label}
                </button>
              )
            })}
          </div>

          <div className="pt-2 border-t border-[#DCEEFF] flex flex-col gap-1.5">
            {signOutError && (
              <p role="alert" className="text-xs font-semibold text-[#c62828] px-1">
                {signOutError}
              </p>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signOutBusy}
              className="w-full rounded-[12px] bg-[#c62828] text-white font-semibold text-[15px] py-2.5 px-4 text-center hover:brightness-95 active:scale-[0.99] transition disabled:opacity-60"
            >
              {signOutBusy ? t('gui.signingOut') : t('gui.signOut')}
            </button>
          </div>
        </nav>

        {/* Main Viewport Area (non-scrolling outer wrapper; views manage inner scroll) */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  )
}
