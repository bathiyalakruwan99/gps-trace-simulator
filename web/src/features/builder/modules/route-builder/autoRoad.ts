import { mapFetch } from '../../../../mapServices'
import type { RoutePoint } from '../../types'

interface OsrmRouteResponse {
  code: string
  routes: Array<{
    geometry: {
      coordinates: Array<[number, number]>
      type: string
    }
    distance: number
    duration: number
  }>
}

export async function fetchAutoRoadGeometry(routePoints: RoutePoint[]): Promise<Array<[number, number]>> {
  if (routePoints.length < 2) return []

  const coordinates = routePoints.map((point) => `${point.lng},${point.lat}`).join(';')
  const url = `https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=false`

  const response = await mapFetch(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) {
    throw new Error(`OSRM route fetch failed (${response.status})`)
  }

  const payload = (await response.json()) as OsrmRouteResponse
  if (payload.code !== 'Ok' || !payload.routes?.[0]?.geometry?.coordinates?.length) {
    throw new Error('OSRM returned no valid route geometry')
  }

  return payload.routes[0].geometry.coordinates
}
