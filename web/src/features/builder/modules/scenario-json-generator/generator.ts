import type {
  CombinedExport,
  CoordinatePoint,
  Geofence,
  RoutePoint,
  ScenarioDeviceAssignment,
  ScenarioJsonPreviewFile,
  ScenarioJsonType,
  ScenarioStopConfig,
  StopLabel,
} from '../../types'
import { applyOffsetMeters, haversineMeters } from '../../utils/geo'
import { fetchAutoRoadGeometry } from '../route-builder/autoRoad'

type RouteToken = StopLabel | 'PRE' | `X${string}`

interface ScenarioTemplate {
  fileSuffix: string
  route: RouteToken[]
  shortStops: StopLabel[]
  notes: string[]
}

interface UnplannedSettings {
  mode: 'inside' | 'outside' | 'both'
  repeatCount: number
  durationMs?: number
  speed?: number
}

interface StopProfile {
  duration: number
  speed: number
  marker: string
}

export interface ScenarioGeneratorInput {
  geofences: Geofence[]
  geofenceRadiiMeters: number[]
  labelGeofenceMap: Partial<Record<StopLabel, string>>
  plannedRoute: StopLabel[]
  selectedScenarios: ScenarioJsonType[]
  allDeviceIds: string[]
  scenarioDeviceAssignments: Partial<Record<ScenarioJsonType, ScenarioDeviceAssignment>>
  stopConfigByLabel: Record<StopLabel, ScenarioStopConfig>
  unplannedSettings: UnplannedSettings
  splitPointLabel: StopLabel
}

export interface MixedScenarioCombinedOutput {
  fileName: string
  payload: CombinedExport
  deviceScenarioMap: Array<{ deviceId: string; scenario: ScenarioJsonType }>
  warnings: string[]
}

export const SCENARIO_JSON_OPTIONS: Array<{ key: ScenarioJsonType; title: string; description: string; index: string }> = [
  { key: 'planned_normal', title: 'Planned normal route', description: 'Planned route with normal stop sequence.', index: '01' },
  { key: 'short_stop', title: 'Short stop / non-complete stop', description: 'One stop is brief and route continues.', index: '02' },
  { key: 'unplanned_stop', title: 'Unplanned stop', description: 'Inserts X stop inside/outside geofence with configurable dwell.', index: '03' },
  {
    key: 'incomplete_with_repeat',
    title: 'Incomplete stop with later repeat',
    description: 'Brief stop, continue route, then revisit that stop later.',
    index: '04',
  },
  { key: 'out_of_sequence', title: 'Out-of-sequence route', description: 'Visits stops in alternate order.', index: '05' },
  {
    key: 'same_location_multiple',
    title: 'Same location appearing multiple times',
    description: 'A location appears again in non-consecutive positions.',
    index: '06',
  },
  {
    key: 'multi_activity_same_location',
    title: 'Multi-activity same-location route',
    description: 'Same location appears repeatedly in sequence.',
    index: '07',
  },
  { key: 'revisit', title: 'Revisit scenario', description: 'Short stop then return to same location.', index: '08' },
  { key: 'return_early', title: 'Return early / partial route', description: 'Returns to start before all planned stops.', index: '09' },
  { key: 'full_return', title: 'Full route with return', description: 'Visits all planned stops and returns to first stop.', index: '10' },
  { key: 'soft_start', title: 'Soft start / pre-movement', description: 'Includes pre-movement before first stop.', index: '11' },
  { key: 'reassignment_split', title: 'Reassignment split', description: 'Splits route into part 1 and part 2 JSON outputs.', index: '12' },
]

const TRANSIT_PRESET = { durationMin: 800, durationMax: 1500, speedMin: 30, speedMax: 50 }
const REAL_STOP_PRESET = { durationMin: 30_000, durationMax: 120_000, speedMin: 0, speedMax: 5 }
const SHORT_STOP_PRESET = { durationMin: 1_000, durationMax: 5_000, speedMin: 5, speedMax: 15 }
const UNPLANNED_STOP_PRESET = { durationMin: 20_000, durationMax: 90_000, speedMin: 0, speedMax: 5 }
const ROAD_SAMPLE_STEP_METERS = 80

function randomNumber(min: number, max: number): number {
  if (max < min) return min
  return Math.random() * (max - min) + min
}

function randomInt(min: number, max: number): number {
  return Math.round(randomNumber(min, max))
}

function isUnplannedToken(token: RouteToken): boolean {
  return token.startsWith('X')
}

function unplannedTokens(settings: UnplannedSettings): RouteToken[] {
  const repeat = Math.max(1, settings.repeatCount || 1)
  const tokens: RouteToken[] = []
  if (settings.mode === 'both') {
    for (let i = 0; i < repeat; i += 1) {
      tokens.push(`XI_${i + 1}`)
      tokens.push(`XO_${i + 1}`)
    }
    return tokens
  }
  const prefix = settings.mode === 'outside' ? 'XO' : 'XI'
  for (let i = 0; i < repeat; i += 1) {
    tokens.push(`${prefix}_${i + 1}`)
  }
  return tokens
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function slugFromRoute(route: RouteToken[]): string {
  return route.map((token) => (token === 'PRE' ? 'pre' : token)).join('_')
}

function finalizeScenarioTemplates(
  scenario: ScenarioJsonType,
  templates: ScenarioTemplate[],
  plannedRoute: StopLabel[],
): ScenarioTemplate[] {
  const allowsPartialCoverage = scenario === 'short_stop' || scenario === 'return_early' || scenario === 'reassignment_split'
  if (allowsPartialCoverage) return templates

  const plannedUnique = plannedRoute.filter((label, index, array) => array.indexOf(label) === index)
  return templates.map((template) => {
    const present = new Set(template.route.filter((token): token is StopLabel => token !== 'PRE' && token !== 'X'))
    const missing = plannedUnique.filter((label) => !present.has(label))
    if (missing.length === 0) return template
    return {
      ...template,
      route: [...template.route, ...missing],
      notes: [...template.notes, `Coverage enforced: appended missing location(s) ${missing.join(', ')}.`],
    }
  })
}

export function labelFromIndex(index: number): StopLabel {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let value = index
  let label = ''
  while (value >= 0) {
    label = alphabet[value % 26] + label
    value = Math.floor(value / 26) - 1
  }
  return label
}

export function autoLabelsForGeofences(count: number): StopLabel[] {
  return Array.from({ length: Math.max(0, count) }).map((_, index) => labelFromIndex(index))
}

function buildScenarioTemplates(scenario: ScenarioJsonType, plannedRoute: StopLabel[], splitPointLabel: StopLabel): ScenarioTemplate[] {
  const first = plannedRoute[0]
  const second = plannedRoute[1] ?? first
  const midTarget = plannedRoute[1] ?? first

  switch (scenario) {
    case 'planned_normal':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'normal', route: [...plannedRoute], shortStops: [], notes: ['Planned route order applied.'] }], plannedRoute)
    case 'short_stop':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'short_stop', route: [...plannedRoute], shortStops: [second], notes: [`${second} is short dwell and route continues.`] }], plannedRoute)
    case 'unplanned_stop': {
      const insertIndex = Math.min(2, plannedRoute.length - 1)
      return finalizeScenarioTemplates(
        scenario,
        [{ fileSuffix: 'unplanned_stop', route: [...plannedRoute.slice(0, insertIndex), 'XI_1', ...plannedRoute.slice(insertIndex)], shortStops: [], notes: ['Unplanned stop X inserted in route.'] }],
        plannedRoute,
      )
    }
    case 'incomplete_with_repeat':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'incomplete_then_repeat', route: [...plannedRoute, midTarget], shortStops: [midTarget], notes: [`${midTarget} is short first visit and repeated later.`] }], plannedRoute)
    case 'out_of_sequence': {
      if (plannedRoute.length < 3) {
        return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'out_of_sequence', route: [...plannedRoute], shortStops: [], notes: ['Route too short for out-of-sequence randomization.'] }], plannedRoute)
      }

      const rest = plannedRoute.slice(1)
      let shuffled = shuffleArray(rest)
      const unchanged = shuffled.every((label, index) => label === rest[index])
      if (unchanged && rest.length > 1) {
        shuffled = [...rest.slice(1), rest[0]]
      }

      return finalizeScenarioTemplates(
        scenario,
        [{
          fileSuffix: 'out_of_sequence',
          route: [first, ...shuffled],
          shortStops: [],
          notes: ['Stops after first location are randomized into out-of-sequence order.'],
        }],
        plannedRoute,
      )
    }
    case 'same_location_multiple':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'same_location', route: [...plannedRoute.slice(0, 2), first, ...plannedRoute.slice(2)], shortStops: [], notes: [`${first} inserted again in route.`] }], plannedRoute)
    case 'multi_activity_same_location':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'multi_stop_same_location', route: [first, second, second, second, ...plannedRoute.slice(2)], shortStops: [], notes: [`${second} repeated consecutively.`] }], plannedRoute)
    case 'revisit':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'revisit', route: [...plannedRoute.slice(0, 2), second, ...plannedRoute.slice(2)], shortStops: [second], notes: [`${second} short stop followed by return visit.`] }], plannedRoute)
    case 'return_early': {
      const cut = Math.min(Math.max(2, Math.floor(plannedRoute.length * 0.65)), plannedRoute.length)
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'return_early', route: [...plannedRoute.slice(0, cut), first], shortStops: [], notes: ['Returns to first stop before full planned completion.'] }], plannedRoute)
    }
    case 'full_return': {
      const route = plannedRoute[plannedRoute.length - 1] === first ? [...plannedRoute] : [...plannedRoute, first]
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'full_return', route, shortStops: [], notes: ['Full route followed by return to start.'] }], plannedRoute)
    }
    case 'soft_start':
      return finalizeScenarioTemplates(scenario, [{ fileSuffix: 'soft_start', route: ['PRE', ...plannedRoute], shortStops: [], notes: ['Pre-movement inserted before first stop.'] }], plannedRoute)
    case 'reassignment_split': {
      const splitIndex = Math.max(1, plannedRoute.indexOf(splitPointLabel))
      const firstPart = plannedRoute.slice(0, splitIndex + 1)
      const secondPart = plannedRoute.slice(splitIndex)
      return finalizeScenarioTemplates(
        scenario,
        [
        { fileSuffix: 'reassign_part1', route: firstPart, shortStops: [], notes: [`Part 1 ends at ${plannedRoute[splitIndex]}.`] },
        { fileSuffix: 'reassign_part2', route: secondPart, shortStops: [], notes: [`Part 2 starts from ${plannedRoute[splitIndex]}.`] },
      ],
        plannedRoute,
      )
    }
    default:
      return []
  }
}

function findNearestGeofence(point: CoordinatePoint, geofences: Geofence[]): Geofence | null {
  if (geofences.length === 0) return null
  let best = geofences[0]
  let bestDistance = haversineMeters(point.lat, point.lng, best.lat, best.lng)
  for (let i = 1; i < geofences.length; i += 1) {
    const distance = haversineMeters(point.lat, point.lng, geofences[i].lat, geofences[i].lng)
    if (distance < bestDistance) {
      best = geofences[i]
      bestDistance = distance
    }
  }
  return best
}

function buildUnplannedPoint(
  anchor: CoordinatePoint,
  geofences: Geofence[],
  geofenceRadiiMeters: number[],
  insideGeofence: boolean,
  variationIndex: number,
): CoordinatePoint {
  const nearest = findNearestGeofence(anchor, geofences)
  const radius = geofenceRadiiMeters.includes(100) ? 100 : geofenceRadiiMeters[0] ?? 100
  if (nearest) {
    const north = (insideGeofence ? radius * 0.7 : radius + 120) + variationIndex * 14
    const east = (insideGeofence ? radius * 0.2 : radius + 80) - variationIndex * 11
    const shifted = applyOffsetMeters({ ...anchor, lat: nearest.lat, lng: nearest.lng }, north, east)
    return { ...shifted, name: 'X Unplanned Stop', duration: 0, speed: 0 }
  }
  return {
    ...applyOffsetMeters(
      anchor,
      (insideGeofence ? 40 : 220) + variationIndex * 10,
      (insideGeofence ? 30 : 180) - variationIndex * 8,
    ),
    name: 'X Unplanned Stop',
    duration: 0,
    speed: 0,
  }
}

function buildPreMovementPoint(firstStop: CoordinatePoint): CoordinatePoint {
  return { ...applyOffsetMeters(firstStop, -260, -180), name: 'Pre-Movement', duration: 0, speed: 0 }
}

function stopProfile(token: RouteToken, labelConfig: ScenarioStopConfig | undefined, isShortStop: boolean, unplannedSettings: UnplannedSettings): StopProfile {
  if (token === 'PRE') {
    return { duration: randomInt(TRANSIT_PRESET.durationMin, TRANSIT_PRESET.durationMax), speed: Number(randomNumber(20, 35).toFixed(2)), marker: '(Pre)' }
  }
  if (isUnplannedToken(token)) {
    const duration = unplannedSettings.durationMs && unplannedSettings.durationMs > 0 ? unplannedSettings.durationMs : randomInt(UNPLANNED_STOP_PRESET.durationMin, UNPLANNED_STOP_PRESET.durationMax)
    return { duration, speed: 0, marker: '(Unplanned)' }
  }

  const markerType = labelConfig?.markerType ?? 'normal'
  const short = isShortStop || markerType === 'short_stop'
  const preset = short ? SHORT_STOP_PRESET : REAL_STOP_PRESET
  const duration = labelConfig?.durationMs && labelConfig.durationMs > 0 ? labelConfig.durationMs : randomInt(preset.durationMin, preset.durationMax)
  const speed = typeof labelConfig?.speed === 'number' && labelConfig.speed >= 0 ? labelConfig.speed : Number(randomNumber(preset.speedMin, preset.speedMax).toFixed(2))
  return { duration, speed, marker: short ? '(Short)' : '(Stop)' }
}

function withStopProfile(point: CoordinatePoint, token: RouteToken, profile: StopProfile): CoordinatePoint {
  return { lat: point.lat, lng: point.lng, duration: profile.duration, speed: profile.speed, name: `${token} ${profile.marker}`.trim() }
}

function routePointFromCoordinate(point: CoordinatePoint, name: string): RoutePoint {
  return { id: crypto.randomUUID(), lat: point.lat, lng: point.lng, name }
}

function linearTransitFallback(from: CoordinatePoint, to: CoordinatePoint, fromLabel: string, toLabel: string): CoordinatePoint[] {
  const distance = haversineMeters(from.lat, from.lng, to.lat, to.lng)
  if (distance < 5) return []
  const steps = Math.max(1, Math.ceil(distance / ROAD_SAMPLE_STEP_METERS))
  const points: CoordinatePoint[] = []
  for (let i = 1; i < steps; i += 1) {
    const ratio = i / steps
    points.push({
      lat: from.lat + (to.lat - from.lat) * ratio,
      lng: from.lng + (to.lng - from.lng) * ratio,
      duration: randomInt(TRANSIT_PRESET.durationMin, TRANSIT_PRESET.durationMax),
      speed: Number(randomNumber(TRANSIT_PRESET.speedMin, TRANSIT_PRESET.speedMax).toFixed(2)),
      name: `Transit ${fromLabel}->${toLabel}`,
    })
  }
  return points
}

async function buildRoadTransit(from: CoordinatePoint, to: CoordinatePoint, fromLabel: string, toLabel: string): Promise<CoordinatePoint[]> {
  const distance = haversineMeters(from.lat, from.lng, to.lat, to.lng)
  if (distance < 5) return []
  try {
    const geometry = await fetchAutoRoadGeometry([routePointFromCoordinate(from, fromLabel), routePointFromCoordinate(to, toLabel)])
    if (geometry.length < 3) return linearTransitFallback(from, to, fromLabel, toLabel)
    return geometry.slice(1, -1).map(([lng, lat]) => ({
      lat,
      lng,
      duration: randomInt(TRANSIT_PRESET.durationMin, TRANSIT_PRESET.durationMax),
      speed: Number(randomNumber(TRANSIT_PRESET.speedMin, TRANSIT_PRESET.speedMax).toFixed(2)),
      name: `Transit ${fromLabel}->${toLabel}`,
    }))
  } catch {
    return linearTransitFallback(from, to, fromLabel, toLabel)
  }
}

function countByToken(route: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  route.forEach((token) => counts.set(token, (counts.get(token) ?? 0) + 1))
  return counts
}

function compareRouteDetails(plannedRoute: StopLabel[], generatedRoute: RouteToken[]) {
  const planned = countByToken(plannedRoute)
  const generated = countByToken(generatedRoute.filter((token) => token !== 'PRE' && !isUnplannedToken(token)))
  const keys = Array.from(new Set([...planned.keys(), ...generated.keys()]))
  const insertedStops: string[] = []
  const skippedStops: string[] = []
  const repeatedStops: string[] = []
  keys.forEach((key) => {
    const p = planned.get(key) ?? 0
    const g = generated.get(key) ?? 0
    if (g > p) insertedStops.push(key)
    if (p > g) skippedStops.push(key)
    if (g > 1) repeatedStops.push(key)
  })
  return { insertedStops, skippedStops, repeatedStops }
}

function uniqueMappedGeofences(labelGeofenceMap: Partial<Record<StopLabel, string>>, geofences: Geofence[]): Geofence[] {
  const ids = new Set(Object.values(labelGeofenceMap).filter(Boolean) as string[])
  return geofences.filter((geofence) => ids.has(geofence.id))
}

async function buildTemplateCoordinates(
  route: RouteToken[],
  shortStops: StopLabel[],
  labelCoordinates: Partial<Record<StopLabel, CoordinatePoint>>,
  plannedRoute: StopLabel[],
  mappedGeofences: Geofence[],
  geofenceRadiiMeters: number[],
  stopConfigByLabel: Record<StopLabel, ScenarioStopConfig>,
  unplannedSettings: UnplannedSettings,
): Promise<CoordinatePoint[]> {
  const expandedRoute =
    plannedRoute.length > 0 && route.some((token) => token === 'XI_1')
      ? (() => {
          const xTokens = unplannedTokens(unplannedSettings)
          const index = route.indexOf('XI_1')
          if (index < 0) return route
          return [...route.slice(0, index), ...xTokens, ...route.slice(index + 1)]
        })()
      : route

  const occurrence = new Map<StopLabel, number>()
  const coordinates: CoordinatePoint[] = []
  const cachedUnplanned = new Map<RouteToken, CoordinatePoint>()
  let previousPoint: CoordinatePoint | null = null
  let previousToken: RouteToken | null = null

  for (let index = 0; index < expandedRoute.length; index += 1) {
    const token = expandedRoute[index]
    let current: CoordinatePoint
    if (token === 'PRE') {
      const firstLabel = expandedRoute.find((item): item is StopLabel => item !== 'PRE' && !isUnplannedToken(item))
      const firstPoint = firstLabel ? labelCoordinates[firstLabel] : undefined
      current = firstPoint ? buildPreMovementPoint(firstPoint) : { lat: 0, lng: 0, duration: 0, speed: 0, name: 'Pre-Movement' }
    } else if (isUnplannedToken(token)) {
      if (!cachedUnplanned.has(token)) {
        const previous = coordinates[coordinates.length - 1] ?? labelCoordinates[plannedRoute[0]]!
        const outside = token.startsWith('XO_')
        const variationIndex = Math.max(0, Number(token.split('_')[1] ?? '1') - 1)
        cachedUnplanned.set(
          token,
          buildUnplannedPoint(previous, mappedGeofences, geofenceRadiiMeters, !outside, variationIndex),
        )
      }
      current = { ...(cachedUnplanned.get(token) as CoordinatePoint) }
    } else {
      current = { ...(labelCoordinates[token] as CoordinatePoint) }
    }

    if (previousPoint && previousToken) {
      coordinates.push(...(await buildRoadTransit(previousPoint, current, previousToken, token)))
    }

    const occurrenceCount = isUnplannedToken(token) || token === 'PRE' ? 1 : (occurrence.get(token) ?? 0) + 1
    if (!isUnplannedToken(token) && token !== 'PRE') occurrence.set(token, occurrenceCount)
    const isShortStop = !isUnplannedToken(token) && token !== 'PRE' && shortStops.includes(token) && occurrenceCount === 1
    const profile = stopProfile(
      token,
      isUnplannedToken(token) || token === 'PRE' ? undefined : stopConfigByLabel[token],
      isShortStop,
      unplannedSettings,
    )
    const stopPoint = withStopProfile(current, token, profile)
    coordinates.push(stopPoint)
    previousPoint = stopPoint
    previousToken = token
  }

  if (coordinates.length > 0) {
    coordinates[0] = { ...coordinates[0], speed: 0 }
    coordinates[coordinates.length - 1] = { ...coordinates[coordinates.length - 1], speed: 0 }
  }

  return coordinates
}

export async function generateScenarioJsonFiles(input: ScenarioGeneratorInput): Promise<{ files: ScenarioJsonPreviewFile[]; errors: string[] }> {
  const {
    geofences,
    geofenceRadiiMeters,
    labelGeofenceMap,
    plannedRoute,
    selectedScenarios,
    allDeviceIds,
    scenarioDeviceAssignments,
    stopConfigByLabel,
    unplannedSettings,
    splitPointLabel,
  } = input

  const errors: string[] = []
  if (plannedRoute.length < 2) errors.push('Planned route must include at least 2 labels.')
  if (selectedScenarios.length === 0) errors.push('Select at least one scenario.')
  if (allDeviceIds.length === 0) errors.push('Select at least one device.')

  const labelCoordinates: Partial<Record<StopLabel, CoordinatePoint>> = {}
  Object.keys(labelGeofenceMap).forEach((label) => {
    const geofence = geofences.find((item) => item.id === labelGeofenceMap[label])
    if (geofence) labelCoordinates[label] = { lat: geofence.lat, lng: geofence.lng, duration: 0, speed: 0, name: label }
  })

  const missingLabels = Array.from(new Set(plannedRoute.filter((label) => !labelCoordinates[label])))
  if (missingLabels.length > 0) errors.push(`Missing geofence mapping for label(s): ${missingLabels.join(', ')}`)
  if (errors.length > 0) return { files: [], errors }

  const mappedGeofences = uniqueMappedGeofences(labelGeofenceMap, geofences)
  const baselineCoordinates = await buildTemplateCoordinates(
    plannedRoute,
    [],
    labelCoordinates,
    plannedRoute,
    mappedGeofences,
    geofenceRadiiMeters,
    stopConfigByLabel,
    unplannedSettings,
  )
  const tasks = selectedScenarios.flatMap((scenarioKey) => {
    const scenarioInfo = SCENARIO_JSON_OPTIONS.find((item) => item.key === scenarioKey)
    const templates = buildScenarioTemplates(scenarioKey, plannedRoute, splitPointLabel)
    const assignment = scenarioDeviceAssignments[scenarioKey]
    const targetDeviceIds =
      assignment?.applyAllDevices === false
        ? allDeviceIds.filter((deviceId) => assignment.deviceIds.includes(deviceId))
        : allDeviceIds

    if (targetDeviceIds.length === 0) {
      errors.push(`Scenario "${scenarioInfo?.title ?? scenarioKey}" has no assigned devices.`)
      return []
    }

    return templates.map(async (template) => {
      const coordinates = await buildTemplateCoordinates(
        template.route,
        template.shortStops,
        labelCoordinates,
        plannedRoute,
        mappedGeofences,
        geofenceRadiiMeters,
        stopConfigByLabel,
        unplannedSettings,
      )
      const generatedRouteDisplay = template.route.map((token) => (token === 'PRE' ? 'pre-movement' : token))
      const compare = compareRouteDetails(plannedRoute, template.route)
      const payload: CombinedExport = {
        geofenceRadiiMeters: geofenceRadiiMeters.length > 0 ? geofenceRadiiMeters : [100, 150],
        geofences: mappedGeofences,
        devices: allDeviceIds.map((deviceId) => ({
          deviceId,
          coordinates: (targetDeviceIds.includes(deviceId) ? coordinates : baselineCoordinates).map((point) => ({ ...point })),
        })),
      }
      return {
        id: crypto.randomUUID(),
        scenario: scenarioKey,
        fileName: `${scenarioInfo?.index ?? '00'}_${template.fileSuffix}_${slugFromRoute(template.route)}.json`,
        payload,
        plannedRoute: [...plannedRoute],
        generatedRoute: generatedRouteDisplay,
        insertedStops: compare.insertedStops,
        skippedStops: compare.skippedStops,
        repeatedStops: compare.repeatedStops,
        shortStops: [...template.shortStops],
        notes: [
          ...template.notes,
          `Scenario: ${scenarioInfo?.title ?? scenarioKey}`,
          `Scenario applied devices: ${targetDeviceIds.join(', ')}`,
          `Unchanged devices kept planned route: ${allDeviceIds.filter((id) => !targetDeviceIds.includes(id)).length}`,
          'Movement generated via road paths when available.',
        ],
      } as ScenarioJsonPreviewFile
    })
  })

  const files = await Promise.all(tasks)
  files.sort((a, b) => a.fileName.localeCompare(b.fileName))
  return { files, errors }
}

function scenarioAppliesToDevice(
  assignment: ScenarioDeviceAssignment | undefined,
  deviceId: string,
): boolean {
  if (!assignment) return false
  if (assignment.applyAllDevices) return true
  return assignment.deviceIds.includes(deviceId)
}

function timestampForFileName() {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

export async function generateMixedScenarioCombinedJson(
  input: ScenarioGeneratorInput,
): Promise<{ output: MixedScenarioCombinedOutput | null; errors: string[] }> {
  const {
    geofences,
    geofenceRadiiMeters,
    labelGeofenceMap,
    plannedRoute,
    selectedScenarios,
    allDeviceIds,
    scenarioDeviceAssignments,
    stopConfigByLabel,
    unplannedSettings,
    splitPointLabel,
  } = input

  const errors: string[] = []
  if (plannedRoute.length < 2) errors.push('Planned route must include at least 2 labels.')
  if (allDeviceIds.length === 0) errors.push('Select at least one device.')
  if (selectedScenarios.length === 0) errors.push('Select at least one scenario.')

  const labelCoordinates: Partial<Record<StopLabel, CoordinatePoint>> = {}
  Object.keys(labelGeofenceMap).forEach((label) => {
    const geofence = geofences.find((item) => item.id === labelGeofenceMap[label])
    if (geofence) {
      labelCoordinates[label] = {
        lat: geofence.lat,
        lng: geofence.lng,
        duration: 0,
        speed: 0,
        name: label,
      }
    }
  })

  const missingLabels = Array.from(new Set(plannedRoute.filter((label) => !labelCoordinates[label])))
  if (missingLabels.length > 0) {
    errors.push(`Missing geofence mapping for label(s): ${missingLabels.join(', ')}`)
  }
  if (errors.length > 0) return { output: null, errors }

  const mappedGeofences = uniqueMappedGeofences(labelGeofenceMap, geofences)
  const warnings: string[] = []
  const scenarioCoordinates = new Map<ScenarioJsonType, CoordinatePoint[]>()

  const baselineCoordinates = await buildTemplateCoordinates(
    plannedRoute,
    [],
    labelCoordinates,
    plannedRoute,
    mappedGeofences,
    geofenceRadiiMeters,
    stopConfigByLabel,
    unplannedSettings,
  )
  scenarioCoordinates.set('planned_normal', baselineCoordinates)

  async function getScenarioCoordinates(scenario: ScenarioJsonType): Promise<CoordinatePoint[]> {
    if (scenarioCoordinates.has(scenario)) return scenarioCoordinates.get(scenario)!
    const templates = buildScenarioTemplates(scenario, plannedRoute, splitPointLabel)
    if (templates.length === 0) {
      scenarioCoordinates.set(scenario, baselineCoordinates)
      return baselineCoordinates
    }

    let combinedRoute = [...templates[0].route]
    const combinedShortStops = [...templates[0].shortStops]
    if (templates.length > 1) {
      for (let i = 1; i < templates.length; i += 1) {
        const part = templates[i]
        const overlapStart =
          combinedRoute.length > 0 && part.route.length > 0 && combinedRoute[combinedRoute.length - 1] === part.route[0] ? 1 : 0
        combinedRoute = [...combinedRoute, ...part.route.slice(overlapStart)]
        combinedShortStops.push(...part.shortStops)
      }
      warnings.push(`Scenario "${scenario}" has multiple outputs; mixed export merged all parts into one continuous route.`)
    }

    const coords = await buildTemplateCoordinates(
      combinedRoute,
      combinedShortStops,
      labelCoordinates,
      plannedRoute,
      mappedGeofences,
      geofenceRadiiMeters,
      stopConfigByLabel,
      unplannedSettings,
    )
    scenarioCoordinates.set(scenario, coords)
    return coords
  }

  const deviceScenarioMap: Array<{ deviceId: string; scenario: ScenarioJsonType }> = []
  const devices = await Promise.all(
    allDeviceIds.map(async (deviceId) => {
      const assignedScenarios = selectedScenarios.filter((scenarioKey) =>
        scenarioAppliesToDevice(scenarioDeviceAssignments[scenarioKey], deviceId),
      )
      if (assignedScenarios.length > 1) {
        warnings.push(
          `${deviceId} assigned to multiple scenarios (${assignedScenarios.join(', ')}); using first in selection order (${assignedScenarios[0]}).`,
        )
      }
      const chosenScenario = assignedScenarios[0] ?? 'planned_normal'
      const coordinates = await getScenarioCoordinates(chosenScenario)
      deviceScenarioMap.push({ deviceId, scenario: chosenScenario })
      return {
        deviceId,
        coordinates: coordinates.map((point) => ({ ...point })),
      }
    }),
  )

  const payload: CombinedExport = {
    geofenceRadiiMeters: geofenceRadiiMeters.length > 0 ? geofenceRadiiMeters : [100, 150],
    geofences: mappedGeofences,
    devices,
  }

  return {
    output: {
      fileName: `mixed_scenarios_all_devices_${timestampForFileName()}.json`,
      payload,
      deviceScenarioMap,
      warnings: Array.from(new Set(warnings)),
    },
    errors,
  }
}

export function parsePlannedRouteInput(input: string, allowedLabels: StopLabel[]): StopLabel[] {
  const allowed = new Set(allowedLabels.map((label) => label.toUpperCase()))
  return input
    .split(/[\s,>-]+/)
    .map((item) => item.trim().toUpperCase())
    .filter((item): item is StopLabel => allowed.has(item))
}

export function routeString(route: string[]): string {
  return route.filter((token) => token !== 'PRE').join(' → ')
}
