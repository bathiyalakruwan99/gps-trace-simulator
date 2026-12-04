import type {
  CombinedExport,
  CoordinatePoint,
  DeviceCoordinates,
  GeneratorOptions,
  Geofence,
  ScenarioQueueItem,
  ScenarioOptions,
} from '../../types'
import { applyScenarioPreset } from '../scenario-engine/presets'
import { applyOffsetMeters } from '../../utils/geo'

function randomInRange(min: number, max: number): number {
  return Math.random() * (max - min) + min
}

function insertRandomStops(coordinates: CoordinatePoint[], options: GeneratorOptions): CoordinatePoint[] {
  if (!options.insertRandomStops || options.randomStopCount <= 0 || coordinates.length < 4) return coordinates

  const result = [...coordinates]
  const minMinutes = Math.max(0, options.randomStopMinMinutes)
  const maxMinutes = Math.max(minMinutes, options.randomStopMaxMinutes)
  const minMs = minMinutes * 60_000
  const maxMs = maxMinutes * 60_000

  for (let i = 0; i < options.randomStopCount; i += 1) {
    if (result.length < 4) break
    const insertAt = 1 + Math.floor(Math.random() * (result.length - 2))
    const anchor = result[insertAt]
    result.splice(insertAt + 1, 0, {
      ...anchor,
      duration: Math.round(randomInRange(minMs, maxMs)),
      speed: 0,
      name: `${anchor.name} (Random Stop)`,
    })
  }

  return result
}

function applyPointRandomization(
  point: CoordinatePoint,
  options: GeneratorOptions,
  geofences: Geofence[],
  geofenceRadiiMeters: number[],
): CoordinatePoint {
  const next = { ...point }

  if (options.randomizeSpeed) {
    const delta = randomInRange(-options.randomizeSpeedRange, options.randomizeSpeedRange)
    next.speed = Math.max(0, Number((next.speed + delta).toFixed(2)))
  }

  if (options.randomizeTiming) {
    const factor = 1 + randomInRange(-options.randomizeTimingPct, options.randomizeTimingPct) / 100
    next.duration = Math.max(0, Math.round(next.duration * factor))
  }

  if (options.randomizeDwellAtGeofence && geofences.length > 0) {
    const majorRadius = geofenceRadiiMeters[0] ?? 100
    const inside = geofences.some((geofence) => {
      const dLat = geofence.lat - next.lat
      const dLng = geofence.lng - next.lng
      const approxMeters = Math.sqrt(dLat * dLat + dLng * dLng) * 111320
      return approxMeters <= majorRadius
    })
    if (inside) {
      const dwellFactor = 1 + randomInRange(-options.randomizeDwellRangePct, options.randomizeDwellRangePct) / 100
      next.duration = Math.max(0, Math.round(next.duration * dwellFactor))
    }
  }

  return next
}

export function generatePerDeviceCoordinates(
  baseCoordinates: CoordinatePoint[],
  deviceId: string,
  deviceIndex: number,
  options: GeneratorOptions,
  geofences: Geofence[],
  geofenceRadiiMeters: number[],
): CoordinatePoint[] {
  const isReversed = options.reverseDirectionAlternate && deviceIndex % 2 === 1
  const source = isReversed ? [...baseCoordinates].reverse() : [...baseCoordinates]

  let coordinates = source.map((point) => ({ ...point }))

  if (options.applyPathOffset && options.pathOffsetMeters > 0) {
    const offsetMagnitude = options.pathOffsetMeters * (deviceIndex + 1)
    const offsetNorth = Math.cos(deviceIndex) * offsetMagnitude
    const offsetEast = Math.sin(deviceIndex) * offsetMagnitude
    coordinates = coordinates.map((point) => applyOffsetMeters(point, offsetNorth, offsetEast))
  }

  coordinates = coordinates.map((point) => applyPointRandomization(point, options, geofences, geofenceRadiiMeters))

  if (options.perDeviceStartOffsetMs > 0 && coordinates.length > 0) {
    coordinates[0] = {
      ...coordinates[0],
      duration: coordinates[0].duration + options.perDeviceStartOffsetMs * deviceIndex,
      name: `${coordinates[0].name} [${deviceId} offset]`,
    }
  }

  return coordinates
}

export function buildCombinedPayload(params: {
  geofences: Geofence[]
  geofenceRadiiMeters: number[]
  baseCoordinates: CoordinatePoint[]
  deviceIds: string[]
  generatorOptions: GeneratorOptions
  scenarioOptions: ScenarioOptions
  scenarioQueue: ScenarioQueueItem[]
}): {
  payload: CombinedExport
  scenarioNotes: string[]
} {
  const {
    geofences,
    geofenceRadiiMeters,
    baseCoordinates,
    deviceIds,
    generatorOptions,
    scenarioOptions,
    scenarioQueue,
  } = params

  const defaultScenario = applyScenarioPreset(baseCoordinates, geofences, geofenceRadiiMeters, scenarioOptions)
  const queue = scenarioQueue.filter((item) => item.enabled)

  const scenarioNotes: string[] = queue.length > 0 ? [] : defaultScenario.notes

  const devices: DeviceCoordinates[] = deviceIds.map((deviceId, idx) => {
    const basePerDevice = generatePerDeviceCoordinates(
      baseCoordinates,
      deviceId,
      idx,
      generatorOptions,
      geofences,
      geofenceRadiiMeters,
    )

    let current = [...basePerDevice]
    const baseline = [...basePerDevice]

    if (queue.length === 0) {
      current = generatePerDeviceCoordinates(
        defaultScenario.coordinates,
        deviceId,
        idx,
        { ...generatorOptions, applyPathOffset: false, reverseDirectionAlternate: false },
        geofences,
        geofenceRadiiMeters,
      )
    } else {
      queue.forEach((scenarioItem) => {
        const applies =
          scenarioItem.deviceScope === 'all'
            ? true
            : scenarioItem.deviceScope === 'selected_devices'
              ? scenarioItem.selectedDeviceIds.includes(deviceId)
              : Math.random() * 100 < Math.max(0, Math.min(100, scenarioItem.randomDevicePercent))

        if (!applies) return

        const repeats = Math.max(1, scenarioItem.repeatCount)
        for (let r = 0; r < repeats; r += 1) {
          const source = scenarioItem.applyMode === 'independent' ? baseline : current
          const applied = applyScenarioPreset(source, geofences, geofenceRadiiMeters, scenarioItem.options)
          if (scenarioItem.applyMode === 'independent') {
            current = [...current, ...applied.coordinates.slice(1)]
          } else {
            current = applied.coordinates
          }
          scenarioNotes.push(
            `${deviceId}: ${scenarioItem.name} (${scenarioItem.preset}) [${scenarioItem.applyMode}] repeat ${r + 1}/${repeats}`,
          )
        }
      })
    }

    current = insertRandomStops(current, generatorOptions)

    if (current.length > 0) {
      current[0] = { ...current[0], speed: 0 }
      current[current.length - 1] = { ...current[current.length - 1], speed: 0 }
    }

    return {
      deviceId,
      coordinates: current,
    }
  })

  return {
    payload: {
      geofenceRadiiMeters,
      geofences,
      devices,
    },
    scenarioNotes,
  }
}
