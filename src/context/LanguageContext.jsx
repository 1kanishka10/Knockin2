import { useCallback, useEffect, useMemo, useState } from 'react'
import { translateError, translateText } from '../i18n/translations.js'
import { LanguageContext } from './languageHelpers.js'

const STORAGE_KEY = 'knockin_ui_lang'

function getInitialLanguage() {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'hi' || saved === 'en') return saved
  } catch {
    // Ignore storage access errors.
  }
  return 'en'
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(getInitialLanguage)

  const setLang = useCallback((nextLang) => {
    const normalized = nextLang === 'hi' ? 'hi' : 'en'
    setLangState(normalized)
    try {
      window.localStorage.setItem(STORAGE_KEY, normalized)
    } catch {
      // Ignore storage errors.
    }
  }, [])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang
    }
  }, [lang])

  const t = useCallback(
    (key, vars) => translateText(lang, key, vars),
    [lang],
  )

  const trErr = useCallback(
    (message, fallbackKey) => translateError(lang, message, fallbackKey),
    [lang],
  )

  const value = useMemo(
    () => ({ lang, setLang, t, trErr }),
    [lang, setLang, t, trErr],
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}
