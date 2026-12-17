import PageHeading from '../../components/PageHeading.jsx'
import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { translatedNotice } from '../../i18n/translations.js'
import { useEffect, useRef, useState } from 'react'
import { CloudSun, Search, LocateFixed, MapPin, LoaderCircle } from 'lucide-react'
import './weather.css'
import { currentPosition, fetchSuggestions, fetchWeather } from './weather.js'

const display = (value, unit) => value == null ? '—' : Number(value.toFixed(1)) + unit

function Environment({ airQuality, pollen }) {
  const { t } = useLanguage()
  const types = Object.entries(pollen ?? {}).filter(([, value]) => value != null)
  const score = airQuality?.aqi
  const level = score == null ? 'unknown' : score >= 60 ? 'good' : score >= 40 ? 'fair' : 'poor'
  return <div className="environment">
    <div className="surface" data-level={level}>
      {score == null ? t('No air quality readings') : <span>{t('Air Quality · Universal AQI')} <bdi dir="ltr">{score}/100</bdi>
        <span className="grade">{t(airQuality.category)}{airQuality.dominantPollutant && ' · ' + airQuality.dominantPollutant.toUpperCase()}</span>
      </span>}
    </div>
    <div className="surface" data-level={types.length ? 'good' : 'unknown'}>
      {types.length ? <span>{t('Pollen')} · {types.map(([name, value], index) =>
        <span key={name}>{index > 0 && ' · '}{t(name)} <bdi dir="ltr">{value}/5</bdi></span>)}</span>
        : t('No current pollen readings')}
    </div>
  </div>
}

export function WeatherResult({ data }) {
  const { t, locale } = useLanguage()
  const { weather, locationName, cached, fetchedAt, alerts, alertSource } = data
  const metrics = [
    ['Feels Like', weather.feelsLike, '°C'],
    ['Humidity', weather.relativeHumidity, '%'],
    ['Wind', weather.windSpeed, ' km/h'],
    ['UV Index', weather.uvIndex, ''],
  ]
  const observed = weather.observedAt || fetchedAt
  const isAI = alertSource === 'gemini'
  return (
    <div className="weather-result" aria-live="polite">
      <article className="conditions">
        <div className="weather-heading">
          <MapPin /><h2>{t(locationName)}</h2>
          <span className="freshness">{t(cached ? 'Cached' : 'Live')}</span>
        </div>
        <div className="weather-main">
          <div className="temperature">
            {weather.iconBaseUri ? <img src={weather.iconBaseUri + '.svg'} width="56" height="56" alt="" referrerPolicy="no-referrer" />
              : <CloudSun size={56} />}
            <strong dir="ltr">{display(weather.temp, '°C')}</strong>
          </div>
          <div>
            <h3>{t(weather.conditionText)}</h3>
            <p>{t('Precipitation')} <bdi dir="ltr">{display(weather.precipitation, '%')}</bdi>
              {' · '}{t('Rain last hour')} <bdi dir="ltr">{display(weather.precipitationMm, ' mm')}</bdi>
              {' · '}{t('Gusts')} <bdi dir="ltr">{display(weather.windGust, ' km/h')}</bdi></p>
          </div>
        </div>
        <dl className="metrics">
          {metrics.map(([label, value, unit]) => (
            <div key={label}><dt>{t(label)}</dt><dd dir="ltr">{display(value, unit)}</dd></div>
          ))}
        </dl>
        <footer>
          <span>Google Maps</span>
          <time dateTime={observed}>{t(weather.observedAt ? 'Observed' : 'Updated')}{' '}
            {new Date(observed).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        </footer>
      </article>
      <Environment airQuality={data.airQuality} pollen={data.pollen} />
      <section className="farm-alerts">
        <h2>{t(isAI ? 'AI Farm Alerts' : 'Farm advisory')}</h2>
        {!alerts.length && <p>{t('No current alerts')}</p>}
        <ul>{alerts.map(({ title, action, severity }, index) =>
          <li className="surface" key={index} data-severity={severity}>
            <h3 dir="auto">{isAI ? title : t(title)}</h3><p dir="auto">{isAI ? action : t(action)}</p>
          </li>)}</ul>
        {isAI && <small>{t("AI guidance based on current conditions. Check official warnings before fieldwork.")}</small>}
      </section>
    </div>
  )
}

function LocationForm({ disabled, onSearch }) {
  const { t, lang } = useLanguage()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(false)
  const [results, setResults] = useState(null)
  const [active, setActive] = useState(-1)
  const form = useRef(null)
  const options = results?.suggestions ?? []
  const open = editing && options.length > 0

  function close() {
    setEditing(false)
    setResults(null)
    setActive(-1)
  }

  useEffect(() => {
    if (!editing) return
    const outside = event => { if (!form.current?.contains(event.target)) close() }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [editing])

  useEffect(() => {
    if (!editing || query.trim().length < 2) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const data = await fetchSuggestions(query.trim(), controller.signal, lang)
        if (!controller.signal.aborted) setResults(data ?? { suggestions: [] })
      } catch {
        if (!controller.signal.aborted) setResults({ suggestions: [] })
      }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, editing, lang])

  function choose(description) {
    close()
    setQuery(t(description))
    onSearch(false, description)
  }

  function navigate(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && editing) {
      event.preventDefault()
      close()
    } else if (open && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      const count = options.length
      const next = event.key === 'ArrowDown' ? (active + 1) % count : active <= 0 ? count - 1 : active - 1
      setActive(next)
      document.getElementById('place-' + next)?.scrollIntoView?.({ block: 'nearest' })
    } else if (open && event.key === 'Enter' && active >= 0) {
      event.preventDefault()
      choose(options[active].description)
    }
  }

  return (
    <form role="search" ref={form} className="location-form surface"
      onSubmit={event => { event.preventDefault(); choose(query.trim()) }}>
      <Search size={20} />
      <input type="search" role="combobox" autoComplete="off" aria-label={t("City or village")}
        aria-autocomplete="list" aria-expanded={open} aria-controls={open ? 'places' : undefined}
        aria-activedescendant={open && active >= 0 ? 'place-' + active : undefined}
        placeholder={t("Search city or village")} value={query} maxLength={120} disabled={disabled}
        onKeyDown={navigate} onBlur={close} onChange={event => {
          setQuery(event.target.value)
          setResults(null)
          setActive(-1)
          setEditing(true)
        }} />
      <button disabled={disabled} type="button" className="btn secondary gps" title={t("Use My Location")}
        aria-label={t("Use My Location")} onClick={async () => {
          close()
          if (await onSearch(true)) setQuery('')
        }}><LocateFixed size={20} />{t("Use My Location")}</button>
      <button className="btn primary" disabled={disabled} type="submit">{t("Search")}</button>
      {editing && query.trim().length >= 2 && !open && <div className="location-options surface" role="status">
        <small>{t(results ? 'No suggestions. Search by name.' : 'Looking for places…')}</small>
      </div>}
      {open && <div className="location-options surface">
        <ul role="listbox" id="places" aria-label={t("Suggested locations")}>
          {options.map(({ placeId, description }, index) =>
            <li key={placeId || description} role="option" aria-selected={active === index} id={'place-' + index}
              onMouseDown={event => event.preventDefault()} onClick={() => choose(description)}>
              <MapPin size={17} />{t(description)}
            </li>)}
        </ul>
        {results.source === 'google' && <small>Google Maps</small>}
      </div>}
    </form>
  )
}

export default function WeatherPanel({ onWeather, active = true }) {
  const { t, lang } = useLanguage()
  const [location, setLocation] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const lastLookup = useRef(null)

  useEffect(() => {
    if (!active || !location) return
    const previous = lastLookup.current
    if (previous?.location === location && previous.lang === lang) {
      setProgress('')
      return
    }
    const controller = new AbortController()
    const params = previous?.location === location && previous.point ? previous.point : location
    setProgress('Checking weather and farm alerts…')
    setError('')
    fetchWeather({ ...params, lang }, controller.signal).then(data => {
      if (controller.signal.aborted) return
      const point = data.lat != null && data.lng != null ? { lat: data.lat, lng: data.lng } : null
      lastLookup.current = { location, point, lang }
      setResult({ data, lang })
      onWeather?.(data)
    }).catch(err => {
      if (!controller.signal.aborted) setError(err)
    }).finally(() => {
      if (!controller.signal.aborted) setProgress('')
    })
    return () => controller.abort()
  }, [location, lang, active, onWeather])

  async function search(gps, query) {
    if (progress) return
    setError('')
    if (!gps && query.trim().length < 2) {
      setError(new Error('Enter at least two characters to search.'))
      return
    }
    try {
      if (gps) setProgress('Finding your location…')
      setLocation(gps ? await currentPosition() : { q: query.trim() })
      return true
    } catch (err) {
      setProgress('')
      setError(err)
    }
  }

  return (
    <div className="weather-panel">
      {active && <PageHeading page="weather" />}
      <LocationForm disabled={!!progress} onSearch={search} />
      {error && <p className="weather-error" role="alert">
        {translatedNotice(t, error.description || error.message, 'Weather is unavailable.')}
        {error.retrySeconds > 0 && ' ' + t('Retry in {seconds} seconds.', { seconds: error.retrySeconds })}
      </p>}
      {progress ? <div className="empty surface" role="status"><LoaderCircle className="rotating" />{t(progress)}</div>
        : result?.lang === lang ? <WeatherResult data={result.data} />
        : <div className="empty weather-start">
          <CloudSun size={68} />
          <h2>{t("Check your local weather")}</h2>
          <p>{t("Search for a city or village to see current conditions and farm alerts.")}</p>
        </div>}
    </div>
  )
}
