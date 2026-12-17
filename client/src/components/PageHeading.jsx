import { useLanguage } from '../i18n/LanguageContext.jsx'

const pages = {
  home: ['Dashboard Overview', 'Your live weather, mandi rates, AI help, and schemes at a glance.'],
  weather: ['Weather & AI Alerts', 'Live local conditions and spray/irrigation advisories.'],
  rates: ['Punjab Mandi Rates', 'Daily crop, pulse, and spice market prices (40 KG).'],
  chat: ['KisanBot Assistant', 'Ask by text, 15s voice note, or crop leaf photo.'],
  schemes: ['Punjab Farmer Schemes', 'Simple guide to active subsidies and farmer support.'],
}

export default function PageHeading({ page, children }) {
  const { t } = useLanguage()
  const [title, description] = pages[page]
  return <header className="page-heading">
    <div><h1>{t(title)}</h1><p>{t(description)}</p></div>
    {children}
  </header>
}
