export interface CoordinatePoint {
  lat: number
  lng: number
  duration: number
  name: string
  speed: number
}

export interface DeviceCoordinates {
  deviceId: string
  coordinates: CoordinatePoint[]
}

export interface Geofence {
  id: string
  name: string
  lat: number
  lng: number
}

export interface CombinedExport {
  geofenceRadiiMeters: number[]
  geofences: Geofence[]
  devices: DeviceCoordinates[]
}

export type DeviceStatus = 'ready' | 'active' | 'paused' | 'manual' | 'stopped' | 'completed'

export type ActualPathMode = 'planned' | 'manual' | 'manual-live' | 'on-route' | 'rejoin' | 'nearest-geofence'

export interface ActualPathPoint {
  lat: number
  lng: number
  speed: number
  timestamp: string
  mode: ActualPathMode
  plannedIndex: number | null
  name: string
}

export type ManualPolicy = 'on-route' | 'rejoin' | 'nearest-geofence'

export interface ManualStartMeta {
  startPoint: { lat: number; lng: number } | null
  startPlannedIndex: number
  resumePlannedIndex: number
}

export interface RejoinSegment {
  from: { lat: number; lng: number }
  to: { lat: number; lng: number }
  policy: ManualPolicy
  targetIndex: number
  timestamp: string
}

export interface GeofenceEvent {
  deviceId: string
  geofenceId: string
  geofenceName: string
  radiusMeters: number
  eventType: 'entry' | 'exit'
  timestamp: string
  lat: number
  lng: number
  distanceMeters: number
  plannedIndex: number | null
  dwellMs: number
  closedBy?: 'simulation-end'
}

export interface NextGeofenceInfo {
  name: string
  distanceMeters: number
}

export interface DeviceGeofenceMetrics {
  [radiusMeters: number]: {
    insideCount: number
    entries: number
    exits: number
    totalInsideMs: number
    activeGeofences: Array<{ id: string; name: string; distanceMeters: number | null }>
  }
}

export interface DeviceSnapshot {
  deviceId: string
  status: DeviceStatus
  currentIndex: number
  plannedCount: number
  currentPointName: string | null
  percent: number
  startedAt: string | null
  lastUpdate: string | null
  geofence: DeviceGeofenceMetrics
  nextGeofence: NextGeofenceInfo | null
  speedMultiplier: number
}

export interface SimulationSnapshot {
  running: boolean
  paused: boolean
  playbackSpeed: number
  totalDevices: number
  active: number
  completed: number
  paused_: number
  pointsSent: number
  totalCoordinates: number
  completedCoordinates: number
  percent: number
  etaMs: number | null
  devices: DeviceSnapshot[]
}

export interface GeofenceConfig {
  geofences: Geofence[]
  geofenceRadiiMeters: number[]
}
