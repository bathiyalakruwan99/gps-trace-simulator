import { useState } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import { diffDeviceEvents, parseBackendEvents, type BackendGeofenceEvent, type DeviceDiffResult } from '../modules/diff/geofenceDiff'

export default function DiffPanel() {
  const engine = useSimulationStore((s) => s.engine)
  const snapshot = useSimulationStore((s) => s.snapshot)
  const addLog = useSimulationStore((s) => s.addLog)

  const [jsonText, setJsonText] = useState('')
  const [results, setResults] = useState<DeviceDiffResult[] | null>(null)
  const [expandedDeviceId, setExpandedDeviceId] = useState<string | null>(null)

  if (!snapshot || snapshot.totalDevices === 0) return null

  const hasEvents = engine.getCombinedGeofenceEvents().length > 0
  if (!hasEvents) return null

  function runDiff(events: BackendGeofenceEvent[]) {
    const deviceIds = new Set([...engine.devices.map((d) => d.deviceId), ...events.map((e) => e.deviceId)])
    const diffs: DeviceDiffResult[] = [...deviceIds].map((deviceId) => {
      const ours = engine.getGeofenceEventsForDevice(deviceId)
      const backendForDevice = events.filter((e) => e.deviceId === deviceId)
      return diffDeviceEvents(ours, backendForDevice)
    })
    setResults(diffs)
    const totalMissing = diffs.reduce((sum, d) => sum + d.missingInBackend.length, 0)
    const totalExtra = diffs.reduce((sum, d) => sum + d.extraInBackend.length, 0)
    const totalMatched = diffs.reduce((sum, d) => sum + d.matched.length, 0)
    addLog(`Diff complete: ${totalMatched} matched, ${totalMissing} missing in backend, ${totalExtra} extra in backend`)
  }

  function handleRunDiff() {
    try {
      const events = parseBackendEvents(JSON.parse(jsonText))
      runDiff(events)
    } catch (error) {
      addLog(`Backend diff failed: ${(error as Error).message}`)
    }
  }

  function handleLoadSampleFromOurs() {
    // Build a synthetic "backend log" from our own events, dropping the last event per device
    // to demonstrate what a genuine mismatch looks like in the diff output.
    const sample: BackendGeofenceEvent[] = []
    engine.devices.forEach((device) => {
      const events = engine.getGeofenceEventsForDevice(device.deviceId)
      events.slice(0, Math.max(0, events.length - 1)).forEach((e) => {
        sample.push({
          deviceId: e.deviceId,
          geofenceId: e.geofenceId,
          geofenceName: e.geofenceName,
          eventType: e.eventType,
          timestamp: e.timestamp,
          dwellMs: e.dwellMs,
        })
      })
    })
    const text = JSON.stringify(sample, null, 2)
    setJsonText(text)
    runDiff(sample)
  }

  return (
    <section className="card">
      <h3>Backend Diff</h3>
      <p className="field-hint">
        Paste your backend's geofence event log (array of {'{'}deviceId, geofenceName, eventType, timestamp, dwellMs{'}'}) to
        compare against what this simulator actually computed — the ground truth for what was sent.
      </p>
      <textarea
        rows={4}
        value={jsonText}
        onChange={(e) => setJsonText(e.target.value)}
        placeholder='[{"deviceId":"VAN-1","geofenceName":"Pettah Hub","eventType":"entry","timestamp":"..."}]'
      />
      <div className="inline-actions">
        <button type="button" className="btn btn-primary" onClick={handleRunDiff}>
          Run Diff
        </button>
        <button type="button" className="btn btn-small" onClick={handleLoadSampleFromOurs}>
          Load Sample (from our own events)
        </button>
      </div>

      {results && (
        <div className="diff-results">
          {results.map((result) => {
            const hasMismatch = result.missingInBackend.length > 0 || result.extraInBackend.length > 0
            const isExpanded = expandedDeviceId === result.deviceId
            return (
              <div key={result.deviceId} className={`diff-device-row ${hasMismatch ? 'has-mismatch' : 'is-clean'}`}>
                <button
                  type="button"
                  className="diff-device-header"
                  onClick={() => setExpandedDeviceId(isExpanded ? null : result.deviceId)}
                >
                  <span>{result.deviceId}</span>
                  <span className="diff-summary-chip is-match">✓ {result.matched.length}</span>
                  {result.missingInBackend.length > 0 && (
                    <span className="diff-summary-chip is-missing">− {result.missingInBackend.length} missing</span>
                  )}
                  {result.extraInBackend.length > 0 && (
                    <span className="diff-summary-chip is-extra">+ {result.extraInBackend.length} extra</span>
                  )}
                </button>
                {isExpanded && (
                  <div className="diff-device-details">
                    {result.missingInBackend.map((e, i) => (
                      <div key={`missing-${i}`} className="diff-entry is-missing">
                        Missing in backend: {e.geofenceName} {e.eventType} @ {new Date(e.timestamp).toLocaleTimeString()}
                      </div>
                    ))}
                    {result.extraInBackend.map((e, i) => (
                      <div key={`extra-${i}`} className="diff-entry is-extra">
                        Extra in backend: {e.geofenceName} {e.eventType} @ {new Date(e.timestamp).toLocaleTimeString()}
                      </div>
                    ))}
                    {result.matched.map((m, i) => (
                      <div key={`matched-${i}`} className="diff-entry is-match">
                        {m.ours.geofenceName} {m.ours.eventType} — Δt {Math.round(m.timeDeltaMs / 1000)}s
                        {m.dwellDeltaMs != null ? `, Δdwell ${Math.round(m.dwellDeltaMs / 1000)}s` : ''}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
