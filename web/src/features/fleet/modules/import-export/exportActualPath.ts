import type { SimulationEngine } from '../simulation/engine'

export function buildActualPathExport(engine: SimulationEngine, options: { includeGeofences?: boolean } = {}) {
  const includeGeofences = options.includeGeofences ?? true
  return {
    generatedAt: new Date().toISOString(),
    playbackSpeed: engine.playbackSpeed,
    ...(includeGeofences ? { geofences: engine.geofences, geofenceRadiiMeters: engine.geofenceRadiiMeters } : {}),
    devices: engine.devices.map((device) => ({
      deviceId: device.deviceId,
      status: device.status,
      plannedPointCount: device.coordinates.length,
      currentIndex: device.currentIndex,
      startedAt: device.startedAt,
      lastUpdate: device.lastUpdate,
      rejoinSegments: device.rejoinSegments,
      actualPath: device.actualPath.map((point, index) => ({
        sequence: index + 1,
        lat: point.lat,
        lng: point.lng,
        timestamp: point.timestamp,
        mode: point.mode,
        plannedIndex: point.plannedIndex,
        speed: point.speed,
        name: point.name,
      })),
    })),
  }
}

export function downloadJson(fileName: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
