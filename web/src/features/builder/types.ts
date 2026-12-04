export type DensityMode = 'sparse' | 'normal' | 'dense'

export type BuilderTab = 'route' | 'geofences' | 'devices' | 'scenarios' | 'device_paths' | 'scenario_json_generator' | 'export'

export type MapAddMode = 'route' | 'geofence'
export type RouteGenerationMode = 'auto_road' | 'straight'

export type ScenarioPresetKey =
  | 'normal_route'
  | 'revisit'
  | 'unplanned_stop'
  | 'out_of_sequence'
  | 'incomplete_visit'
  | 'partial_completion'
  | 'return_to_start'
  | 'same_location_repeated'
  | 'long_stop'
  | 'pass_through_short_dwell'
  | 'reassignment_split'

export type ScenarioApplyMode = 'stacked' | 'independent'
export type ScenarioDeviceScope = 'all' | 'random_percent' | 'selected_devices'

export interface RoutePoint {
  id: string
  lat: number
  lng: number
  name: string
}

export interface Geofence {
  id: string
  name: string
  lat: number
  lng: number
}

export interface CoordinatePoint {
  lat: number
  lng: number
  duration: number
  name: string
  speed: number
}

export interface DeviceCoordinates {
  deviceId: string
  coordinates: CoordinatePoint[]
}

export interface CombinedExport {
  geofenceRadiiMeters: number[]
  geofences: Geofence[]
  devices: DeviceCoordinates[]
}

export interface GeneratorOptions {
  density: DensityMode
  defaultSpeed: number
  defaultDurationMs: number
  randomizeSpeed: boolean
  randomizeSpeedRange: number
  randomizeTiming: boolean
  randomizeTimingPct: number
  randomizeDwellAtGeofence: boolean
  randomizeDwellRangePct: number
  perDeviceStartOffsetMs: number
  applyPathOffset: boolean
  pathOffsetMeters: number
  reverseDirectionAlternate: boolean
  insertRandomStops: boolean
  randomStopCount: number
  randomStopMinMinutes: number
  randomStopMaxMinutes: number
}

export interface ScenarioOptions {
  preset: ScenarioPresetKey
  unplannedStopLocation: 'inside_geofence' | 'outside_geofence'
  unplannedStopDurationMinutes: number
  longStopMinutes: number
  shortDwellSeconds: number
  revisitCount: number
  randomizePlacement: boolean
}

export interface ScenarioQueueItem {
  id: string
  name: string
  enabled: boolean
  preset: ScenarioPresetKey
  applyMode: ScenarioApplyMode
  deviceScope: ScenarioDeviceScope
  randomDevicePercent: number
  selectedDeviceIds: string[]
  repeatCount: number
  options: ScenarioOptions
}

export interface ValidationIssue {
  type: 'error' | 'warning'
  message: string
}

export interface ImportSummary {
  sourceFormat: 'combined' | 'single-device'
  devices: number
  geofences: number
  routePointsRecovered: number
}

export type StopLabel = string

export type ScenarioJsonType =
  | 'planned_normal'
  | 'short_stop'
  | 'unplanned_stop'
  | 'incomplete_with_repeat'
  | 'out_of_sequence'
  | 'same_location_multiple'
  | 'multi_activity_same_location'
  | 'revisit'
  | 'return_early'
  | 'full_return'
  | 'soft_start'
  | 'reassignment_split'

export type StopMarkerType = 'normal' | 'short_stop' | 'revisit' | 'unplanned' | 'repeated' | 'return_point' | 'split_point'

export interface ScenarioStopConfig {
  markerType: StopMarkerType
  durationMs?: number
  speed?: number
}

export interface ScenarioJsonPreviewFile {
  id: string
  scenario: ScenarioJsonType
  fileName: string
  payload: CombinedExport
  plannedRoute: string[]
  generatedRoute: string[]
  insertedStops: string[]
  skippedStops: string[]
  repeatedStops: string[]
  shortStops: string[]
  notes: string[]
}

export interface ScenarioDeviceAssignment {
  applyAllDevices: boolean
  deviceIds: string[]
}

export interface SavedScenarioState {
  routePoints: RoutePoint[]
  geofences: Geofence[]
  geofenceRadiiMeters: number[]
  deviceIds: string[]
  generatorOptions: GeneratorOptions
  scenarioOptions: ScenarioOptions
  scenarioQueue: ScenarioQueueItem[]
  generatedCoordinates: CoordinatePoint[]
}

export interface SavedScenario {
  id: string
  name: string
  createdAt: string
  state: SavedScenarioState
  payload: CombinedExport | null
}
