import { z } from 'zod'
import type { CombinedExport, ValidationIssue } from '../../types'

const coordinateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  duration: z.number().int().min(0),
  name: z.string().min(1),
  speed: z.number().min(0),
})

const geofenceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})

const deviceSchema = z.object({
  deviceId: z.string().min(1),
  coordinates: z.array(coordinateSchema).min(1),
})

export const combinedSchema = z.object({
  geofenceRadiiMeters: z.array(z.number().int().positive()).min(1),
  geofences: z.array(geofenceSchema),
  devices: z.array(deviceSchema).min(1),
})

export const singleDeviceArraySchema = z.array(deviceSchema).min(1)

export function validateCombinedPayload(payload: CombinedExport): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const parsed = combinedSchema.safeParse(payload)
  if (!parsed.success) {
    parsed.error.issues.forEach((issue) => {
      issues.push({
        type: 'error',
        message: `${issue.path.join('.')} - ${issue.message}`,
      })
    })
  }

  const seenDevices = new Set<string>()
  payload.devices.forEach((device) => {
    if (seenDevices.has(device.deviceId)) {
      issues.push({ type: 'error', message: `Duplicate deviceId found: ${device.deviceId}` })
    }
    seenDevices.add(device.deviceId)

    for (let i = 1; i < device.coordinates.length; i += 1) {
      const prev = device.coordinates[i - 1]
      const current = device.coordinates[i]
      if (Math.abs(prev.lat - current.lat) < 1e-8 && Math.abs(prev.lng - current.lng) < 1e-8) {
        issues.push({
          type: 'warning',
          message: `${device.deviceId} has duplicate consecutive point at index ${i}`,
        })
      }
    }
  })

  return issues
}
