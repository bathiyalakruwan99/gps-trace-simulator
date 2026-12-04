import { useEffect } from 'react'
import L from 'leaflet'
import { TileLayer, useMap } from 'react-leaflet'
import { useMapServices } from './mapServices'

export function BaseMap() {
  const map = useMap()
  const online = useMapServices((s) => s.online)
  useEffect(() => {
    if (online) return
    class CoordinateGrid extends L.GridLayer {
      createTile({ x, y, z }: L.Coords) {
        const tile = document.createElement('div')
        const corner = map.unproject([x * 256, y * 256], z).wrap()
        tile.className = 'coordinate-tile'
        tile.textContent = corner.lat.toFixed(3) + '°, ' + corner.lng.toFixed(3) + '°'
        return tile
      }
    }
    const grid = new CoordinateGrid()
    grid.addTo(map)
    return () => { grid.remove() }
  }, [map, online])
  return online ? <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' /> : null
}
