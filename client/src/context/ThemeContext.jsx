import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext.jsx'

const ThemeContext = createContext(null)
const storageKey = 'agrisol_theme'

function initialTheme() {
  try { return localStorage.getItem(storageKey) === 'dark' ? 'dark' : 'light' }
  catch { return 'light' }
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(initialTheme)
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try { localStorage.setItem(storageKey, theme) } catch { /* Private browsing */ }
  }, [theme])
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}

export function ThemeToggle() {
  const { t } = useLanguage()
  const { theme, setTheme } = useContext(ThemeContext)
  const dark = theme === 'dark'
  const Icon = dark ? Sun : Moon
  const label = t(dark ? 'Switch to light theme' : 'Switch to dark theme')
  return <button type="button" className="theme-toggle" aria-label={label} title={label}
    onClick={() => setTheme(dark ? 'light' : 'dark')}><Icon size={23} /></button>
}
