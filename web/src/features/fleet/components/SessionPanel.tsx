import { useRef } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import { buildSessionExport, parseSessionImport } from '../modules/import-export/session'
import { downloadJson } from '../modules/import-export/exportActualPath'

export default function SessionPanel() {
  const snapshot = useSimulationStore((s) => s.snapshot)
  const engine = useSimulationStore((s) => s.engine)
  const apiClient = useSimulationStore((s) => s.apiClient)
  const localOnly = useSimulationStore((s) => s.localOnly)
  const maxConcurrent = useSimulationStore((s) => s.maxConcurrent)
  const startStaggerMs = useSimulationStore((s) => s.startStaggerMs)
  const loadData = useSimulationStore((s) => s.loadData)
  const setPlaybackSpeed = useSimulationStore((s) => s.setPlaybackSpeed)
  const setLocalOnly = useSimulationStore((s) => s.setLocalOnly)
  const setMaxConcurrent = useSimulationStore((s) => s.setMaxConcurrent)
  const setStartStagger = useSimulationStore((s) => s.setStartStagger)
  const setCustomUrl = useSimulationStore((s) => s.setCustomUrl)
  const addLog = useSimulationStore((s) => s.addLog)

  const fileInputRef = useRef<HTMLInputElement>(null)

  if (!snapshot) return null

  function handleSave() {
    const session = buildSessionExport({
      devices: engine.devices.map((d) => ({ deviceId: d.deviceId, coordinates: d.coordinates })),
      geofenceConfig: { geofences: engine.geofences, geofenceRadiiMeters: engine.geofenceRadiiMeters },
      playbackSpeed: engine.playbackSpeed,
      localOnly,
      maxConcurrent,
      startStaggerMs,
      apiCustomUrl: apiClient.config.customUrl,
    })
    downloadJson(`fleet-session-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, session)
    addLog(`Saved session: ${session.devices.length} device(s), ${session.geofenceConfig.geofences.length} geofence(s)`)
  }

  function handleLoad(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    file
      .text()
      .then((text) => {
        const session = parseSessionImport(JSON.parse(text))
        loadData(session.devices, session.geofenceConfig)
        setPlaybackSpeed(session.playbackSpeed)
        setLocalOnly(session.localOnly)
        setMaxConcurrent(session.maxConcurrent)
        setStartStagger(session.startStaggerMs)
        useSimulationStore.getState().setToken('')
        setCustomUrl(session.apiCustomUrl)
        addLog(`Loaded session saved at ${session.savedAt}: ${session.devices.length} device(s)`)
      })
      .catch((error) => addLog(`Session load failed: ${(error as Error).message}`))
      .finally(() => {
        event.target.value = ''
      })
  }

  return (
    <section className="card">
      <h3>Session</h3>
      <div className="inline-actions">
        <button type="button" className="btn btn-secondary" onClick={handleSave}>
          Save Session
        </button>
        <input ref={fileInputRef} type="file" accept=".json" hidden onChange={handleLoad} />
        <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
          Load Session
        </button>
      </div>
      <p className="field-hint">
        Saves devices, geofences, playback speed, and dispatch settings as one reusable file — re-run the same test setup
        without re-pasting JSON each time. The bearer token is never included; re-enter it after loading.
      </p>
    </section>
  )
}
