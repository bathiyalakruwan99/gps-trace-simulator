import type { CoordinatePoint, DeviceCoordinates, Geofence, GeofenceConfig } from '../../types'

function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  )
}

function parseCoordinatePoint(raw: Record<string, unknown>, index: number): CoordinatePoint | null {
  const lat = Number(raw.lat ?? raw.latitude)
  const lng = Number(raw.lng ?? raw.lon ?? raw.longitude)
  if (!isValidCoordinate(lat, lng)) return null
  return {
    lat,
    lng,
    duration: Number.isFinite(Number(raw.duration)) ? Number(raw.duration) : 1000,
    name: typeof raw.name === 'string' && raw.name.length > 0 ? raw.name : `Point ${index + 1}`,
    speed: Number.isFinite(Number(raw.speed)) ? Number(raw.speed) : 0,
  }
}

function parseDevice(raw: Record<string, unknown>, index: number): DeviceCoordinates | null {
  const deviceId = typeof raw.deviceId === 'string' && raw.deviceId.length > 0 ? raw.deviceId : `device-${index + 1}`
  const rawCoordinates = Array.isArray(raw.coordinates) ? raw.coordinates : []
  const coordinates = rawCoordinates
    .map((c, i) => parseCoordinatePoint(c as Record<string, unknown>, i))
    .filter((c): c is CoordinatePoint => c !== null)
  if (coordinates.length === 0) return null
  return { deviceId, coordinates }
}

function parseGeofenceConfig(raw: Record<string, unknown>): GeofenceConfig {
  const rawGeofences = Array.isArray(raw.geofences) ? raw.geofences : []
  const geofences: Geofence[] = rawGeofences
    .map((g, index): Geofence => {
      const geofence = g as Record<string, unknown>
      return {
        id: typeof geofence.id === 'string' ? geofence.id : `GF-${index + 1}`,
        name: typeof geofence.name === 'string' ? geofence.name : `Geofence ${index + 1}`,
        lat: Number(geofence.lat ?? geofence.latitude),
        lng: Number(geofence.lng ?? geofence.lon ?? geofence.longitude),
      }
    })
    .filter((g) => isValidCoordinate(g.lat, g.lng))

  const rawRadii = Array.isArray(raw.geofenceRadiiMeters) ? raw.geofenceRadiiMeters : []
  const radii = rawRadii.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)

  return {
    geofences,
    geofenceRadiiMeters: radii.length > 0 ? radii : [100, 200],
  }
}

export interface ParsedPayload {
  devices: DeviceCoordinates[]
  geofenceConfig: GeofenceConfig
  sourceFormat: 'combined' | 'legacy-array'
}

export function parseImportedPayload(raw: unknown): ParsedPayload {
  if (Array.isArray(raw)) {
    const devices = raw
      .map((d, i) => parseDevice(d as Record<string, unknown>, i))
      .filter((d): d is DeviceCoordinates => d !== null)
    if (devices.length === 0) throw new Error('No valid devices found in the uploaded array.')
    return { devices, geofenceConfig: { geofences: [], geofenceRadiiMeters: [100, 200] }, sourceFormat: 'legacy-array' }
  }

  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as Record<string, unknown>
    const rawDevices = Array.isArray(obj.devices) ? obj.devices : []
    const devices = rawDevices
      .map((d, i) => parseDevice(d as Record<string, unknown>, i))
      .filter((d): d is DeviceCoordinates => d !== null)
    if (devices.length === 0) throw new Error('No valid devices found in the uploaded JSON.')
    return { devices, geofenceConfig: parseGeofenceConfig(obj), sourceFormat: 'combined' }
  }

  throw new Error('Unrecognized JSON shape — expected a devices array or a combined payload object.')
}
