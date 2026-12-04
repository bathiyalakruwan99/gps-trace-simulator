import type { GeofenceEvent } from '../../types'

function toCsvValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return /[,"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildGeofenceCsv(events: GeofenceEvent[]): string {
  const header = [
    'deviceId',
    'geofenceId',
    'geofenceName',
    'radiusMeters',
    'eventType',
    'timestamp',
    'lat',
    'lng',
    'distanceMeters',
    'plannedIndex',
    'dwellMs',
    'closedBy',
  ]
  const rows = [header.join(',')]
  events.forEach((event) => {
    rows.push(
      [
        event.deviceId,
        event.geofenceId,
        event.geofenceName,
        event.radiusMeters,
        event.eventType,
        event.timestamp,
        event.lat,
        event.lng,
        event.distanceMeters,
        event.plannedIndex,
        event.dwellMs,
        event.closedBy ?? '',
      ]
        .map(toCsvValue)
        .join(','),
    )
  })
  return rows.join('\n')
}

export function downloadCsv(fileName: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
