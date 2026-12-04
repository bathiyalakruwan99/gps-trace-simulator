import { useState } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import type { ManualPolicy } from '../types'

export default function ManualControlPanel() {
  const snapshot = useSimulationStore((s) => s.snapshot)
  const manualControlActive = useSimulationStore((s) => s.manualControlActive)
  const manualSelectedIds = useSimulationStore((s) => s.manualSelectedIds)
  const manualPolicy = useSimulationStore((s) => s.manualPolicy)
  const setManualPolicy = useSimulationStore((s) => s.setManualPolicy)
  const startManualControl = useSimulationStore((s) => s.startManualControl)
  const continueManualControl = useSimulationStore((s) => s.continueManualControl)
  const cancelManualControl = useSimulationStore((s) => s.cancelManualControl)

  const [checked, setChecked] = useState<Set<string>>(new Set())

  if (!snapshot || snapshot.totalDevices === 0 || !snapshot.running) return null

  const eligible = snapshot.devices.filter((d) => ['active', 'paused'].includes(d.status))

  function toggle(deviceId: string) {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(deviceId)) next.delete(deviceId)
      else next.add(deviceId)
      return next
    })
  }

  return (
    <section className="card">
      <h3>Manual Control</h3>
      {!manualControlActive ? (
        <>
          <p className="field-hint">Select devices to pause and drag on the map — the rest keep running.</p>
          <div className="manual-checklist">
            {eligible.map((device) => (
              <label key={device.deviceId} className="manual-check-item">
                <input type="checkbox" checked={checked.has(device.deviceId)} onChange={() => toggle(device.deviceId)} />
                <span>{device.deviceId}</span>
              </label>
            ))}
          </div>
          <label>
            Off-route continue policy
            <select value={manualPolicy} onChange={(e) => setManualPolicy(e.target.value as ManualPolicy)}>
              <option value="on-route">On-route (nearest planned point, forward)</option>
              <option value="rejoin">Rejoin (undo excursion, return to drag start)</option>
              <option value="nearest-geofence">Nearest geofence</option>
            </select>
          </label>
          <button
            type="button"
            className="btn btn-warning"
            disabled={checked.size === 0}
            onClick={() => {
              startManualControl([...checked])
              setChecked(new Set())
            }}
          >
            Take Manual Control
          </button>
        </>
      ) : (
        <>
          <p className="field-hint">
            Controlling: {manualSelectedIds.join(', ')}. Drag their markers on the map, then Continue to rejoin the planned route.
          </p>
          <div className="inline-actions">
            <button type="button" className="btn btn-success" onClick={() => void continueManualControl()}>
              Continue
            </button>
            <button type="button" className="btn btn-secondary" onClick={cancelManualControl}>
              Cancel
            </button>
          </div>
        </>
      )}
    </section>
  )
}
