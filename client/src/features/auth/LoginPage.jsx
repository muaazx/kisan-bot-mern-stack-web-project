import { useState } from 'react'
import { Eye, EyeOff, Leaf, LoaderCircle, LockKeyhole, LogIn, UserRound } from 'lucide-react'
import { ThemeToggle } from '../../context/ThemeContext.jsx'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import './login.css'

export default function LoginPage({ auth, children }) {
  const { t } = useLanguage()
  const [visible, setVisible] = useState(false)
  const [missing, setMissing] = useState(false)
  const busy = auth.state === 'entering' || auth.state === 'leaving'
  const error = missing ? 'Enter your username and password.' : auth.error
  function submit(event) {
    event.preventDefault()
    if (busy) return
    const { username, password } = event.currentTarget.elements
    if (!username.value.trim() || !password.value) return setMissing(true)
    setMissing(false)
    setVisible(false)
    auth.signIn(username.value, password.value)
    password.value = ''
  }
  return <main className="login-page login-split">
    <div className="login-landscape">
      <img src="/images/hero-1.jpg" alt="" />
      <div className="brand"><span><Leaf size={23} /></span>{t('AgriSol')}</div>
      <div className="login-caption">
        <p>{t('Smarter Farming, Simple Advice.')}</p>
        <span>{t('Local weather, mandi rates and crop advice.')}</span>
      </div>
    </div>
    <section className="login-card" aria-labelledby="login-title">
      <div className="login-tools">
        {children}
        <ThemeToggle />
      </div>
      <form method="post" onSubmit={submit} noValidate aria-busy={busy}>
        <div>
          <h1 id="login-title">{t('Welcome back')}</h1>
          <p>{t('Sign in to your farm workspace.')}</p>
        </div>
        {error && <p className="login-error" role="alert">{t(error)}</p>}
        {auth.state === 'retry'
          ? <button type="button" className="btn primary" onClick={auth.signOut}>{t('Retry sign out')}</button>
          : <>
            <div>
              <label htmlFor="username">{t('Username')}</label>
              <div className="login-input">
                <UserRound size={19} />
                <input id="username" name="username" autoComplete="username" autoCapitalize="none"
                  spellCheck={false} placeholder={t('Enter your username')} required disabled={busy} />
              </div>
            </div>
            <div>
              <label htmlFor="password">{t('Password')}</label>
              <div className="login-input">
                <LockKeyhole size={19} />
                <input id="password" name="password" type={visible ? 'text' : 'password'}
                  autoComplete="current-password" placeholder={t('Enter your password')} required disabled={busy} />
                <button type="button" className="round" disabled={busy} onClick={() => setVisible(!visible)}
                  aria-label={t(visible ? 'Hide password' : 'Show password')}>
                  {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </div>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? <LoaderCircle className="rotating" size={20} /> : <LogIn size={20} />}
              {t(auth.state === 'leaving' ? 'Signing out…' : busy ? 'Signing in…' : 'Sign In')}
            </button>
          </>}
      </form>
    </section>
  </main>
}
