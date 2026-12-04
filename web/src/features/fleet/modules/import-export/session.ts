import type { DeviceCoordinates, GeofenceConfig } from '../../types'
import { DEFAULT_ENDPOINT } from '../api/apiClient'

export interface SessionExport {
  version: 1
  savedAt: string
  devices: DeviceCoordinates[]
  geofenceConfig: GeofenceConfig
  playbackSpeed: number
  localOnly: boolean
  maxConcurrent: number
  startStaggerMs: number
  apiCustomUrl: string
}

export function buildSessionExport(params: {
  devices: DeviceCoordinates[]
  geofenceConfig: GeofenceConfig
  playbackSpeed: number
  localOnly: boolean
  maxConcurrent: number
  startStaggerMs: number
  apiCustomUrl: string
}): SessionExport {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    ...params,
  }
}

export function parseSessionImport(raw: unknown): SessionExport {
  if (typeof raw !== 'object' || raw === null) throw new Error('Session file is not a valid JSON object')
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.devices) || obj.devices.length === 0) {
    throw new Error('Session file has no devices')
  }
  const geofenceConfig = obj.geofenceConfig as GeofenceConfig | undefined
  return {
    version: 1,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    devices: obj.devices as DeviceCoordinates[],
    geofenceConfig: geofenceConfig ?? { geofences: [], geofenceRadiiMeters: [100, 200] },
    playbackSpeed: Number(obj.playbackSpeed) || 1,
    localOnly: obj.localOnly !== false,
    maxConcurrent: Number(obj.maxConcurrent) || 6,
    startStaggerMs: Number(obj.startStaggerMs) || 0,
    apiCustomUrl: typeof obj.apiCustomUrl === 'string' && obj.apiCustomUrl ? obj.apiCustomUrl : DEFAULT_ENDPOINT,
  }
}
