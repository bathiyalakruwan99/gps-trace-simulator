import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import type { CombinedExport, CoordinatePoint, DeviceCoordinates, Geofence, ImportSummary } from '../../types'

interface CombinedInputShape {
  geofenceRadiiMeters?: number[]
  geofences?: Geofence[]
  devices?: DeviceCoordinates[]
}

function isCoordinateArray(value: unknown): value is CoordinatePoint[] {
  return Array.isArray(value) && value.every((item) => item && typeof item === 'object' && 'lat' in item && 'lng' in item)
}

function normalizeDevice(device: DeviceCoordinates): DeviceCoordinates {
  return {
    deviceId: String(device.deviceId ?? '').trim(),
    coordinates: (device.coordinates || []).map((point, idx) => ({
      lat: Number(point.lat),
      lng: Number(point.lng),
      duration: Number(point.duration ?? 3000),
      name: String(point.name ?? `Point ${idx + 1}`),
      speed: Number(point.speed ?? 45),
    })),
  }
}

export function parseVehicleIds(input: string): string[] {
  const rawTokens = input
    .split(/[\n,]+/)
    .map((token) => token.trim())
    .filter(Boolean)

  const expanded: string[] = []
  rawTokens.forEach((token) => {
    const rangeMatch = token.match(/^([a-zA-Z-_]*)(\d+)\s*(?:to|-)\s*([a-zA-Z-_]*)(\d+)$/i)
    if (rangeMatch) {
      const [, prefixA, startStr, prefixB, endStr] = rangeMatch
      const prefix = prefixA || prefixB
      if (prefixA && prefixB && prefixA !== prefixB) {
        expanded.push(token)
        return
      }
      const start = Number(startStr)
      const end = Number(endStr)
      const pad = Math.max(startStr.length, endStr.length)
      const step = start <= end ? 1 : -1
      for (let i = start; step > 0 ? i <= end : i >= end; i += step) {
        expanded.push(`${prefix}${String(i).padStart(pad, '0')}`)
      }
      return
    }
    expanded.push(token)
  })

  return Array.from(new Set(expanded))
}

export async function readFileJson(file: File): Promise<unknown> {
  const text = await file.text()
  return JSON.parse(text)
}

export function parseImportedPayload(payload: unknown): {
  combined: CombinedExport
  summary: ImportSummary
} {
  if (Array.isArray(payload)) {
    const looksLikeCoordinateArray =
      payload.length > 0 && payload.every((item) => item && typeof item === 'object' && 'lat' in item && 'lng' in item)

    if (looksLikeCoordinateArray) {
      const coordinates = (payload as CoordinatePoint[]).map((point, idx) => ({
        lat: Number(point.lat),
        lng: Number(point.lng),
        duration: Number(point.duration ?? 900),
        name: String(point.name ?? `Point ${idx + 1}`),
        speed: Number(point.speed ?? 45),
      }))
      return {
        combined: {
          geofenceRadiiMeters: [100, 150],
          geofences: [],
          devices: [
            {
              deviceId: 'DEVICE-001',
              coordinates,
            },
          ],
        },
        summary: {
          sourceFormat: 'single-device',
          devices: 1,
          geofences: 0,
          routePointsRecovered: Math.min(3, coordinates.length),
        },
      }
    }

    const devices = payload.map((device) => normalizeDevice(device as DeviceCoordinates))
    const baseCoordinates = devices[0]?.coordinates ?? []
    return {
      combined: {
        geofenceRadiiMeters: [100, 150],
        geofences: [],
        devices,
      },
      summary: {
        sourceFormat: 'single-device',
        devices: devices.length,
        geofences: 0,
        routePointsRecovered: Math.min(3, baseCoordinates.length),
      },
    }
  }

  if (payload && typeof payload === 'object') {
    const candidate = payload as CombinedInputShape
    if (Array.isArray(candidate.devices)) {
      const devices = candidate.devices.map((device) => normalizeDevice(device))
      const geofences = Array.isArray(candidate.geofences)
        ? candidate.geofences.map((geofence, idx) => ({
            id: geofence.id || `GF-${idx + 1}`,
            name: geofence.name || `Geofence ${idx + 1}`,
            lat: Number(geofence.lat),
            lng: Number(geofence.lng),
          }))
        : []

      return {
        combined: {
          geofenceRadiiMeters:
            candidate.geofenceRadiiMeters && candidate.geofenceRadiiMeters.length > 0
              ? candidate.geofenceRadiiMeters.map((radius) => Number(radius))
              : [100, 150],
          geofences,
          devices,
        },
        summary: {
          sourceFormat: 'combined',
          devices: devices.length,
          geofences: geofences.length,
          routePointsRecovered: Math.min(3, devices[0]?.coordinates.length ?? 0),
        },
      }
    }
  }

  throw new Error('Unsupported JSON format. Expected combined format or single-device array format.')
}

export function toCombinedJsonText(payload: CombinedExport, pretty = true): string {
  return JSON.stringify(payload, null, pretty ? 2 : 0)
}

export interface GeofenceBundle {
  geofenceRadiiMeters: number[]
  geofences: Geofence[]
}

export function toSingleDeviceJsonText(devices: DeviceCoordinates[], pretty = true, geofenceBundle?: GeofenceBundle): string {
  const output: unknown = geofenceBundle ? { ...geofenceBundle, devices } : devices
  return JSON.stringify(output, null, pretty ? 2 : 0)
}

export function downloadTextFile(fileName: string, content: string, mimeType = 'application/json'): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` })
  saveAs(blob, fileName)
}

export async function downloadPerDeviceZip(
  devices: DeviceCoordinates[],
  filePrefix: string,
  geofenceBundle?: GeofenceBundle,
): Promise<void> {
  const zip = new JSZip()
  devices.forEach((device) => {
    const content = geofenceBundle
      ? JSON.stringify({ ...geofenceBundle, devices: [device] }, null, 2)
      : JSON.stringify([device], null, 2)
    zip.file(`${filePrefix}_${device.deviceId}.json`, content)
  })
  const blob = await zip.generateAsync({ type: 'blob' })
  saveAs(blob, `${filePrefix}_per-device.zip`)
}

export async function downloadJsonFilesZip(
  files: Array<{ fileName: string; content: string }>,
  zipFileName: string,
): Promise<void> {
  const zip = new JSZip()
  files.forEach((file) => zip.file(file.fileName, file.content))
  const blob = await zip.generateAsync({ type: 'blob' })
  saveAs(blob, zipFileName)
}

export function createFileName(prefix: string): string {
  const now = new Date()
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  return `${prefix}_${stamp}`
}

export function suggestRoutePointsFromCoordinates(coords: CoordinatePoint[]) {
  if (!isCoordinateArray(coords) || coords.length === 0) return []
  const first = coords[0]
  const middle = coords[Math.floor(coords.length / 2)]
  const last = coords[coords.length - 1]
  return [
    { id: crypto.randomUUID(), lat: first.lat, lng: first.lng, name: 'Start' },
    { id: crypto.randomUUID(), lat: middle.lat, lng: middle.lng, name: 'Middle' },
    { id: crypto.randomUUID(), lat: last.lat, lng: last.lng, name: 'End' },
  ]
}
