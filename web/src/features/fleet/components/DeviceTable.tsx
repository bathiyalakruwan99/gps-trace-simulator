import { useMemo, useState } from 'react'
import { useSimulationStore } from '../store/useSimulationStore'
import type { DeviceSnapshot } from '../types'
import { colorForIndex } from '../../../utils/color'

function statusClass(status: DeviceSnapshot['status']) {
  if (status === 'completed') return 'is-completed'
  if (status === 'active') return 'is-active'
  if (status === 'paused') return 'is-paused'
  if (status === 'manual') return 'is-manual'
  return 'is-stopped'
}

interface DeviceTableProps {
  selectedDeviceId: string | null
  onSelect: (deviceId: string) => void
}

export default function DeviceTable({ selectedDeviceId, onSelect }: DeviceTableProps) {
  const snapshot = useSimulationStore((s) => s.snapshot)
  const visualizedDeviceIds = useSimulationStore((s) => s.visualizedDeviceIds)
  const toggleVisualized = useSimulationStore((s) => s.toggleVisualized)
  const pauseDevice = useSimulationStore((s) => s.pauseDevice)
  const resumeDevice = useSimulationStore((s) => s.resumeDevice)
  const stopDevice = useSimulationStore((s) => s.stopDevice)
  const setDeviceSpeedMultiplier = useSimulationStore((s) => s.setDeviceSpeedMultiplier)
  const holdAll = useSimulationStore((s) => s.holdAll)
  const resumeAllHeld = useSimulationStore((s) => s.resumeAllHeld)
  const stopAllExcept = useSimulationStore((s) => s.stopAllExcept)

  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'id' | 'status' | 'percent'>('id')

  const devices = snapshot?.devices ?? []

  const colorMap = useMemo(() => {
    const map = new Map<string, string>()
    devices.forEach((d, i) => map.set(d.deviceId, colorForIndex(i)))
    return map
  }, [devices])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    const base = query ? devices.filter((d) => d.deviceId.toLowerCase().includes(query)) : devices
    const sorted = [...base]
    if (sortBy === 'id') sorted.sort((a, b) => a.deviceId.localeCompare(b.deviceId))
    if (sortBy === 'status') sorted.sort((a, b) => a.status.localeCompare(b.status))
    if (sortBy === 'percent') sorted.sort((a, b) => b.percent - a.percent)
    return sorted
  }, [devices, search, sortBy])

  if (devices.length === 0) return null

  return (
    <section className="card">
      <h3>Fleet ({devices.length})</h3>
      <div className="grid-2">
        <input placeholder="Search devices..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
          <option value="id">Sort: ID</option>
          <option value="status">Sort: Status</option>
          <option value="percent">Sort: Progress</option>
        </select>
      </div>
      <div className="inline-actions">
        <button type="button" className="btn btn-small" onClick={holdAll}>
          Hold All
        </button>
        <button type="button" className="btn btn-small btn-success" onClick={resumeAllHeld}>
          Resume All
        </button>
        <button
          type="button"
          className="btn btn-small btn-danger"
          onClick={() => stopAllExcept(selectedDeviceId ? [selectedDeviceId] : [])}
        >
          Stop All {selectedDeviceId ? 'Except Selected' : ''}
        </button>
      </div>
      <div className="device-table-list">
        {filtered.map((device) => {
          const isSelected = device.deviceId === selectedDeviceId
          const isVisualized = visualizedDeviceIds.has(device.deviceId)
          return (
            <div
              key={device.deviceId}
              className={`device-table-row ${isSelected ? 'is-selected' : ''}`}
              onClick={() => onSelect(device.deviceId)}
            >
              <button
                type="button"
                className={`visualize-toggle ${isVisualized ? 'is-on' : ''}`}
                title={isVisualized ? 'Remove from map' : 'Show on map'}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleVisualized(device.deviceId)
                }}
              >
                👁
              </button>
              <span className="device-color-dot" style={{ backgroundColor: colorMap.get(device.deviceId) }} />
              <span className="device-table-id">{device.deviceId}</span>
              <span className="device-status-badge">{device.status}</span>
              <div className="device-table-bar-track">
                <div className={`device-progress-fill ${statusClass(device.status)}`} style={{ width: `${Math.min(100, device.percent)}%` }} />
              </div>
              <span className="device-table-percent">{device.percent.toFixed(0)}%</span>
              <input
                type="number"
                className="device-speed-input"
                title="Speed multiplier (on top of global Playback Speed)"
                min={0.1}
                step={0.1}
                defaultValue={device.speedMultiplier}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDeviceSpeedMultiplier(device.deviceId, Number(e.target.value))}
              />
              <div className="device-table-quick-actions" onClick={(e) => e.stopPropagation()}>
                {device.status === 'active' && (
                  <>
                    <button type="button" className="btn-icon" title="Hold" onClick={() => pauseDevice(device.deviceId)}>
                      ⏸️
                    </button>
                    <button type="button" className="btn-icon" title="Stop" onClick={() => stopDevice(device.deviceId)}>
                      ⏹️
                    </button>
                  </>
                )}
                {device.status === 'paused' && (
                  <>
                    <button type="button" className="btn-icon" title="Resume" onClick={() => resumeDevice(device.deviceId)}>
                      ▶️
                    </button>
                    <button type="button" className="btn-icon" title="Stop" onClick={() => stopDevice(device.deviceId)}>
                      ⏹️
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
