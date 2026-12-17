import { useState } from 'react'
import { House, CloudSun, ChartNoAxesCombined, MessagesSquare, Landmark, Leaf } from 'lucide-react'
import SystemStatus from './components/SystemStatus.jsx'
import HomePanel from './features/home/HomePanel.jsx'
import WeatherPanel from './features/weather/WeatherPanel.jsx'
import RatesPanel from './features/rates/RatesPanel.jsx'
import SchemesPanel from './features/schemes/SchemesPanel.jsx'
import ChatPanel from './features/chat/ChatPanel.jsx'

export const sections = [
  { id: 'home', title: 'Home', icon: House },
  { id: 'weather', title: 'Weather', icon: CloudSun },
  { id: 'rates', title: 'Crop Rates', short: 'Rates', icon: ChartNoAxesCombined },
  { id: 'chat', title: 'KisanBot', icon: MessagesSquare },
  { id: 'schemes', title: 'Govt Schemes', short: 'Schemes', icon: Landmark },
]

function Brand({ action }) {
  return <button className="brand" onClick={action} aria-label="AgriSol home">
    <span><Leaf size={20} /></span>AgriSol
  </button>
}

export default function App() {
  const [selected, setSelected] = useState('home')
  const [weather, setWeather] = useState(null)
  const [prefill, setPrefill] = useState(null)
  const [chatOpened, setChatOpened] = useState(false)

  function select(id) {
    if (id === 'chat') setChatOpened(true)
    setSelected(id)
    window.scrollTo(0, 0)
  }
  function ask(text) {
    setPrefill({ text })
    select('chat')
  }
  function navigate(event) {
    const index = sections.findIndex(item => item.id === selected)
    const next = { ArrowRight: (index + 1) % sections.length,
      ArrowLeft: (index + sections.length - 1) % sections.length, Home: 0, End: sections.length - 1 }
    if (!Object.hasOwn(next, event.key)) return
    event.preventDefault()
    select(sections[next[event.key]].id)
    event.currentTarget.children[next[event.key]].focus()
  }

  return <>
    <header className="masthead">
      <div className="wrap bar">
        <Brand action={() => select('home')} />
        <nav className="switcher" role="tablist" aria-label="Farm tools" onKeyDown={navigate}>
          {sections.map(({ id, title, short, icon: Icon }) => (
            <button key={id} role="tab" id={id} aria-controls="content" aria-label={title}
              aria-selected={selected === id} tabIndex={selected === id ? 0 : -1} onClick={() => select(id)}>
              <Icon size={18} /><span className="long">{title}</span><span className="short">{short || title}</span>
            </button>
          ))}
        </nav>
        <button className="btn primary" onClick={() => select('chat')}>Ask KisanBot</button>
      </div>
    </header>
    <main className="wrap">
      <section id="content" role="tabpanel" aria-labelledby={selected} tabIndex={0}>
        {selected === 'home' && <HomePanel onSelect={select} />}
        <div hidden={selected !== 'weather'}><WeatherPanel onWeather={setWeather} /></div>
        {selected === 'rates' && <RatesPanel />}
        {selected === 'schemes' && <SchemesPanel onAsk={ask} />}
        {chatOpened && <div hidden={selected !== 'chat'}>
          <ChatPanel active={selected === 'chat'} prefill={prefill} weather={weather} />
        </div>}
      </section>
    </main>
    <footer className="site-footer">
      <div className="wrap">
        <Brand action={() => select('home')} />
        <nav aria-label="Quick links">{sections.slice(1).map(({ id, title }) =>
          <button key={id} onClick={() => select(id)}>{title}</button>)}</nav>
        <div className="credits"><SystemStatus /><small>© {new Date().getFullYear()} AgriSol · KisanBot</small></div>
      </div>
    </footer>
  </>
}
