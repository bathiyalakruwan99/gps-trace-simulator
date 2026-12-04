import { useEffect, useMemo, useRef } from 'react'
import { Circle, MapContainer, Marker, Polyline, Tooltip, useMap, useMapEvent } from 'react-leaflet'
import L, { type LeafletEvent } from 'leaflet'
import { BaseMap } from '../../../BaseMap'
import { useSimulationStore } from '../store/useSimulationStore'
import { colorForIndex } from '../../../utils/color'
import type { ActualPathMode } from '../types'

const DEFAULT_CENTER: [number, number] = [6.9271, 79.8612]

// react-leaflet swaps a marker's icon (tearing down and recreating its DOM element) whenever the
// `icon` prop's object REFERENCE changes, same as `position`. Building a fresh L.divIcon() inline
// in JSX on every render meant every marker's DOM node got destroyed and rebuilt on every re-render -
// doing that to the marker mid-drag can interrupt Leaflet's own native drag gesture outright. Cache
// and reuse the same icon instance per color/kind so it's only rebuilt when it actually needs to differ.
const dotIconCache = new Map<string, L.DivIcon>()
function dotIcon(color: string) {
  let icon = dotIconCache.get(color)
  if (!icon) {
    icon = L.divIcon({
      className: 'map-dot-icon',
      html: `<div style="width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    })
    dotIconCache.set(color, icon)
  }
  return icon
}

const MANUAL_ICON = L.divIcon({
  className: 'map-dot-icon',
  html: `<div style="width:20px;height:20px;border-radius:50%;background:#f97316;border:3px solid #fff;box-shadow:0 0 0 3px rgba(249,115,22,.35);cursor:grab;"></div>`,
  iconSize: [20, 20],
  iconAnchor: [10, 10],
})
function manualIcon() {
  return MANUAL_ICON
}

const scrubIconCache = new Map<string, L.DivIcon>()
function scrubIcon(color: string) {
  let icon = scrubIconCache.get(color)
  if (!icon) {
    icon = L.divIcon({
      className: 'map-dot-icon',
      html: `<div style="width:16px;height:16px;border-radius:50%;background:${color};border:2px dashed #0f172a;box-shadow:0 1px 4px rgba(0,0,0,.4);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    })
    scrubIconCache.set(color, icon)
  }
  return icon
}

function FitToDevices({ positions }: { positions: [number, number][] }) {
  const map = useMap()
  useEffect(() => {
    if (positions.length === 0) return
    if (positions.length === 1) {
      map.setView(positions[0], 13)
      return
    }
    map.fitBounds(L.latLngBounds(positions), { padding: [40, 40] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions.length])
  return null
}

// Leaflet measures its container once at mount and caches that size; it never notices the sidebar
// growing/shrinking afterward (more devices, panels appearing), so tiles for the newly revealed
// area never load and the map looks half-blank. Re-measure whenever the container's own size changes.
function InvalidateOnResize() {
  const map = useMap()
  useEffect(() => {
    const container = map.getContainer()
    const observer = new ResizeObserver(() => {
      map.invalidateSize()
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [map])
  return null
}

// Lets the "Add Geofence" toggle turn any map click into a geofence drop, without needing a
// dedicated drawing library - the crosshair cursor is the only visual cue the mode is active.
function AddGeofenceClickHandler() {
  const map = useMap()
  const addGeofenceMode = useSimulationStore((s) => s.addGeofenceMode)
  const addGeofence = useSimulationStore((s) => s.addGeofence)

  useEffect(() => {
    map.getContainer().style.cursor = addGeofenceMode ? 'crosshair' : ''
  }, [map, addGeofenceMode])

  useMapEvent('click', (event) => {
    if (!addGeofenceMode) return
    addGeofence({ lat: event.latlng.lat, lng: event.latlng.lng })
  })

  return null
}

function PathLegend() {
  return (
    <div className="map-legend">
      <strong>Path Legend</strong>
      <div className="legend-row">
        <span className="legend-swatch" style={{ background: '#94a3b8' }} />
        Planned
      </div>
      <div className="legend-row">
        <span className="legend-swatch" style={{ background: '#16a34a' }} />
        Completed
      </div>
      <div className="legend-row">
        <span className="legend-swatch" style={{ background: '#f97316' }} />
        Manual Drag
      </div>
      <div className="legend-row">
        <span className="legend-swatch" style={{ background: '#9333ea' }} />
        Rejoin / Return Connector
      </div>
    </div>
  )
}

const MANUAL_MODES = new Set<ActualPathMode>(['manual', 'manual-live'])
const REJOIN_MODES = new Set<ActualPathMode>(['on-route', 'rejoin', 'nearest-geofence'])

// react-leaflet's Circle/CircleMarker calls setLatLng/setStyle whenever the `center`/`pathOptions`
// prop's REFERENCE changes, not when its value changes (@react-leaflet/core's updateCircle and
// usePathOptions both do `!==` checks). Geofences are static, but building fresh [lat,lng] arrays
// and a fresh pathOptions object inline in JSX meant every geofence circle got needlessly
// re-issued to Leaflet on every render - including the 150ms-throttled ones during an active drag.
// That churn was corrupting Leaflet's SVG path bookkeeping mid-drag, surfacing as an uncaught
// "Cannot read properties of undefined (reading 'baseVal')" and occasionally crashing the map.
const GEOFENCE_PATH_OPTIONS = { color: '#2563eb', weight: 1, fillOpacity: 0.08 }

export default function MapCanvas() {
  const engine = useSimulationStore((s) => s.engine)
  const snapshot = useSimulationStore((s) => s.snapshot)
  const visualizedDeviceIds = useSimulationStore((s) => s.visualizedDeviceIds)
  const manualControlActive = useSimulationStore((s) => s.manualControlActive)
  const manualSelectedIds = useSimulationStore((s) => s.manualSelectedIds)
  const recordManualDragPoint = useSimulationStore((s) => s.recordManualDragPoint)
  const finalizeManualDragPoint = useSimulationStore((s) => s.finalizeManualDragPoint)
  const scrubActive = useSimulationStore((s) => s.scrubActive)
  const scrubTimeMs = useSimulationStore((s) => s.scrubTimeMs)

  const allDevices = snapshot?.devices ?? []
  const devices = useMemo(
    () => allDevices.filter((d) => visualizedDeviceIds.has(d.deviceId)),
    [allDevices, visualizedDeviceIds],
  )

  // react-leaflet only re-issues setLatLng when the `position` prop's array REFERENCE changes, not
  // when its value changes - so feeding a freshly-built [lat,lng] array every render (which the
  // throttled snapshot refresh does every ~150ms while dragging) forces the marker back to that
  // stale position mid-gesture, fighting Leaflet's own smooth native drag. Freeze the manually-
  // selected marker's position to the same array reference for the whole drag so React never
  // touches it again until the drag ends, and Leaflet's native dragging owns it exclusively.
  const manualOriginRef = useRef(new Map<string, [number, number]>())

  const geofenceCircles = useMemo(
    () =>
      engine.geofences.flatMap((geofence) =>
        engine.geofenceRadiiMeters.map((radius) => ({
          key: `${geofence.id}-${radius}`,
          center: [geofence.lat, geofence.lng] as [number, number],
          radius,
          name: geofence.name,
        })),
      ),
    [engine.geofences, engine.geofenceRadiiMeters],
  )

  const paths = useMemo(
    () =>
      devices.map((device) => {
        const index = allDevices.findIndex((d) => d.deviceId === device.deviceId)
        const runtime = engine.getDevice(device.deviceId)
        const plannedPositions = (runtime?.coordinates ?? []).map((c): [number, number] => [c.lat, c.lng])
        const actualPath = engine.getActualPathForDevice(device.deviceId)
        const completedPositions = actualPath
          .filter((p) => p.mode === 'planned')
          .map((p): [number, number] => [p.lat, p.lng])
        const manualPositions = actualPath
          .filter((p) => MANUAL_MODES.has(p.mode))
          .map((p): [number, number] => [p.lat, p.lng])
        const rejoinPositions = actualPath
          .filter((p) => REJOIN_MODES.has(p.mode))
          .map((p): [number, number] => [p.lat, p.lng])
        const scrubPoint =
          scrubActive && scrubTimeMs != null ? engine.getActualPositionAtTime(device.deviceId, scrubTimeMs) : null
        let currentPosition = scrubPoint
          ? ([scrubPoint.lat, scrubPoint.lng] as [number, number])
          : runtime?.currentPoint
            ? ([runtime.currentPoint.lat, runtime.currentPoint.lng] as [number, number])
            : plannedPositions[0]
        const isManualSelected = !scrubActive && manualControlActive && manualSelectedIds.includes(device.deviceId)
        if (isManualSelected) {
          const frozen = manualOriginRef.current.get(device.deviceId)
          if (frozen) {
            currentPosition = frozen
          } else if (currentPosition) {
            manualOriginRef.current.set(device.deviceId, currentPosition)
          }
        } else {
          manualOriginRef.current.delete(device.deviceId)
        }
        return {
          deviceId: device.deviceId,
          color: colorForIndex(index),
          plannedPositions,
          completedPositions,
          manualPositions,
          rejoinPositions,
          currentPosition,
          isManualSelected,
          isScrubbing: scrubActive,
        }
      }),
    [devices, allDevices, engine, manualControlActive, manualSelectedIds, scrubActive, scrubTimeMs],
  )

  const fitPositions = useMemo(
    () => paths.map((p) => p.currentPosition).filter((p): p is [number, number] => !!p),
    [paths],
  )

  return (
    <MapContainer minZoom={2} maxZoom={19} center={DEFAULT_CENTER} zoom={12} style={{ height: '100%', width: '100%' }}>
      <BaseMap />
      <FitToDevices positions={fitPositions} />
      <InvalidateOnResize />
      <AddGeofenceClickHandler />
      <PathLegend />

      {geofenceCircles.map((circle) => (
        <Circle key={circle.key} center={circle.center} radius={circle.radius} pathOptions={GEOFENCE_PATH_OPTIONS}>
          <Tooltip>{circle.name} ({circle.radius}m)</Tooltip>
        </Circle>
      ))}

      {paths.map((path) => (
        <div key={path.deviceId}>
          {path.plannedPositions.length > 1 && (
            <Polyline positions={path.plannedPositions} color="#94a3b8" weight={2} opacity={0.6} dashArray="4 6" />
          )}
          {path.completedPositions.length > 1 && (
            <Polyline positions={path.completedPositions} color="#16a34a" weight={3} opacity={0.85} />
          )}
          {path.manualPositions.length > 1 && (
            <Polyline positions={path.manualPositions} color="#f97316" weight={3} opacity={0.9} />
          )}
          {path.rejoinPositions.length > 1 && (
            <Polyline positions={path.rejoinPositions} color="#9333ea" weight={3} opacity={0.9} dashArray="2 6" />
          )}
          {path.currentPosition && (
            <Marker
              position={path.currentPosition}
              icon={path.isManualSelected ? manualIcon() : path.isScrubbing ? scrubIcon(path.color) : dotIcon(path.color)}
              draggable={path.isManualSelected}
              eventHandlers={{
                drag: (event: LeafletEvent) => {
                  const marker = event.target as L.Marker
                  const latlng = marker.getLatLng()
                  recordManualDragPoint(path.deviceId, { lat: latlng.lat, lng: latlng.lng })
                },
                dragend: (event: LeafletEvent) => {
                  const marker = event.target as L.Marker
                  const latlng = marker.getLatLng()
                  finalizeManualDragPoint(path.deviceId, { lat: latlng.lat, lng: latlng.lng })
                },
              }}
            >
              <Tooltip>{path.isManualSelected ? `${path.deviceId} (drag to reposition)` : path.deviceId}</Tooltip>
            </Marker>
          )}
        </div>
      ))}
    </MapContainer>
  )
}
