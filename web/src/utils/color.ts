const GOLDEN_ANGLE_DEG = 137.508

export function colorForIndex(index: number, saturation = 75, lightness = 45): string {
  const hue = (index * GOLDEN_ANGLE_DEG) % 360
  return `hsl(${hue.toFixed(1)}deg ${saturation}% ${lightness}%)`
}

export function buildDeviceColorMap(deviceIds: string[]): Map<string, string> {
  const map = new Map<string, string>()
  deviceIds.forEach((id, index) => {
    map.set(id, colorForIndex(index))
  })
  return map
}
