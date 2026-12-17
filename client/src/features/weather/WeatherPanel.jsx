import { useEffect, useRef, useState } from 'react'
import { CloudSun, Search, LocateFixed, MapPin, LoaderCircle } from 'lucide-react'
import './weather.css'
import { currentPosition, fetchWeather } from './weather.js'

const display = (value, unit) => value == null ? '—' : Number(value.toFixed(1)) + unit

function Environment({ airQuality, pollen }) {
  const types = Object.entries(pollen ?? {}).filter(([, value]) => value != null)
  const score = airQuality?.aqi
  const level = score == null ? 'unknown' : score >= 60 ? 'good' : score >= 40 ? 'fair' : 'poor'
  return <div className="environment">
    <div className="surface" data-level={level}>
      {score == null ? 'No air quality readings' : <span>Air Quality · Universal AQI {score}/100
        <span className="grade">{airQuality.category}{airQuality.dominantPollutant && ' · ' + airQuality.dominantPollutant.toUpperCase()}</span>
      </span>}
    </div>
    <div className="surface" data-level={types.length ? 'good' : 'unknown'}>
      {types.length ? <span>Pollen · {types.map(([name, value]) => name + ' ' + value + '/5').join(' · ')}</span>
        : 'No current pollen readings'}
    </div>
  </div>
}

export function WeatherResult({ data }) {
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
          <MapPin /><h2>{locationName}</h2>
          <span className="freshness">{cached ? 'Cached' : 'Live'}</span>
        </div>
        <div className="weather-main">
          <div className="temperature">
            {weather.iconBaseUri ? <img src={weather.iconBaseUri + '.svg'} width="56" height="56" alt="" referrerPolicy="no-referrer" />
              : <CloudSun size={56} />}
            <strong>{display(weather.temp, '°C')}</strong>
          </div>
          <div>
            <h3>{weather.conditionText}</h3>
            <p>Precipitation {display(weather.precipitation, '%')} · Rain last hour {display(weather.precipitationMm, ' mm')} · Gusts {display(weather.windGust, ' km/h')}</p>
          </div>
        </div>
        <dl className="metrics">
          {metrics.map(([label, value, unit]) => (
            <div key={label}><dt>{label}</dt><dd>{display(value, unit)}</dd></div>
          ))}
        </dl>
        <footer>
          <span>Google Maps</span>
          <time dateTime={observed}>{weather.observedAt ? 'Observed ' : 'Updated '}
            {new Date(observed).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        </footer>
      </article>
      <Environment airQuality={data.airQuality} pollen={data.pollen} />
      <section className="farm-alerts">
        <h2>{isAI ? 'AI Farm Alerts' : 'Farm advisory'}</h2>
        <ul>{alerts.map(({ title, action, severity }, index) =>
          <li className="surface" key={index} data-severity={severity}>
            <h3>{title}</h3><p>{action}</p>
          </li>)}</ul>
        {isAI && <small>AI guidance based on current conditions. Check official warnings before fieldwork.</small>}
      </section>
    </div>
  )
}

export default function WeatherPanel({ onWeather }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])

  async function search(gps) {
    if (progress) return
    setError('')
    if (!gps && query.trim().length < 2) {
      setError('Enter at least two characters to search.')
      return
    }
    const controller = new AbortController()
    request.current = controller
    try {
      if (gps) setProgress('Finding your location…')
      const params = gps ? await currentPosition() : { q: query.trim() }
      if (controller.signal.aborted) return
      setProgress('Checking weather and farm alerts…')
      const data = await fetchWeather(params, controller.signal)
      setResult(data)
      onWeather?.(data)
      if (gps) setQuery('')
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message)
    } finally {
      if (!controller.signal.aborted) setProgress('')
    }
  }

  return (
    <div className="weather-panel">
      <h1 className="sr-only">Weather &amp; Alerts</h1>
      <form role="search" className="location-form surface" onSubmit={event => { event.preventDefault(); search(false) }}>
        <Search size={20} />
        <input type="search" aria-label="City or village" placeholder="Search city or village"
          value={query} maxLength={120} disabled={!!progress} onChange={event => setQuery(event.target.value)} />
        <button disabled={!!progress} type="button" className="round" title="Use My Location"
          aria-label="Use My Location" onClick={() => search(true)}><LocateFixed size={20} /></button>
        <button className="btn primary" disabled={!!progress} type="submit">Search</button>
      </form>
      {error && <p className="weather-error" role="alert">{error}</p>}
      {progress ? <div className="empty surface" role="status"><LoaderCircle className="rotating" />{progress}</div>
        : result ? <WeatherResult data={result} />
        : <div className="empty weather-start">
          <CloudSun size={68} />
          <h2>Check your local weather</h2>
          <p>Search for a city or village to see current conditions and farm alerts.</p>
        </div>}
    </div>
  )
}
