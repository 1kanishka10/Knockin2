import { useLocation } from 'react-router-dom'
import { useLanguage } from '../context/languageHelpers.js'

export default function LanguageToggle({ inline = false }) {
  const { pathname } = useLocation()
  const { lang, setLang } = useLanguage()

  if (!inline && pathname.startsWith('/guard')) {
    return null
  }

  const wrapperClass = inline
    ? 'shrink-0 inline-flex items-center rounded-full bg-white/95 p-1 shadow-lg shadow-[#0B1F3A]/20 ring-2 ring-[#7DD3FC]/70 backdrop-blur'
    : 'absolute top-3 right-3 z-50 inline-flex items-center rounded-full bg-white/95 p-1 shadow-lg shadow-[#0B1F3A]/20 ring-2 ring-[#7DD3FC]/70 backdrop-blur'

  return (
    <div
      role="group"
      aria-label="Language"
      className={wrapperClass}
    >
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={
          lang === 'en'
            ? 'rounded-full bg-[#0B1F3A] px-3 py-1 text-xs sm:text-sm font-bold text-white transition'
            : 'rounded-full px-3 py-1 text-xs sm:text-sm font-bold text-[#0B1F3A] hover:bg-[#E0F2FE] transition'
        }
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('hi')}
        aria-pressed={lang === 'hi'}
        className={
          lang === 'hi'
            ? 'rounded-full bg-[#0B1F3A] px-3 py-1 text-xs sm:text-sm font-bold text-white transition'
            : 'rounded-full px-3 py-1 text-xs sm:text-sm font-bold text-[#0B1F3A] hover:bg-[#E0F2FE] transition'
        }
      >
        हिंदी
      </button>
    </div>
  )
}
