import { haversineMeters } from '../../../utils/geo'
export { haversineMeters, toRadians } from '../../../utils/geo'

// Searches forward from startIndex only, never backward. Without this, a route that loops back
// near itself can match a nearer EARLIER point on rejoin, sending the device backward instead of
// continuing forward along its planned path.
export function nearestPointIndex(
  points: Array<{ lat: number; lng: number }>,
  lat: number,
  lng: number,
  startIndex = 0,
): number {
  const searchStart = Math.min(Math.max(startIndex, 0), Math.max(points.length - 1, 0))
  let bestIndex = searchStart
  let bestDistance = Number.POSITIVE_INFINITY
  for (let i = searchStart; i < points.length; i += 1) {
    const distance = haversineMeters(points[i].lat, points[i].lng, lat, lng)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = i
    }
  }
  return bestIndex
}

// Collapses consecutive points closer than thresholdMeters, always keeping the first and last
// point. Matches gps-live-manual-simulator's Utils.simplifyPath - without it, a slow drag records
// many near-duplicate points that add noise to exports and would flood the API with redundant pings.
export function simplifyPath<T extends { lat: number; lng: number }>(path: T[], thresholdMeters = 2): T[] {
  if (!Array.isArray(path) || path.length <= 1) return path ?? []
  const reduced: T[] = [path[0]]
  for (let i = 1; i < path.length; i += 1) {
    const current = path[i]
    const previous = reduced[reduced.length - 1]
    const distance = haversineMeters(previous.lat, previous.lng, current.lat, current.lng)
    if (distance >= thresholdMeters || i === path.length - 1) {
      reduced.push(current)
    }
  }
  return reduced
}
