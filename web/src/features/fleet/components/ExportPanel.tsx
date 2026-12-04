import { useState } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import { buildActualPathExport, downloadJson } from '../modules/import-export/exportActualPath'
import { buildGeofenceCsv, downloadCsv } from '../modules/import-export/geofenceCsv'

function timestampSlug() {
  return new Date().toISOString().slice(0, 19).replace(/:/g, '-')
}

export default function ExportPanel() {
  const engine = useSimulationStore((s) => s.engine)
  const snapshot = useSimulationStore((s) => s.snapshot)
  const addLog = useSimulationStore((s) => s.addLog)
  const [includeGeofences, setIncludeGeofences] = useState(true)

  if (!snapshot || snapshot.totalDevices === 0) return null

  function handleExportActualPath() {
    const payload = buildActualPathExport(engine, { includeGeofences })
    downloadJson(`actual-path-${timestampSlug()}.json`, payload)
    addLog(`Exported actual-path JSON (planned/manual/rejoin modes${includeGeofences ? ', with geofences' : ''})`)
  }

  function handleExportCombinedGeofenceCsv() {
    const events = engine.getCombinedGeofenceEvents()
    if (events.length === 0) {
      addLog('No geofence events to export')
      return
    }
    downloadCsv(`geofence-all-devices-${timestampSlug()}.csv`, buildGeofenceCsv(events))
    addLog('Exported combined geofence CSV')
  }

  return (
    <section className="card">
      <h3>Export</h3>
      <label className="checkbox-line">
        <input type="checkbox" checked={includeGeofences} onChange={(e) => setIncludeGeofences(e.target.checked)} />
        <span>Include geofences in Actual Path JSON</span>
      </label>
      <div className="inline-actions">
        <button type="button" className="btn btn-primary" onClick={handleExportActualPath}>
          Export Actual Path JSON
        </button>
        <button type="button" className="btn btn-secondary" onClick={handleExportCombinedGeofenceCsv}>
          Combined Geofence CSV
        </button>
      </div>
      <p className="field-hint">
        Actual Path JSON tags every point planned/manual/rejoin — the ground truth to diff against whatever your backend reports.
      </p>
    </section>
  )
}
