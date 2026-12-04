export function buildDeviceRange(prefix: string, start: number, end: number, pad: number): string[] {
  const rows: string[] = []
  const step = start <= end ? 1 : -1
  for (let value = start; step > 0 ? value <= end : value >= end; value += step) {
    rows.push(`${prefix}${String(value).padStart(pad, '0')}`)
  }
  return rows
}

export function dedupeDeviceIds(deviceIds: string[]): string[] {
  return Array.from(new Set(deviceIds.map((value) => value.trim()).filter(Boolean)))
}
