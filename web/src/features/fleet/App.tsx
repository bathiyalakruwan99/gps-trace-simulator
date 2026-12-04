import { useState } from 'react'
import EndpointPanel from './components/EndpointPanel'
import ImportPanel from './components/ImportPanel'
import SessionPanel from './components/SessionPanel'
import SimulationControls from './components/SimulationControls'
import GeofencePanel from './components/GeofencePanel'
import DeviceTable from './components/DeviceTable'
import DeviceDetailDrawer from './components/DeviceDetailDrawer'
import ManualControlPanel from './components/ManualControlPanel'
import ScrubberPanel from './components/ScrubberPanel'
import DiffPanel from './components/DiffPanel'
import ExportPanel from './components/ExportPanel'
import MapCanvas from './components/MapCanvas'
import { useSimulationStore } from './store/useSimulationStore'

function DebugLog() {
  const logs = useSimulationStore((s) => s.logs)
  const clearLogs = useSimulationStore((s) => s.clearLogs)
  return (
    <section className="card">
      <div className="inline-actions">
        <h3>Debug Log</h3>
        <button type="button" className="btn btn-small" onClick={clearLogs}>
          Clear
        </button>
      </div>
      <div className="debug-log">
        {logs.length === 0 ? <div className="log-entry-empty">No activity yet.</div> : logs.map((line, i) => <div key={i}>{line}</div>)}
      </div>
    </section>
  )
}

function App() {
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null)

  return (
    <div className="app-shell">
      <header className="top-header">
        <h1>Fleet Simulator</h1>
        <p>Load device traces to replay movement and track geofence events.</p>
      </header>
      <div className="workspace">
        <aside className="left-panel">
          <EndpointPanel />
          <ImportPanel />
          <SessionPanel />
          <SimulationControls />
          <GeofencePanel />
          <DeviceTable selectedDeviceId={selectedDeviceId} onSelect={setSelectedDeviceId} />
          <DeviceDetailDrawer deviceId={selectedDeviceId} />
          <ManualControlPanel />
          <ScrubberPanel />
          <DiffPanel />
          <ExportPanel />
          <DebugLog />
        </aside>
        <section className="map-area">
          <MapCanvas />
        </section>
      </div>
    </div>
  )
}

export default App
