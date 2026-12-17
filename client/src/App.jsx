import { LanguageProvider, useLanguage } from './i18n/LanguageContext.jsx'
import { ThemeProvider, ThemeToggle } from './context/ThemeContext.jsx'
import { useEffect, useRef, useState } from 'react'
import { House, CloudSun, ChartNoAxesCombined, MessagesSquare, Landmark, Leaf, Menu, X, Sparkles, LogOut } from 'lucide-react'
import LoginPage from './features/auth/LoginPage.jsx'
import { useOwnerSession } from './features/auth/useOwnerSession.js'
import SystemStatus from './components/SystemStatus.jsx'
import HomePanel from './features/home/HomePanel.jsx'
import WeatherPanel from './features/weather/WeatherPanel.jsx'
import RatesPanel from './features/rates/RatesPanel.jsx'
import SchemesPanel from './features/schemes/SchemesPanel.jsx'
import ChatPanel from './features/chat/ChatPanel.jsx'

export const sections = [
  { id: 'home', title: 'Home', icon: House },
  { id: 'weather', title: 'Weather', icon: CloudSun },
  { id: 'rates', title: 'Crop Rates', icon: ChartNoAxesCombined },
  { id: 'chat', title: 'KisanBot', icon: MessagesSquare },
  { id: 'schemes', title: 'Govt Schemes', icon: Landmark },
]

function Brand({ action }) {
  const { t } = useLanguage()
  return <button className="brand" onClick={action} aria-label={t("AgriSol home")}>
    <span><Leaf size={20} /></span>{t("AgriSol")}
  </button>
}

function LanguageSwitch() {
  const { lang, setLang, t } = useLanguage()
  return <div className="language-switch" dir="ltr" role="group" aria-label={t('Language')}>
    <button type="button" lang="en" aria-label="English" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
    <button type="button" lang="ur" aria-label="اردو" aria-pressed={lang === 'ur'} onClick={() => setLang('ur')}>اردو</button>
  </div>
}

export default function App() {
  return <LanguageProvider><ThemeProvider><AuthGate /></ThemeProvider></LanguageProvider>
}

function AuthGate() {
  const { t } = useLanguage()
  const auth = useOwnerSession()
  if (auth.state === 'checking') return <main className="login-page" role="status">{t('Checking session…')}</main>
  if (auth.state !== 'active') return <LoginPage auth={auth}><LanguageSwitch /></LoginPage>
  return <Shell signOut={auth.signOut} />
}

const narrow = '(max-width: 959px)'

function useDrawer() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(narrow).matches)
  const [open, setOpen] = useState(false)
  const trigger = useRef(null)
  const close = useRef(null)
  useEffect(() => {
    const media = window.matchMedia(narrow)
    function resize() {
      setMobile(media.matches)
      if (!media.matches) setOpen(false)
    }
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    close.current.focus()
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false)
      if (event.key !== 'Tab') return
      const items = document.querySelectorAll('#sidebar button:not([tabindex="-1"]), #sidebar summary')
      const first = items[0]
      const last = items[items.length - 1]
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
      trigger.current?.focus({ preventScroll: true })
    }
  }, [open])
  return { mobile, open, setOpen, trigger, close }
}

function Shell({ signOut }) {
  const { t, isUrdu } = useLanguage()
  const [selected, setSelected] = useState('home')
  const [weather, setWeather] = useState(null)
  const [prefill, setPrefill] = useState(null)
  const [chatOpened, setChatOpened] = useState(false)

  const { mobile, open, setOpen, trigger, close } = useDrawer()
  function select(id, keepMenu = false) {
    if (!keepMenu) setOpen(false)
    if (id === 'chat') setChatOpened(true)
    setSelected(id)
    window.scrollTo(0, 0)
  }
  function ask(text, schemeTitle) {
    setPrefill({ text, schemeTitle })
    select('chat')
  }
  function navigate(event) {
    const index = sections.findIndex(item => item.id === selected)
    const step = isUrdu ? -1 : 1
    const next = {
      ArrowDown: (index + 1) % sections.length, ArrowUp: (index + sections.length - 1) % sections.length,
      ArrowRight: (index + sections.length + step) % sections.length,
      ArrowLeft: (index + sections.length - step) % sections.length, Home: 0, End: sections.length - 1 }
    if (!Object.hasOwn(next, event.key)) return
    event.preventDefault()
    select(sections[next[event.key]].id, true)
    event.currentTarget.children[next[event.key]].focus()
  }

  return <>
    {mobile && <header className="mobile-bar" inert={open}>
      <Brand action={() => select('home')} />
      <span>{t(sections.find(item => item.id === selected).title)}</span>
      <button ref={trigger} className="round menu-toggle" aria-controls="sidebar" aria-expanded={open}
        aria-label={t('Open menu')} onClick={() => setOpen(!open)}><Menu /></button>
    </header>}
    {open && <div className="backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
    <aside id="sidebar" className="sidebar" data-open={open} inert={mobile && !open}
      role={open ? 'dialog' : undefined} aria-modal={open || undefined} aria-label={t('Farm tools')}>
      <div className="identity">
        <Brand action={() => select('home')} />
        <span>{t('KisanBot')}</span>
        {mobile && <button className="round menu-close" ref={close} aria-label={t('Close menu')}
          onClick={() => setOpen(false)}><X /></button>}
      </div>
      <nav className="switcher" role="tablist" aria-orientation="vertical" aria-label={t('Farm tools')} onKeyDown={navigate}>
        {sections.map(({ id, title, icon: Icon }) => (
          <button key={id} role="tab" id={id} aria-controls="content" aria-current={selected === id ? 'page' : undefined}
            aria-selected={selected === id} tabIndex={selected === id ? 0 : -1} onClick={() => select(id)}>
            <Icon size={21} />{t(title)}
          </button>
        ))}
      </nav>
      <div className="utilities">
        <SystemStatus />
        <LanguageSwitch />
        <button className="btn ask" onClick={() => select('chat')}><Sparkles size={18} />{t('Ask KisanBot')}</button>
        <button className="btn sign-out" onClick={signOut}><LogOut size={18} />{t('Sign Out')}</button>
      </div>
    </aside>
    <div className="workspace" data-page={selected} inert={open}>
      <main className="wrap">
        <section id="content" role="tabpanel" aria-labelledby={selected} tabIndex={0}>
          {selected === 'home' && <HomePanel onSelect={select} />}
          <div hidden={selected !== 'weather'}><WeatherPanel active={selected === 'weather'} onWeather={setWeather} /></div>
          {selected === 'rates' && <RatesPanel />}
          {selected === 'schemes' && <SchemesPanel onAsk={ask} />}
          {chatOpened && <div hidden={selected !== 'chat'}>
            <ChatPanel active={selected === 'chat'} prefill={prefill} weather={weather} />
          </div>}
        </section>
      </main>
      {selected !== 'chat' && <footer className="site-footer">
        <div className="wrap">
          <nav aria-label={t("Quick links")}>{sections.slice(1).map(({ id, title }) =>
            <button key={id} onClick={() => select(id)}>{t(title)}</button>)}</nav>
          <small>© {new Date().getFullYear()} {t("AgriSol")} · {t("KisanBot")}</small>
        </div>
      </footer>}
      <ThemeToggle />
    </div>
  </>
}
