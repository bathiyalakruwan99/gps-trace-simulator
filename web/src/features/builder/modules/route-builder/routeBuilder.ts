import type { RoutePoint } from '../../types'

export function defaultRoutePointName(index: number, total: number): string {
  if (index === 0) return 'Start'
  if (index === total - 1) return 'End'
  if (index % 6 === 0) return `Waypoint ${Math.floor(index / 6)}`
  return `Point ${index}`
}

export function normalizeRoutePointNames(routePoints: RoutePoint[]): RoutePoint[] {
  return routePoints.map((point, idx) => ({
    ...point,
    name: point.name?.trim() ? point.name : defaultRoutePointName(idx, routePoints.length),
  }))
}
