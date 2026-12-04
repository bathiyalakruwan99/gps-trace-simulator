import type { CoordinatePoint, Geofence, ScenarioOptions, ScenarioPresetKey } from '../../types'
import { applyOffsetMeters, haversineMeters, nearestPointIndex, pointInsideAnyGeofence } from '../../utils/geo'

export interface ScenarioResult {
  coordinates: CoordinatePoint[]
  notes: string[]
}

export interface ScenarioPresetDefinition {
  key: ScenarioPresetKey
  title: string
  description: string
}

export const SCENARIO_PRESETS: ScenarioPresetDefinition[] = [
  { key: 'normal_route', title: 'Normal Route', description: 'Base route without special manipulations.' },
  { key: 'revisit', title: 'Revisit', description: 'Revisit middle stop one or more times before completion.' },
  {
    key: 'unplanned_stop',
    title: 'Unplanned Stop',
    description: 'Inject stop inside or outside geofences. Duration is enforced to be more than 7 minutes.',
  },
  { key: 'out_of_sequence', title: 'Out-of-Sequence', description: 'Swap mid segments to simulate wrong sequence.' },
  { key: 'incomplete_visit', title: 'Incomplete Visit', description: 'Skip one middle location and continue to later locations.' },
  { key: 'partial_completion', title: 'Partial Completion', description: 'Complete partial route and stop early.' },
  { key: 'return_to_start', title: 'Return to Start', description: 'Finish route and append return path to origin.' },
  {
    key: 'same_location_repeated',
    title: 'Same Location Repeated',
    description: 'Repeat same location multiple times with varying dwell.',
  },
  { key: 'long_stop', title: 'Long Stop', description: 'Insert long dwell stop around middle geofence.' },
  {
    key: 'pass_through_short_dwell',
    title: 'Pass-through',
    description: 'Slightly cross 100m geofence boundary and return quickly with short dwell.',
  },
  {
    key: 'reassignment_split',
    title: 'Reassignment Split',
    description: 'Split route stream into reassignment branch and merge back.',
  },
]

function clone(points: CoordinatePoint[]): CoordinatePoint[] {
  return points.map((point) => ({ ...point }))
}

function withDwell(point: CoordinatePoint, duration: number, nameSuffix: string): CoordinatePoint {
  return { ...point, duration, name: `${point.name} ${nameSuffix}` }
}

function pickIndex(length: number, fallbackRatio: number, randomize: boolean): number {
  if (length <= 2) return 1
  if (randomize) {
    const min = Math.max(1, Math.floor(length * 0.2))
    const max = Math.max(min + 1, Math.floor(length * 0.85))
    return Math.min(length - 1, Math.max(1, Math.floor(Math.random() * (max - min + 1)) + min))
  }
  return Math.max(1, Math.floor(length * fallbackRatio))
}

function pickMiddleIndex(length: number, randomize: boolean, fallbackRatio = 0.5): number {
  if (length <= 2) return 1
  if (randomize) {
    const min = Math.max(1, Math.floor(length * 0.35))
    const max = Math.max(min + 1, Math.floor(length * 0.7))
    return Math.min(length - 2, Math.max(1, Math.floor(Math.random() * (max - min + 1)) + min))
  }
  return Math.max(1, Math.min(length - 2, Math.floor(length * fallbackRatio)))
}

function buildPassThroughPoint(
  geofence: Geofence,
  anchor: CoordinatePoint,
  distanceMeters: number,
  label: string,
  duration: number,
): CoordinatePoint {
  const cosLat = Math.cos((geofence.lat * Math.PI) / 180) || 1
  const north = (anchor.lat - geofence.lat) * 111320
  const east = (anchor.lng - geofence.lng) * 111320 * cosLat
  const vectorMagnitude = Math.hypot(north, east)
  const unitNorth = vectorMagnitude > 0.01 ? north / vectorMagnitude : 1
  const unitEast = vectorMagnitude > 0.01 ? east / vectorMagnitude : 0
  const centerBase: CoordinatePoint = {
    ...anchor,
    lat: geofence.lat,
    lng: geofence.lng,
  }
  const shifted = applyOffsetMeters(centerBase, unitNorth * distanceMeters, unitEast * distanceMeters)
  return {
    ...shifted,
    name: `${geofence.name} ${label}`,
    duration,
  }
}

export function applyScenarioPreset(
  baseCoordinates: CoordinatePoint[],
  geofences: Geofence[],
  geofenceRadiiMeters: number[],
  options: ScenarioOptions,
): ScenarioResult {
  if (baseCoordinates.length === 0) {
    return { coordinates: [], notes: ['No coordinates available to apply scenario.'] }
  }

  const coordinates = clone(baseCoordinates)
  const notes: string[] = [`Scenario selected: ${options.preset}`]
  const majorRadius = geofenceRadiiMeters[0] ?? 100

  switch (options.preset) {
    case 'normal_route':
      notes.push('No scenario transformation applied.')
      return { coordinates, notes }

    case 'revisit': {
      const repeatCount = Math.max(1, options.revisitCount)
      const midIndex = pickMiddleIndex(coordinates.length, options.randomizePlacement, 0.5)
      const loopSpan = Math.max(6, Math.floor(coordinates.length * 0.08))
      const start = Math.max(1, midIndex - loopSpan)
      const end = Math.min(coordinates.length - 2, midIndex + loopSpan)

      let transformed = [...coordinates]
      for (let i = 0; i < repeatCount; i += 1) {
        const approach = transformed.slice(0, end + 1)
        const backtrack = transformed
          .slice(start, end)
          .reverse()
          .map((point) => ({ ...point, name: `${point.name} (Revisit Backtrack)` }))
        const forwardAgain = transformed
          .slice(start + 1, end + 1)
          .map((point) => ({ ...point, name: `${point.name} (Revisit Return)` }))
        const tail = transformed.slice(end + 1)
        transformed = [...approach, ...backtrack, ...forwardAgain, ...tail]
      }

      notes.push(
        `Revisit applied in middle of run with ${repeatCount} cycle(s), following the same actual traversed path and still completing all locations.`,
      )
      return { coordinates: transformed, notes }
    }

    case 'unplanned_stop': {
      const durationMs = Math.max(8 * 60_000, options.unplannedStopDurationMinutes * 60_000)
      const pivot = coordinates[pickIndex(coordinates.length, 0.6, options.randomizePlacement)]
      let unplannedPoint = { ...pivot }

      if (options.unplannedStopLocation === 'outside_geofence' && geofences.length > 0) {
        unplannedPoint = {
          ...unplannedPoint,
          lat: unplannedPoint.lat + 0.0045,
          lng: unplannedPoint.lng + 0.0045,
          name: 'Unplanned Stop Outside Geofence',
        }
      } else {
        const geofence = geofences[0]
        if (geofence) {
          unplannedPoint = {
            ...unplannedPoint,
            lat: geofence.lat,
            lng: geofence.lng,
            name: 'Unplanned Stop Inside Geofence',
          }
        }
      }

      const insertIndex = pickIndex(coordinates.length, 0.65, options.randomizePlacement)
      coordinates.splice(insertIndex, 0, withDwell(unplannedPoint, durationMs, '(Unplanned)'))
      notes.push(
        `Inserted unplanned stop (${options.unplannedStopLocation}) with ${(durationMs / 60_000).toFixed(1)} min dwell (>= 7 min).`,
      )
      break
    }

    case 'out_of_sequence': {
      const firstIdx = pickMiddleIndex(coordinates.length, options.randomizePlacement, 0.4)
      const secondIdx = pickMiddleIndex(coordinates.length, options.randomizePlacement, 0.7)
      const start = Math.min(firstIdx, secondIdx)
      const end = Math.max(firstIdx, secondIdx)

      const before = coordinates.slice(0, start + 1)
      const fastForward = coordinates
        .slice(start + 1, end + 1)
        .map((point) => ({ ...point, name: `${point.name} (Out-of-Seq Ahead)` }))
      const backtrack = coordinates
        .slice(start, end)
        .reverse()
        .map((point) => ({ ...point, name: `${point.name} (Out-of-Seq Backtrack)` }))
      const resume = coordinates
        .slice(start + 1)
        .map((point) => ({ ...point, name: `${point.name} (Out-of-Seq Resume)` }))

      const transformed = [...before, ...fastForward, ...backtrack, ...resume]
      notes.push(
        'Out-of-sequence applied in middle of run via forward segment + backtrack + resume, using actual path only and completing all locations.',
      )
      return { coordinates: transformed, notes }
    }

    case 'incomplete_visit': {
      if (coordinates.length < 4) {
        notes.push('Not enough points to skip a location. Base route returned.')
        return { coordinates, notes }
      }

      const candidateGeofences = geofences.length > 2 ? geofences.slice(1, -1) : geofences
      const targetGeofence =
        candidateGeofences.length > 0
          ? options.randomizePlacement
            ? candidateGeofences[Math.floor(Math.random() * candidateGeofences.length)]
            : candidateGeofences[Math.floor(candidateGeofences.length / 2)]
          : null

      if (targetGeofence) {
        const insideIndices: number[] = []
        coordinates.forEach((point, index) => {
          const distance = haversineMeters(point.lat, point.lng, targetGeofence.lat, targetGeofence.lng)
          if (distance <= majorRadius) insideIndices.push(index)
        })

        if (insideIndices.length > 0) {
          const ranges: Array<{ start: number; end: number }> = []
          let start = insideIndices[0]
          let end = insideIndices[0]
          for (let i = 1; i < insideIndices.length; i += 1) {
            if (insideIndices[i] === end + 1) {
              end = insideIndices[i]
            } else {
              ranges.push({ start, end })
              start = insideIndices[i]
              end = insideIndices[i]
            }
          }
          ranges.push({ start, end })

          const longest = ranges.reduce((best, current) =>
            current.end - current.start > best.end - best.start ? current : best,
          )
          const safeStart = Math.max(1, longest.start)
          const safeEnd = Math.min(coordinates.length - 2, longest.end)
          const transformed = [...coordinates.slice(0, safeStart), ...coordinates.slice(safeEnd + 1)]

          if (transformed.length >= 2) {
            notes.push(
              `Skipped location "${targetGeofence.name}" by removing ${safeEnd - safeStart + 1} point(s) inside ${majorRadius}m geofence and continued to next locations.`,
            )
            return { coordinates: transformed, notes }
          }
        }

        const nearIndex = nearestPointIndex(coordinates, targetGeofence.lat, targetGeofence.lng)
        const span = Math.max(2, Math.floor(coordinates.length * 0.04))
        const safeStart = Math.max(1, nearIndex - span)
        const safeEnd = Math.min(coordinates.length - 2, nearIndex + span)
        const transformed = [...coordinates.slice(0, safeStart), ...coordinates.slice(safeEnd + 1)]

        if (transformed.length >= 2) {
          notes.push(
            `Skipped location "${targetGeofence.name}" (no dense in-geofence block found) by bypassing ${safeEnd - safeStart + 1} nearby point(s), then continued trip.`,
          )
          return { coordinates: transformed, notes }
        }
      }

      const pivot = pickMiddleIndex(coordinates.length, options.randomizePlacement, 0.5)
      const span = Math.max(2, Math.floor(coordinates.length * 0.05))
      const safeStart = Math.max(1, pivot - span)
      const safeEnd = Math.min(coordinates.length - 2, pivot + span)
      const transformed = [...coordinates.slice(0, safeStart), ...coordinates.slice(safeEnd + 1)]

      notes.push(
        `Skipped one middle location block (${safeEnd - safeStart + 1} point(s)) and continued to later locations without ending trip early.`,
      )
      return { coordinates: transformed.length >= 2 ? transformed : coordinates, notes }
    }

    case 'partial_completion': {
      const cutoff = Math.max(2, Math.floor(coordinates.length * 0.55))
      notes.push(`Trimmed route to partial completion at 55% (${cutoff}/${coordinates.length}).`)
      return { coordinates: coordinates.slice(0, cutoff), notes }
    }

    case 'return_to_start': {
      const reverseSource = coordinates.slice(0, -1).reverse()
      const reverseBack = reverseSource.map((point, idx) =>
        idx === reverseSource.length - 1
          ? withDwell(point, point.duration, 'Return Start')
          : withDwell(point, point.duration, 'Return'),
      )
      const merged = [...coordinates, ...reverseBack]
      notes.push('Return-to-start added after final location, following the exact reverse of travelled path (no jumps).')
      return { coordinates: merged, notes }
    }

    case 'same_location_repeated': {
      const idx = pickMiddleIndex(coordinates.length, options.randomizePlacement, 0.5)
      const repeated = coordinates[idx]
      const inserts = [
        withDwell(repeated, 70_000, '(Repeat-1)'),
        withDwell(repeated, 120_000, '(Repeat-2)'),
        withDwell(repeated, 180_000, '(Repeat-3)'),
      ]
      coordinates.splice(idx + 1, 0, ...inserts)
      notes.push('Inserted repeated same-location events at middle of run with dwell only (no path jump).')
      break
    }

    case 'long_stop': {
      const geofence = geofences[Math.floor(geofences.length / 2)]
      const target = geofence
        ? { ...coordinates[nearestPointIndex(coordinates, geofence.lat, geofence.lng)], lat: geofence.lat, lng: geofence.lng }
        : coordinates[Math.floor(coordinates.length / 2)]
      const durationMs = Math.max(10 * 60_000, options.longStopMinutes * 60_000)
      coordinates.splice(pickIndex(coordinates.length, 0.5, options.randomizePlacement), 0, withDwell(target, durationMs, '(Long Stop)'))
      notes.push(`Inserted long stop event for ${(durationMs / 60_000).toFixed(1)} minutes.`)
      break
    }

    case 'pass_through_short_dwell': {
      const shortDuration = Math.max(5_000, options.shortDwellSeconds * 1_000)
      const passRadius = geofenceRadiiMeters.includes(100) ? 100 : majorRadius
      if (geofences.length === 0 || coordinates.length < 3) {
        coordinates.forEach((point) => {
          if (pointInsideAnyGeofence(point, geofences, passRadius)) {
            point.duration = shortDuration
            point.name = `${point.name} (Pass-through)`
          }
        })
        notes.push(`Applied short dwell (${Math.round(shortDuration / 1000)}s) for points near geofences.`)
        break
      }

      const candidates = geofences.map((geofence) => {
        const nearestIndex = nearestPointIndex(coordinates, geofence.lat, geofence.lng)
        const nearestPoint = coordinates[nearestIndex]
        const distance = haversineMeters(nearestPoint.lat, nearestPoint.lng, geofence.lat, geofence.lng)
        return { geofence, nearestIndex, nearestPoint, distance }
      })
      const reachableCandidates = candidates.filter((candidate) => candidate.distance <= passRadius * 2)
      const pool = reachableCandidates.length > 0 ? reachableCandidates : candidates
      const target =
        options.randomizePlacement && pool.length > 1
          ? pool[Math.floor(Math.random() * pool.length)]
          : pool.reduce((best, current) => (current.distance < best.distance ? current : best))

      if (!target || target.nearestIndex < 0) {
        notes.push('Pass-through skipped: no valid route point found near geofence.')
        break
      }

      const insertAt = Math.max(0, Math.min(coordinates.length - 1, target.nearestIndex))
      const anchor = coordinates[insertAt]
      const anchorDistance = haversineMeters(anchor.lat, anchor.lng, target.geofence.lat, target.geofence.lng)

      const inside = buildPassThroughPoint(target.geofence, anchor, Math.max(1, passRadius - 4), '(Pass-through In)', shortDuration)
      const outside = buildPassThroughPoint(target.geofence, anchor, passRadius + 8, '(Pass-through Out)', shortDuration)
      const returnInside = buildPassThroughPoint(
        target.geofence,
        anchor,
        Math.max(1, passRadius - 3),
        '(Pass-through Return)',
        shortDuration,
      )

      const excursion =
        anchorDistance > passRadius
          ? [inside, outside]
          : [outside, returnInside]

      coordinates.splice(insertAt + 1, 0, ...excursion)
      notes.push(
        `Applied pass-through at "${target.geofence.name}" with slight ${passRadius}m boundary cross-and-return using ${Math.round(shortDuration / 1000)}s dwell.`,
      )
      break
    }

    case 'reassignment_split': {
      const splitIdx = pickIndex(coordinates.length, 0.45, options.randomizePlacement)
      const branchStart = coordinates[splitIdx]
      const branchMid: CoordinatePoint = {
        ...branchStart,
        lat: branchStart.lat + 0.0018,
        lng: branchStart.lng - 0.0015,
        name: 'Reassignment Branch',
        duration: 90_000,
      }
      const branchReturn: CoordinatePoint = {
        ...branchStart,
        name: 'Reassignment Merge',
        duration: 75_000,
      }
      coordinates.splice(splitIdx + 1, 0, branchMid, branchReturn)
      notes.push('Inserted reassignment split branch and merged back to main route.')
      break
    }

    default:
      notes.push('Unknown scenario selection. Base route returned.')
      break
  }

  return { coordinates, notes }
}
