import { useMemo } from 'react'
import { Circle, MapContainer, Marker, Polyline, Tooltip, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { BaseMap } from '../../../BaseMap'
import { useBuilderStore } from '../store/useBuilderStore'
import { buildDeviceColorMap } from '../../../utils/color'

import markerUrl from 'leaflet/dist/images/marker-icon.png'
import retinaUrl from 'leaflet/dist/images/marker-icon-2x.png'
import shadowUrl from 'leaflet/dist/images/marker-shadow.png'

const defaultCenter: [number, number] = [6.9271, 79.8612]

const markerIcon = new L.Icon({
  iconUrl: markerUrl,
  iconRetinaUrl: retinaUrl,
  shadowUrl: shadowUrl,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
})

const startIcon = L.divIcon({
  className: 'map-dot-icon',
  html: '<div style="width:26px;height:26px;border-radius:50%;background:#10b981;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.3);">S</div>',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

const endIcon = L.divIcon({
  className: 'map-dot-icon',
  html: '<div style="width:26px;height:26px;border-radius:50%;background:#ef4444;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.3);">E</div>',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

function geofenceColor(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = id.charCodeAt(i) + ((hash << 5) - hash)
  const hue = Math.abs(hash) % 360
  return hue
}

function calculateBearing(from: [number, number], to: [number, number]) {
  const lat1 = (from[0] * Math.PI) / 180
  const lat2 = (to[0] * Math.PI) / 180
  const deltaLon = ((to[1] - from[1]) * Math.PI) / 180
  const y = Math.sin(deltaLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

function createArrowIcon(color: string, bearing: number) {
  return L.divIcon({
    className: 'map-arrow-icon',
    html: `<div style="color:${color};font-size:14px;font-weight:700;line-height:1;transform:rotate(${bearing}deg);text-shadow:0 0 2px rgba(255,255,255,.9);">➤</div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  })
}

function buildArrowMarkers(positions: [number, number][]) {
  if (positions.length < 2) return []
  const maxArrows = 14
  const step = Math.max(1, Math.floor((positions.length - 1) / maxArrows))
  const arrows: Array<{ position: [number, number]; bearing: number }> = []
  for (let index = step; index < positions.length; index += step) {
    const previous = positions[Math.max(0, index - step)]
    const current = positions[index]
    arrows.push({
      position: current,
      bearing: calculateBearing(previous, current),
    })
  }
  return arrows
}

function MapClickHandler() {
  const mapAddMode = useBuilderStore((state) => state.mapAddMode)
  const addRoutePoint = useBuilderStore((state) => state.addRoutePoint)
  const addGeofence = useBuilderStore((state) => state.addGeofence)
  const routeCount = useBuilderStore((state) => state.routePoints.length)
  const geofenceCount = useBuilderStore((state) => state.geofences.length)

  useMapEvents({
    click(event) {
      const lat = Number(event.latlng.lat.toFixed(6))
      const lng = Number(event.latlng.lng.toFixed(6))

      if (mapAddMode === 'geofence') {
        const next = geofenceCount + 1
        addGeofence({ name: `Geofence ${next}`, lat, lng })
        return
      }

      const next = routeCount + 1
      addRoutePoint({
        name: routeCount === 0 ? 'Start' : `Stop ${next}`,
        lat,
        lng,
      })
    },
  })

  return null
}

export default function MapCanvas() {
  const routePoints = useBuilderStore((state) => state.routePoints)
  const generatedCoordinates = useBuilderStore((state) => state.generatedCoordinates)
  const geofences = useBuilderStore((state) => state.geofences)
  const geofenceRadii = useBuilderStore((state) => state.geofenceRadiiMeters)
  const generatedPayload = useBuilderStore((state) => state.generatedPayload)
  const selectedPathDeviceIds = useBuilderStore((state) => state.selectedPathDeviceIds)
  const updateRoutePoint = useBuilderStore((state) => state.updateRoutePoint)

  const routePath = useMemo<[number, number][]>(() => {
    if (generatedCoordinates.length > 0) {
      return generatedCoordinates.map((point) => [point.lat, point.lng])
    }
    return routePoints.map((point) => [point.lat, point.lng])
  }, [generatedCoordinates, routePoints])

  const deviceColorMap = useMemo(
    () => buildDeviceColorMap((generatedPayload?.devices ?? []).map((device) => device.deviceId)),
    [generatedPayload],
  )

  const selectedDevicePaths = useMemo(() => {
    if (!generatedPayload || selectedPathDeviceIds.length === 0) return []
    return generatedPayload.devices
      .filter((device) => selectedPathDeviceIds.includes(device.deviceId))
      .map((device) => {
        const positions = device.coordinates.map((point) => [point.lat, point.lng] as [number, number])
        return {
          deviceId: device.deviceId,
          positions,
          color: deviceColorMap.get(device.deviceId) ?? '#3b82f6',
          arrows: buildArrowMarkers(positions),
        }
      })
      .filter((path) => path.positions.length > 1)
  }, [generatedPayload, selectedPathDeviceIds, deviceColorMap])

  return (
    <MapContainer minZoom={2} maxZoom={19} center={defaultCenter} zoom={12} style={{ height: '100%', width: '100%' }}>
      <BaseMap />
      <MapClickHandler />

      {routePath.length > 1 && <Polyline positions={routePath} color='#3b82f6' weight={4} opacity={0.7} />}

      {selectedDevicePaths.map((path) => (
        <div key={`path-${path.deviceId}`}>
          <Polyline positions={path.positions} color={path.color} weight={5} opacity={0.9}>
            <Tooltip sticky>{path.deviceId}</Tooltip>
          </Polyline>
          {path.arrows.map((arrow, index) => (
            <Marker
              key={`${path.deviceId}-arrow-${index}`}
              position={arrow.position}
              icon={createArrowIcon(path.color, arrow.bearing)}
              interactive={false}
            />
          ))}
        </div>
      ))}

      {routePoints.map((point, index) => (
        <Marker
          key={point.id}
          position={[point.lat, point.lng]}
          icon={index === 0 ? startIcon : index === routePoints.length - 1 ? endIcon : markerIcon}
          draggable
          eventHandlers={{
            dragend: (event) => {
              const target = event.target as L.Marker
              const latlng = target.getLatLng()
              updateRoutePoint(point.id, {
                lat: Number(latlng.lat.toFixed(6)),
                lng: Number(latlng.lng.toFixed(6)),
              })
            },
          }}
        >
          <Tooltip direction='top' offset={[0, -30]} opacity={1}>
            {index === 0 ? 'Start' : index === routePoints.length - 1 ? 'End' : point.name}
          </Tooltip>
        </Marker>
      ))}

      {geofences.map((geofence) => {
        const hue = geofenceColor(geofence.id)
        return (
          <div key={geofence.id}>
            {geofenceRadii.map((radius) => {
              const isInner = radius <= 100
              return (
                <Circle
                  key={`${geofence.id}-${radius}`}
                  center={[geofence.lat, geofence.lng]}
                  radius={radius}
                  pathOptions={{
                    color: `hsl(${hue}deg 70% ${isInner ? 55 : 35}%)`,
                    fillColor: `hsl(${hue}deg 70% ${isInner ? 68 : 45}%)`,
                    fillOpacity: isInner ? 0.16 : 0.22,
                    weight: 2,
                  }}
                >
                  <Tooltip direction='top'>
                    {geofence.name} ({radius}m)
                  </Tooltip>
                </Circle>
              )
            })}
            <Marker position={[geofence.lat, geofence.lng]} icon={markerIcon}>
              <Tooltip direction='top'>{geofence.name}</Tooltip>
            </Marker>
          </div>
        )
      })}
    </MapContainer>
  )
}
