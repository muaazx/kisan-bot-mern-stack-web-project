import { createContext, useContext, useEffect, useState } from 'react'
import { translate } from './translations.js'

const storageKey = 'agrisol_lang'

function language(lang) {
  const isUrdu = lang === 'ur'
  return {
    lang, isUrdu, dir: isUrdu ? 'rtl' : 'ltr', locale: isUrdu ? 'ur-PK' : 'en-GB',
    t: (key, vars) => translate(lang, key, vars),
  }
}

const languages = { en: language('en'), ur: language('ur') }
const LanguageContext = createContext(languages.en)

function savedLanguage() {
  try { return localStorage.getItem(storageKey) === 'ur' ? 'ur' : 'en' }
  catch { return 'en' }
}

export function LanguageProvider({ children }) {
  const [lang, update] = useState(savedLanguage)
  const current = languages[lang]
  const setLang = value => update(value === 'ur' ? 'ur' : 'en')
  const toggleLang = () => update(previous => previous === 'ur' ? 'en' : 'ur')

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = current.dir
    document.title = current.t('AgriSol · Farm assistant')
    try { localStorage.setItem(storageKey, lang) }
    catch { /* Language selection still works when browser storage is blocked. */ }
  }, [lang, current])

  return <LanguageContext.Provider value={{ ...current, setLang, toggleLang }}>
    {children}
  </LanguageContext.Provider>
}

export const useLanguage = () => useContext(LanguageContext)
