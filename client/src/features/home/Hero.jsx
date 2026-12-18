import { useLanguage } from '../../i18n/LanguageContext.jsx'
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Mic } from 'lucide-react'

export const slides = [
  { id: 'weather', label: 'Weather Alerts', badge: 'Smart Farming · Pakistan',
    title: 'Smarter Farming, Simple Advice.', action: 'Check Weather',
    subtitle: 'Check field weather and Gemini AI alerts before you spray or irrigate.' },
  { id: 'rates', label: 'Mandi Rates', badge: 'Punjab Mandi · 40 kg',
    title: 'Daily Punjab Mandi Rates.', action: 'View Crop Rates',
    subtitle: 'Compare wheat, basmati rice and cotton prices before you sell.' },
  { id: 'chat', label: 'Voice Crop Doctor', badge: 'AgriSol AI · Crop Care',
    title: 'Ask by Voice or Leaf Photo.', action: 'Open AgriSol Chat',
    subtitle: 'Record a 15-second voice note or share a leaf photo for crop advice.' },
]
const interval = 6000
export const slideIndex = index => (index + slides.length) % slides.length

export default function Hero({ onSelect, initialSlide = 0 }) {
  const { t } = useLanguage()
  const [index, setIndex] = useState(initialSlide)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [reduced, setReduced] = useState(false)
  const paused = hover || focus || reduced
  const slide = slides[index]
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(preference.matches)
    update()
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (paused) return
    const timer = setTimeout(() => setIndex(slideIndex(index + 1)), interval)
    return () => clearTimeout(timer)
  }, [index, paused])
  return (
    <section className="hero" aria-label={t("Farm highlights")} aria-roledescription={t("carousel")}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false) }}>
      {slides.map(({ id }, i) => <img key={id} className={'landscape ' + (i === index ? 'current' : '')}
        src={'/images/hero-' + (i + 1) + '.jpg'} alt="" fetchPriority={i === 0 ? 'high' : 'low'}
        onError={e => { e.currentTarget.hidden = true }} />)}
      <div className="arrows">
        <button className="round glass" aria-label={t("Previous slide")} onClick={() => setIndex(slideIndex(index - 1))}><ChevronLeft size={20} /></button>
        <button className="round glass" aria-label={t("Next slide")} onClick={() => setIndex(slideIndex(index + 1))}><ChevronRight size={20} /></button>
      </div>
      <div className="hero-story" aria-live={paused ? 'polite' : 'off'}>
        <div key={slide.id} className="story-text">
          <span className="hero-badge">{t(slide.badge)}</span>
          <h2>{t(slide.title)}</h2>
          <p>{t(slide.subtitle)}</p>
        </div>
        <div className="hero-actions">
          <button className="btn hero-primary" onClick={() => onSelect(slide.id)}>{t(slide.action)}</button>
          {index !== 2 && <button className="btn glass" onClick={() => onSelect('chat')}><Mic size={19} />{t("Talk to AgriSol")}</button>}
        </div>
      </div>
      <div className="picker" role="group" aria-label={t("Choose highlight")}>
        {slides.map(({ label, id }, i) =>
          <button key={id} className="glass" aria-pressed={index === i} aria-label={t(label)} onClick={() => setIndex(i)}>
            <span aria-hidden="true">0{i + 1}</span><span>{t(label)}</span>
          </button>)}
      </div>
    </section>
  )
}
