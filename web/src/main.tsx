import { StrictMode, Suspense, lazy, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import './toolkit.css'
import './features/fleet/index.css'
import './features/builder/index.css'
import { useMapServices } from './mapServices'

const Fleet = lazy(() => import('./features/fleet/App'))
const Builder = lazy(() => import('./features/builder/App'))
const tools = [
  { title: 'Fleet Simulator', href: '#fleet', description: 'Play device traces, steer vehicles, and compare geofence events. Send points to a receiver as they play.' },
  { title: 'Scenario Builder', href: '#builder', description: 'Draw routes, place geofences, and generate device traces from scenario presets.' },
  { title: 'Path Visualizer', href: '/tools/path-visualizer/index.html', description: 'Inspect recorded GPS paths on a map.' },
  { title: 'Live Manual Simulator', href: '/tools/live-manual-simulator/index.html', description: 'Guide a simulated device along a path by hand.' },
  { title: 'Path Maker', href: '/tools/path-maker/index.html', description: 'Plot waypoints to create a GPS path.' },
]

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

function App() {
  const page = useSyncExternalStore(subscribe, () => location.hash.slice(1) || 'home')
  const online = useMapServices((s) => s.online)
  return <>
    <header className="toolkit-nav">
      <a className="toolkit-brand" href="#home"><span aria-hidden="true">⌖</span> GPS QA Toolkit</a>
      <nav aria-label="Main navigation">
        {['Home', 'Fleet Simulator', 'Scenario Builder'].map((label, index) => {
          const key = ['home', 'fleet', 'builder'][index]
          return <a key={key} href={'#' + key} aria-current={page === key ? 'page' : undefined}>{label}</a>
        })}
      </nav>
      <label className="map-switch"><input type="checkbox" checked={online}
        onChange={(e) => useMapServices.setState({ online: e.target.checked })} /> Online maps</label>
    </header>
    <main className={page === 'fleet' ? 'fleet-page' : page === 'builder' ? 'builder-page' : 'home-page'}>
      <Suspense fallback={<p role="status">Loading tool…</p>}>
        {page === 'fleet' ? <Fleet /> : page === 'builder' ? <Builder /> : <>
          <h1>GPS QA Toolkit</h1>
          <p className="intro">Build a scenario, simulate a fleet, or inspect a recorded path.</p>
          <div className="tool-grid">{tools.map((tool) => <a key={tool.href} href={tool.href} className="tool-card">
            <h2>{tool.title}</h2><p>{tool.description}</p><span aria-hidden="true">↗</span>
          </a>)}</div>
        </>}
      </Suspense>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
