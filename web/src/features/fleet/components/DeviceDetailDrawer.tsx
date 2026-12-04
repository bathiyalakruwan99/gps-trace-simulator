import { useState } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import type { DeviceSnapshot } from '../types'

function GeofenceChips({ device }: { device: DeviceSnapshot }) {
  const engine = useSimulationStore((s) => s.engine)
  const radii = engine.geofenceRadiiMeters
  if (radii.length === 0) return null
  return (
    <div className="device-geofence">
      {radii.map((radius) => {
        const entry = device.geofence[radius] ?? { insideCount: 0, entries: 0, exits: 0, activeGeofences: [] }
        const active = entry.activeGeofences[0]
        return (
          <span key={radius} className={`geofence-chip ${active ? 'is-active' : ''}`}>
            {active ? `${radius}m ${active.name}` : `${radius}m in-transit`} • e:{entry.entries} x:{entry.exits}
          </span>
        )
      })}
      {device.nextGeofence && (
        <span className="geofence-chip is-next" title="Nearest geofence not yet entered">
          ➡ Next: {device.nextGeofence.name} (~{device.nextGeofence.distanceMeters}m)
        </span>
      )}
    </div>
  )
}

function DeviceControls({ device }: { device: DeviceSnapshot }) {
  const pauseDevice = useSimulationStore((s) => s.pauseDevice)
  const resumeDevice = useSimulationStore((s) => s.resumeDevice)
  const stopDevice = useSimulationStore((s) => s.stopDevice)

  if (device.status === 'active') {
    return (
      <div className="device-controls">
        <button type="button" className="btn btn-small" onClick={() => pauseDevice(device.deviceId)}>
          ⏸️ Hold
        </button>
        <button type="button" className="btn btn-small btn-danger" onClick={() => stopDevice(device.deviceId)}>
          ⏹️ Stop
        </button>
      </div>
    )
  }
  if (device.status === 'paused') {
    return (
      <div className="device-controls">
        <button type="button" className="btn btn-small btn-success" onClick={() => resumeDevice(device.deviceId)}>
          ▶️ Resume
        </button>
        <button type="button" className="btn btn-small btn-danger" onClick={() => stopDevice(device.deviceId)}>
          ⏹️ Stop
        </button>
      </div>
    )
  }
  return null
}

function CrossingLog({ deviceId }: { deviceId: string }) {
  const [open, setOpen] = useState(false)
  const engine = useSimulationStore((s) => s.engine)
  useSimulationStore((s) => s.snapshot)
  const events = engine.getGeofenceEventsForDevice(deviceId)

  return (
    <details className="device-log-toggle" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>🕒 Crossing Log ({events.length})</summary>
      <div className="device-log-list">
        {events.length === 0 && <div className="log-entry log-entry-empty">No crossings yet.</div>}
        {events
          .slice()
          .reverse()
          .map((event, index) => (
            <div className="log-entry" key={`${event.geofenceId}-${event.timestamp}-${index}`}>
              {event.eventType === 'entry' ? '🟢' : '🔴'} <strong>{event.geofenceName}</strong> ({event.radiusMeters}m){' '}
              {event.eventType} @ {new Date(event.timestamp).toLocaleTimeString()}
              {event.eventType === 'exit' ? ` · dwell ${Math.round(event.dwellMs / 1000)}s` : ''}
            </div>
          ))}
      </div>
    </details>
  )
}

export default function DeviceDetailDrawer({ deviceId }: { deviceId: string | null }) {
  const snapshot = useSimulationStore((s) => s.snapshot)
  const device = snapshot?.devices.find((d) => d.deviceId === deviceId) ?? null

  return (
    <section className="card">
      <h3>Device Detail</h3>
      {!device ? (
        <p className="field-hint">Select a device from the Fleet table to see its position, next geofence, and crossing log.</p>
      ) : (
        <div className="device-progress-card">
          <div className="device-progress-header">
            <span>{device.deviceId}</span>
            <span className="device-status-badge">{device.status}</span>
            <span>{device.percent.toFixed(1)}%</span>
          </div>
          <div className="device-position-line">
            📍 Point {Math.min(device.currentIndex + 1, device.plannedCount)}/{device.plannedCount}
            {device.currentPointName ? ` — ${device.currentPointName}` : ''}
          </div>
          <GeofenceChips device={device} />
          <DeviceControls device={device} />
          <CrossingLog deviceId={device.deviceId} />
        </div>
      )}
    </section>
  )
}
