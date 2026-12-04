import type { GeofenceEvent } from '../../types'

export interface BackendGeofenceEvent {
  deviceId: string
  geofenceId?: string
  geofenceName: string
  eventType: 'entry' | 'exit'
  timestamp: string
  dwellMs?: number
}

export interface MatchedEvent {
  ours: GeofenceEvent
  backend: BackendGeofenceEvent
  timeDeltaMs: number
  dwellDeltaMs: number | null
}

export interface DeviceDiffResult {
  deviceId: string
  matched: MatchedEvent[]
  missingInBackend: GeofenceEvent[]
  extraInBackend: BackendGeofenceEvent[]
}

function groupKey(geofenceName: string, eventType: string): string {
  return `${geofenceName}::${eventType}`
}

function groupBy<T>(items: T[], keyFn: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  items.forEach((item) => {
    const key = keyFn(item)
    const list = map.get(key) ?? []
    list.push(item)
    map.set(key, list)
  })
  return map
}

export function diffDeviceEvents(ours: GeofenceEvent[], backend: BackendGeofenceEvent[]): DeviceDiffResult {
  const deviceId = ours[0]?.deviceId ?? backend[0]?.deviceId ?? 'unknown'
  const oursByKey = groupBy(ours, (e) => groupKey(e.geofenceName, e.eventType))
  const backendByKey = groupBy(backend, (e) => groupKey(e.geofenceName, e.eventType))
  const matched: MatchedEvent[] = []
  const missingInBackend: GeofenceEvent[] = []
  const extraInBackend: BackendGeofenceEvent[] = []

  const allKeys = new Set<string>([...oursByKey.keys(), ...backendByKey.keys()])
  allKeys.forEach((key) => {
    const oursList = oursByKey.get(key) ?? []
    const backendList = backendByKey.get(key) ?? []
    const n = Math.min(oursList.length, backendList.length)
    for (let i = 0; i < n; i += 1) {
      const ourEvent = oursList[i]
      const backendEvent = backendList[i]
      const timeDeltaMs = Date.parse(backendEvent.timestamp) - Date.parse(ourEvent.timestamp)
      const dwellDeltaMs = backendEvent.dwellMs != null ? backendEvent.dwellMs - ourEvent.dwellMs : null
      matched.push({ ours: ourEvent, backend: backendEvent, timeDeltaMs, dwellDeltaMs })
    }
    missingInBackend.push(...oursList.slice(n))
    extraInBackend.push(...backendList.slice(n))
  })

  return { deviceId, matched, missingInBackend, extraInBackend }
}

export function parseBackendEvents(raw: unknown): BackendGeofenceEvent[] {
  if (!Array.isArray(raw)) throw new Error('Expected a JSON array of events')
  return raw.map((item, index): BackendGeofenceEvent => {
    const obj = item as Record<string, unknown>
    const deviceId = typeof obj.deviceId === 'string' ? obj.deviceId : null
    const geofenceName = typeof obj.geofenceName === 'string' ? obj.geofenceName : (typeof obj.geofenceId === 'string' ? obj.geofenceId : null)
    const eventType = obj.eventType === 'entry' || obj.eventType === 'exit' ? obj.eventType : null
    const timestamp = typeof obj.timestamp === 'string' ? obj.timestamp : null
    if (!deviceId || !geofenceName || !eventType || !timestamp) {
      throw new Error(`Event at index ${index} is missing deviceId/geofenceName/eventType/timestamp`)
    }
    return {
      deviceId,
      geofenceId: typeof obj.geofenceId === 'string' ? obj.geofenceId : undefined,
      geofenceName,
      eventType,
      timestamp,
      dwellMs: Number.isFinite(Number(obj.dwellMs)) ? Number(obj.dwellMs) : undefined,
    }
  })
}
