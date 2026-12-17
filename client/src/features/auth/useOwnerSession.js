import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { apiFetch, watchSession } from '../../lib/farmApi.js'

const logoutKey = 'agrisol.logoutPending'
const networkError = 'Could not verify your session. Check your connection and try again.'

function clearWorkspace() {
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const storage = window[name]
      for (const key of Object.keys(storage)) {
        if (/^agrisol[._]/.test(key) && !['agrisol_lang', 'agrisol_theme', logoutKey].includes(key)) {
          storage.removeItem(key)
        }
      }
    } catch { /* Storage may be disabled. */ }
  }
  window.history.replaceState(null, '', '/')
}

async function verified() {
  const response = await apiFetch('/auth/me')
  if (response.status === 401) return false
  if (!response.ok || (await response.json()).authenticated !== true) throw new Error()
  return true
}

export function useOwnerSession() {
  const [state, setState] = useState('checking')
  const [error, setError] = useState('')
  // Only the newest session check can unlock a freshly mounted workspace.
  const generation = useRef(0)

  const lock = useCallback((message = '') => {
    generation.current++
    clearWorkspace()
    setError(message)
    setState('guest')
  }, [])

  const signOut = useCallback(async () => {
    lock()
    const id = generation.current
    setState('leaving')
    // Also lock other tabs, and retry on reload if logout failed offline.
    try { localStorage.setItem(logoutKey, '1') } catch {}
    try {
      const res = await apiFetch('/auth/logout', { method: 'POST', keepalive: true })
      if (!res.ok && res.status !== 401) throw new Error()
      try { localStorage.removeItem(logoutKey) } catch {}
      if (generation.current === id) setState('guest')
    } catch {
      if (generation.current === id) {
        setError('Sign out was not confirmed. Reconnect and retry before leaving this device.')
        setState('retry')
      }
    }
  }, [lock])

  useEffect(() => {
    async function check() {
      const id = ++generation.current
      try { if (localStorage.getItem(logoutKey)) return signOut() } catch {}
      try {
        const active = await verified()
        if (id === generation.current) active ? setState('active') : lock()
      } catch {
        if (id === generation.current) lock(networkError)
      }
    }
    function hide(event) {
      // Do not put the private DOM into the browser's back/forward cache.
      if (!event.persisted) return
      generation.current++
      flushSync(() => setState('checking'))
    }
    function show(event) { if (event.persisted) check() }
    function storage(event) { if (event.key === logoutKey && event.newValue) lock() }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    window.addEventListener('storage', storage)
    check()
    return () => {
      generation.current++
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      window.removeEventListener('storage', storage)
    }
  }, [lock, signOut])

  useLayoutEffect(() => {
    if (state === 'active') return watchSession(() => lock('Session expired. Please sign in again.'))
  }, [state, lock])

  async function signIn(username, password) {
    const id = ++generation.current
    setState('entering')
    setError('')
    let message = networkError
    try {
      const response = await apiFetch('/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      if (response.status === 401) message = 'Invalid username or password.'
      else if (response.status === 429) message = 'Too many attempts. Please wait 15 minutes and try again.'
      else if (response.ok && await verified()) {
        if (id === generation.current) setState('active')
        return
      }
    } catch { /* Use the localized connection error. */ }
    if (id === generation.current) lock(message)
  }

  return { state, error, signIn, signOut }
}
