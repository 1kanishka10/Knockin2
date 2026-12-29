import { createContext, useContext } from 'react'

export const LanguageContext = createContext({
  lang: 'en',
  setLang: () => {},
  t: (key) => key,
  trErr: (msg, fallbackKey) => msg || fallbackKey || '',
})

export function useLanguage() {
  return useContext(LanguageContext)
}
