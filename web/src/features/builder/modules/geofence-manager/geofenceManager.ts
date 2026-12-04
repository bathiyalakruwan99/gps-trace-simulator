import type { Geofence } from '../../types'

export function normalizeGeofences(geofences: Geofence[]): Geofence[] {
  return geofences.map((geofence, idx) => ({
    id: geofence.id?.trim() || `GF-${idx + 1}`,
    name: geofence.name?.trim() || `Geofence ${idx + 1}`,
    lat: Number(geofence.lat),
    lng: Number(geofence.lng),
  }))
}

export function parseRadiiInput(input: string): number[] {
  const parsed = input
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value) && value > 0)
  const unique = Array.from(new Set(parsed.map((value) => Math.round(value))))
  return unique.length > 0 ? unique.sort((a, b) => a - b) : [100, 150]
}
