import type { CoordinatePoint, DensityMode, Geofence, RoutePoint } from '../types'

import { haversineMeters, toRadians } from '../../../utils/geo'
export { haversineMeters, toRadians } from '../../../utils/geo'

export function densityStepMeters(density: DensityMode): number {
  if (density === 'sparse') return 120
  if (density === 'dense') return 20
  return 60
}

export function interpolateRoute(
  routePoints: RoutePoint[],
  density: DensityMode,
  defaultDurationMs: number,
  defaultSpeed: number,
): CoordinatePoint[] {
  if (routePoints.length < 2) return []

  const stepMeters = densityStepMeters(density)
  const result: CoordinatePoint[] = []
  let sequence = 0

  routePoints.forEach((point, idx) => {
    if (idx === 0) {
      result.push({
        lat: point.lat,
        lng: point.lng,
        duration: defaultDurationMs,
        name: 'Start',
        speed: defaultSpeed,
      })
      return
    }

    const previous = routePoints[idx - 1]
    const distance = haversineMeters(previous.lat, previous.lng, point.lat, point.lng)
    const steps = Math.max(1, Math.ceil(distance / stepMeters))

    for (let i = 1; i <= steps; i += 1) {
      const ratio = i / steps
      const lat = previous.lat + (point.lat - previous.lat) * ratio
      const lng = previous.lng + (point.lng - previous.lng) * ratio
      sequence += 1
      const isLast = idx === routePoints.length - 1 && i === steps

      result.push({
        lat,
        lng,
        duration: defaultDurationMs,
        name: isLast ? 'End' : sequence % 6 === 0 ? `Waypoint ${Math.floor(sequence / 6)}` : `Point ${sequence}`,
        speed: defaultSpeed,
      })
    }
  })

  return dedupeConsecutivePoints(result)
}

export function interpolateFromLineGeometry(
  geometryCoordinates: Array<[number, number]>,
  density: DensityMode,
  defaultDurationMs: number,
  defaultSpeed: number,
): CoordinatePoint[] {
  if (geometryCoordinates.length < 2) return []
  const stepMeters = densityStepMeters(density)
  const output: CoordinatePoint[] = []
  let sequence = 0

  const [firstLng, firstLat] = geometryCoordinates[0]
  output.push({
    lat: firstLat,
    lng: firstLng,
    duration: defaultDurationMs,
    name: 'Start',
    speed: defaultSpeed,
  })

  for (let i = 1; i < geometryCoordinates.length; i += 1) {
    const [prevLng, prevLat] = geometryCoordinates[i - 1]
    const [lng, lat] = geometryCoordinates[i]
    const distance = haversineMeters(prevLat, prevLng, lat, lng)
    const steps = Math.max(1, Math.ceil(distance / stepMeters))
    for (let s = 1; s <= steps; s += 1) {
      const ratio = s / steps
      const interpolatedLat = prevLat + (lat - prevLat) * ratio
      const interpolatedLng = prevLng + (lng - prevLng) * ratio
      sequence += 1
      const isEnd = i === geometryCoordinates.length - 1 && s === steps
      output.push({
        lat: interpolatedLat,
        lng: interpolatedLng,
        duration: defaultDurationMs,
        name: isEnd ? 'End' : sequence % 6 === 0 ? `Waypoint ${Math.floor(sequence / 6)}` : `Point ${sequence}`,
        speed: defaultSpeed,
      })
    }
  }

  return dedupeConsecutivePoints(output)
}

export function dedupeConsecutivePoints(points: CoordinatePoint[]): CoordinatePoint[] {
  if (points.length <= 1) return points
  const deduped: CoordinatePoint[] = [points[0]]
  for (let i = 1; i < points.length; i += 1) {
    const prev = deduped[deduped.length - 1]
    const current = points[i]
    if (Math.abs(prev.lat - current.lat) < 1e-8 && Math.abs(prev.lng - current.lng) < 1e-8) continue
    deduped.push(current)
  }
  return deduped
}

export function nearestPointIndex(points: CoordinatePoint[], lat: number, lng: number): number {
  let bestIndex = -1
  let bestDistance = Number.MAX_SAFE_INTEGER
  points.forEach((point, idx) => {
    const distance = haversineMeters(point.lat, point.lng, lat, lng)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = idx
    }
  })
  return bestIndex
}

export function pointInsideAnyGeofence(point: CoordinatePoint, geofences: Geofence[], radiusMeters: number): boolean {
  return geofences.some((geofence) => haversineMeters(point.lat, point.lng, geofence.lat, geofence.lng) <= radiusMeters)
}

export function applyOffsetMeters(point: CoordinatePoint, offsetNorthMeters: number, offsetEastMeters: number): CoordinatePoint {
  const latOffset = offsetNorthMeters / 111320
  const lngOffset = offsetEastMeters / (111320 * Math.cos(toRadians(point.lat)))

  return {
    ...point,
    lat: point.lat + latOffset,
    lng: point.lng + lngOffset,
  }
}

export function midpoint(a: RoutePoint, b: RoutePoint): RoutePoint {
  return {
    id: crypto.randomUUID(),
    lat: (a.lat + b.lat) / 2,
    lng: (a.lng + b.lng) / 2,
    name: `Inserted ${a.name}-${b.name}`,
  }
}
