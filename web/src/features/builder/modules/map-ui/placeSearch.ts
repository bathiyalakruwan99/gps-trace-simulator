import { mapFetch } from '../../../../mapServices'
export interface PlaceSearchResult {
  lat: number
  lng: number
  name: string
}

export async function searchOsmPlace(query: string): Promise<PlaceSearchResult | null> {
  if (!query.trim()) return null
  const response = await mapFetch(
    `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
    { headers: { Accept: 'application/json' } },
  )
  if (!response.ok) throw new Error(`Search failed (${response.status})`)
  const rows = (await response.json()) as Array<{ lat: string; lon: string; display_name: string }>
  if (!rows[0]) return null
  return {
    lat: Number(rows[0].lat),
    lng: Number(rows[0].lon),
    name: rows[0].display_name,
  }
}
