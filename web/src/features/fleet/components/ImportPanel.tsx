import { useRef, useState } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import { parseImportedPayload } from '../modules/import-export/parse'
import { SAMPLE_JSON } from '../modules/import-export/sample'

export default function ImportPanel() {
  const loadData = useSimulationStore((s) => s.loadData)
  const addLog = useSimulationStore((s) => s.addLog)
  const snapshot = useSimulationStore((s) => s.snapshot)

  const [jsonText, setJsonText] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  function applyParsedText(text: string, sourceLabel: string) {
    try {
      const raw = JSON.parse(text)
      const parsed = parseImportedPayload(raw)
      loadData(parsed.devices, parsed.geofenceConfig)
      addLog(
        `Loaded ${parsed.devices.length} device(s), ${parsed.geofenceConfig.geofences.length} geofence(s) from ${sourceLabel} (${parsed.sourceFormat})`,
      )
    } catch (error) {
      addLog(`Import failed: ${(error as Error).message}`)
    }
  }

  function handleLoadSample() {
    const text = JSON.stringify(SAMPLE_JSON)
    setJsonText(text)
    applyParsedText(text, 'sample data')
  }

  function handleParse() {
    if (!jsonText.trim()) {
      addLog('Paste or upload JSON first.')
      return
    }
    applyParsedText(jsonText, 'pasted JSON')
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    file
      .text()
      .then((text) => {
        setJsonText(text)
        applyParsedText(text, file.name)
      })
      .catch((error) => addLog(`File read failed: ${(error as Error).message}`))
      .finally(() => {
        event.target.value = ''
      })
  }

  return (
    <section className="card">
      <h3>Device Data</h3>
      <div className="inline-actions">
        <button type="button" className="btn btn-success" onClick={handleLoadSample}>
          Load Sample
        </button>
        <input ref={fileInputRef} type="file" accept=".json" hidden onChange={handleFileChange} />
        <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
          Upload JSON
        </button>
      </div>
      <label>
        Or paste JSON
        <textarea
          rows={4}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          placeholder='{"devices":[...]} or [...]'
        />
      </label>
      <button type="button" className="btn btn-secondary" onClick={handleParse}>
        Parse Data
      </button>
      {snapshot && snapshot.totalDevices > 0 && (
        <p className="field-hint">
          {snapshot.totalDevices} device(s) loaded, {snapshot.totalCoordinates} planned points.
        </p>
      )}
    </section>
  )
}
