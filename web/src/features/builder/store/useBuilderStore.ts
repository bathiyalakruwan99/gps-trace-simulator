import { create } from 'zustand'
import type {
  BuilderTab,
  CombinedExport,
  CoordinatePoint,
  DensityMode,
  GeneratorOptions,
  Geofence,
  MapAddMode,
  RouteGenerationMode,
  RoutePoint,
  SavedScenario,
  ScenarioQueueItem,
  ScenarioOptions,
  ScenarioPresetKey,
  ValidationIssue,
} from '../types'
import { interpolateFromLineGeometry, interpolateRoute, midpoint } from '../utils/geo'
import { buildCombinedPayload } from '../modules/json-transformer/generator'
import { parseVehicleIds, suggestRoutePointsFromCoordinates } from '../modules/import-export/io'
import { loadSavedScenarios, persistSavedScenarios } from '../modules/import-export/library'
import { validateCombinedPayload } from '../modules/validation/schema'
import { fetchAutoRoadGeometry } from '../modules/route-builder/autoRoad'

interface BuilderState {
  activeTab: BuilderTab
  mapAddMode: MapAddMode
  routeGenerationMode: RouteGenerationMode
  isGeneratingRoute: boolean
  routePoints: RoutePoint[]
  generatedCoordinates: CoordinatePoint[]
  geofences: Geofence[]
  geofenceRadiiMeters: number[]
  deviceIds: string[]
  vehicleInputText: string
  routeSearchQuery: string
  geofenceSearchQuery: string
  scenarioDescription: string[]
  scenarioQueue: ScenarioQueueItem[]
  selectedPathDeviceIds: string[]
  validationIssues: ValidationIssue[]
  logs: string[]
  previewPretty: boolean
  generatedPayload: CombinedExport | null
  generatorOptions: GeneratorOptions
  scenarioOptions: ScenarioOptions
  includeGeofencesInDeviceExports: boolean
  savedScenarios: SavedScenario[]

  setActiveTab: (tab: BuilderTab) => void
  setMapAddMode: (mode: MapAddMode) => void
  setRouteGenerationMode: (mode: RouteGenerationMode) => void
  addLog: (message: string) => void
  addRoutePoint: (point: Omit<RoutePoint, 'id'>) => void
  updateRoutePoint: (id: string, patch: Partial<RoutePoint>) => void
  removeRoutePoint: (id: string) => void
  moveRoutePoint: (fromIndex: number, toIndex: number) => void
  insertMidpointAfter: (index: number) => void
  clearRoutePoints: () => void
  setRoutePoints: (points: RoutePoint[]) => void
  setGeneratedCoordinates: (coords: CoordinatePoint[]) => void
  generateInterpolatedRoute: () => Promise<void>

  addGeofence: (geofence: Omit<Geofence, 'id'> & { id?: string }) => void
  updateGeofence: (id: string, patch: Partial<Geofence>) => void
  removeGeofence: (id: string) => void
  setGeofenceRadiiMeters: (radii: number[]) => void
  setGeofences: (geofences: Geofence[]) => void

  setVehicleInputText: (text: string) => void
  parseVehicleTextToList: () => void
  addDeviceIdsByRange: (prefix: string, start: number, end: number, pad: number) => void
  removeDeviceId: (deviceId: string) => void
  setDeviceIds: (ids: string[]) => void

  setGeneratorOptions: (patch: Partial<GeneratorOptions>) => void
  setScenarioOptions: (patch: Partial<ScenarioOptions>) => void
  setScenarioPreset: (preset: ScenarioPresetKey) => void
  addScenarioToQueue: () => void
  updateScenarioQueueItem: (id: string, patch: Partial<ScenarioQueueItem>) => void
  removeScenarioQueueItem: (id: string) => void
  moveScenarioQueueItem: (fromIndex: number, toIndex: number) => void
  setPreviewPretty: (value: boolean) => void
  setRouteSearchQuery: (query: string) => void
  setGeofenceSearchQuery: (query: string) => void
  setSelectedPathDeviceIds: (ids: string[]) => void
  togglePathDeviceSelection: (deviceId: string) => void
  clearPathDeviceSelection: () => void

  generatePayload: () => CombinedExport | null
  applyImportedCombinedPayload: (payload: CombinedExport) => void
  loadProjectConfig: (payload: Partial<BuilderState>) => void

  setIncludeGeofencesInDeviceExports: (value: boolean) => void
  saveCurrentAsScenario: (name: string) => void
  loadSavedScenario: (id: string) => void
  deleteSavedScenario: (id: string) => void
  renameSavedScenario: (id: string, name: string) => void
}

const defaultGeneratorOptions: GeneratorOptions = {
  density: 'normal',
  defaultSpeed: 45,
  defaultDurationMs: 900,
  randomizeSpeed: false,
  randomizeSpeedRange: 3,
  randomizeTiming: false,
  randomizeTimingPct: 12,
  randomizeDwellAtGeofence: false,
  randomizeDwellRangePct: 20,
  perDeviceStartOffsetMs: 0,
  applyPathOffset: false,
  pathOffsetMeters: 2,
  reverseDirectionAlternate: false,
  insertRandomStops: false,
  randomStopCount: 1,
  randomStopMinMinutes: 2,
  randomStopMaxMinutes: 30,
}

const defaultScenarioOptions: ScenarioOptions = {
  preset: 'normal_route',
  unplannedStopLocation: 'inside_geofence',
  unplannedStopDurationMinutes: 8,
  longStopMinutes: 15,
  shortDwellSeconds: 20,
  revisitCount: 1,
  randomizePlacement: false,
}

export const useBuilderStore = create<BuilderState>((set, get) => ({
  activeTab: 'route',
  mapAddMode: 'route',
  routeGenerationMode: 'auto_road',
  isGeneratingRoute: false,
  routePoints: [],
  generatedCoordinates: [],
  geofences: [],
  geofenceRadiiMeters: [100, 150],
  deviceIds: [],
  vehicleInputText: '',
  routeSearchQuery: '',
  geofenceSearchQuery: '',
  scenarioDescription: [],
  scenarioQueue: [],
  selectedPathDeviceIds: [],
  validationIssues: [],
  logs: [],
  previewPretty: true,
  generatedPayload: null,
  generatorOptions: defaultGeneratorOptions,
  scenarioOptions: defaultScenarioOptions,
  includeGeofencesInDeviceExports: false,
  savedScenarios: loadSavedScenarios(),

  setActiveTab: (activeTab) => set({ activeTab }),
  setMapAddMode: (mapAddMode) => set({ mapAddMode }),
  setRouteGenerationMode: (routeGenerationMode) => set({ routeGenerationMode }),
  addLog: (message) =>
    set((state) => ({
      logs: [`${new Date().toLocaleTimeString()} - ${message}`, ...state.logs].slice(0, 80),
    })),

  addRoutePoint: (point) =>
    set((state) => ({
      routePoints: [...state.routePoints, { ...point, id: crypto.randomUUID() }],
    })),
  updateRoutePoint: (id, patch) =>
    set((state) => ({
      routePoints: state.routePoints.map((point) => (point.id === id ? { ...point, ...patch } : point)),
    })),
  removeRoutePoint: (id) =>
    set((state) => ({
      routePoints: state.routePoints.filter((point) => point.id !== id),
    })),
  moveRoutePoint: (fromIndex, toIndex) =>
    set((state) => {
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= state.routePoints.length || toIndex >= state.routePoints.length) {
        return state
      }
      const copy = [...state.routePoints]
      const [moved] = copy.splice(fromIndex, 1)
      copy.splice(toIndex, 0, moved)
      return { routePoints: copy }
    }),
  insertMidpointAfter: (index) =>
    set((state) => {
      if (index < 0 || index >= state.routePoints.length - 1) return state
      const copy = [...state.routePoints]
      const mid = midpoint(copy[index], copy[index + 1])
      copy.splice(index + 1, 0, mid)
      return { routePoints: copy }
    }),
  clearRoutePoints: () => set({ routePoints: [], generatedCoordinates: [] }),
  setRoutePoints: (routePoints) => set({ routePoints }),
  setGeneratedCoordinates: (generatedCoordinates) => set({ generatedCoordinates }),
  generateInterpolatedRoute: async () => {
    const { routePoints, generatorOptions, routeGenerationMode } = get()
    if (routePoints.length < 2) {
      get().addLog('Need at least 2 route points to generate path.')
      set({ generatedCoordinates: [] })
      return
    }

    set({ isGeneratingRoute: true })
    try {
      let coords: CoordinatePoint[] = []
      if (routeGenerationMode === 'auto_road') {
        const geometry = await fetchAutoRoadGeometry(routePoints)
        coords = interpolateFromLineGeometry(
          geometry,
          generatorOptions.density as DensityMode,
          generatorOptions.defaultDurationMs,
          generatorOptions.defaultSpeed,
        )
        get().addLog(`Auto-road path generated: ${coords.length} points`)
      } else {
        coords = interpolateRoute(
          routePoints,
          generatorOptions.density as DensityMode,
          generatorOptions.defaultDurationMs,
          generatorOptions.defaultSpeed,
        )
        get().addLog(`Straight path generated: ${coords.length} points`)
      }
      set({ generatedCoordinates: coords })
    } catch (error) {
      const fallback = interpolateRoute(
        routePoints,
        generatorOptions.density as DensityMode,
        generatorOptions.defaultDurationMs,
        generatorOptions.defaultSpeed,
      )
      set({ generatedCoordinates: fallback })
      get().addLog(`Auto-road failed, fallback to straight route: ${(error as Error).message}`)
      get().addLog(`Fallback route points: ${fallback.length}`)
    } finally {
      set({ isGeneratingRoute: false })
    }
  },

  addGeofence: (geofence) =>
    set((state) => ({
      geofences: [
        ...state.geofences,
        {
          id: geofence.id || `GF-${state.geofences.length + 1}`,
          name: geofence.name,
          lat: geofence.lat,
          lng: geofence.lng,
        },
      ],
    })),
  updateGeofence: (id, patch) =>
    set((state) => ({
      geofences: state.geofences.map((geofence) => (geofence.id === id ? { ...geofence, ...patch } : geofence)),
    })),
  removeGeofence: (id) =>
    set((state) => ({
      geofences: state.geofences.filter((geofence) => geofence.id !== id),
    })),
  setGeofenceRadiiMeters: (radii) =>
    set({
      geofenceRadiiMeters: Array.from(new Set(radii.map((radius) => Math.max(1, Math.round(radius))))).sort((a, b) => a - b),
    }),
  setGeofences: (geofences) => set({ geofences }),

  setVehicleInputText: (vehicleInputText) => set({ vehicleInputText }),
  parseVehicleTextToList: () => {
    const { vehicleInputText } = get()
    const deviceIds = parseVehicleIds(vehicleInputText)
    set({ deviceIds, selectedPathDeviceIds: [] })
    get().addLog(`Vehicle IDs parsed: ${deviceIds.length}`)
  },
  addDeviceIdsByRange: (prefix, start, end, pad) => {
    const normalized = Array.from({ length: Math.abs(end - start) + 1 }).map((_, idx) => {
      const value = start <= end ? start + idx : start - idx
      return `${prefix}${String(value).padStart(pad, '0')}`
    })
    set((state) => ({
      deviceIds: Array.from(new Set([...state.deviceIds, ...normalized])),
    }))
  },
  removeDeviceId: (deviceId) =>
    set((state) => ({
      deviceIds: state.deviceIds.filter((id) => id !== deviceId),
      selectedPathDeviceIds: state.selectedPathDeviceIds.filter((id) => id !== deviceId),
    })),
  setDeviceIds: (deviceIds) =>
    set((state) => {
      const normalized = Array.from(new Set(deviceIds))
      return {
        deviceIds: normalized,
        selectedPathDeviceIds: state.selectedPathDeviceIds.filter((id) => normalized.includes(id)),
      }
    }),

  setGeneratorOptions: (patch) =>
    set((state) => ({
      generatorOptions: { ...state.generatorOptions, ...patch },
    })),
  setScenarioOptions: (patch) =>
    set((state) => ({
      scenarioOptions: { ...state.scenarioOptions, ...patch },
    })),
  setScenarioPreset: (preset) =>
    set((state) => ({
      scenarioOptions: { ...state.scenarioOptions, preset },
    })),
  addScenarioToQueue: () =>
    set((state) => {
      const next = state.scenarioQueue.length + 1
      const item: ScenarioQueueItem = {
        id: crypto.randomUUID(),
        name: `Scenario ${next}`,
        enabled: true,
        preset: state.scenarioOptions.preset,
        applyMode: 'stacked',
        deviceScope: 'all',
        randomDevicePercent: 35,
        selectedDeviceIds: [],
        repeatCount: 1,
        options: { ...state.scenarioOptions },
      }
      return {
        scenarioQueue: [...state.scenarioQueue, item],
      }
    }),
  updateScenarioQueueItem: (id, patch) =>
    set((state) => ({
      scenarioQueue: state.scenarioQueue.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    })),
  removeScenarioQueueItem: (id) =>
    set((state) => ({
      scenarioQueue: state.scenarioQueue.filter((item) => item.id !== id),
    })),
  moveScenarioQueueItem: (fromIndex, toIndex) =>
    set((state) => {
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= state.scenarioQueue.length || toIndex >= state.scenarioQueue.length) {
        return state
      }
      const copy = [...state.scenarioQueue]
      const [moved] = copy.splice(fromIndex, 1)
      copy.splice(toIndex, 0, moved)
      return { scenarioQueue: copy }
    }),
  setPreviewPretty: (previewPretty) => set({ previewPretty }),
  setRouteSearchQuery: (routeSearchQuery) => set({ routeSearchQuery }),
  setGeofenceSearchQuery: (geofenceSearchQuery) => set({ geofenceSearchQuery }),
  setSelectedPathDeviceIds: (selectedPathDeviceIds) => set({ selectedPathDeviceIds: Array.from(new Set(selectedPathDeviceIds)) }),
  togglePathDeviceSelection: (deviceId) =>
    set((state) => ({
      selectedPathDeviceIds: state.selectedPathDeviceIds.includes(deviceId)
        ? state.selectedPathDeviceIds.filter((id) => id !== deviceId)
        : [...state.selectedPathDeviceIds, deviceId],
    })),
  clearPathDeviceSelection: () => set({ selectedPathDeviceIds: [] }),

  generatePayload: () => {
    const state = get()
    const baseCoordinates = state.generatedCoordinates.length > 0 ? state.generatedCoordinates : []
    if (baseCoordinates.length === 0) {
      state.addLog('Cannot generate payload: no route coordinates. Generate route first.')
      set({
        generatedPayload: null,
        validationIssues: [{ type: 'error', message: 'No route coordinates generated. Build route first.' }],
      })
      return null
    }
    if (state.deviceIds.length === 0) {
      set({
        generatedPayload: null,
        validationIssues: [{ type: 'error', message: 'No device IDs provided.' }],
      })
      return null
    }

    const { payload, scenarioNotes } = buildCombinedPayload({
      geofences: state.geofences,
      geofenceRadiiMeters: state.geofenceRadiiMeters,
      baseCoordinates,
      deviceIds: state.deviceIds,
      generatorOptions: state.generatorOptions,
      scenarioOptions: state.scenarioOptions,
      scenarioQueue: state.scenarioQueue,
    })

    const validationIssues = validateCombinedPayload(payload)
    set({
      generatedPayload: payload,
      validationIssues,
      scenarioDescription: scenarioNotes,
    })
    state.addLog(`Generated payload for ${payload.devices.length} device(s).`)
    return payload
  },

  applyImportedCombinedPayload: (payload) => {
    const base = payload.devices[0]?.coordinates || []
    const routePoints = suggestRoutePointsFromCoordinates(base)
    set({
      geofenceRadiiMeters: payload.geofenceRadiiMeters?.length ? payload.geofenceRadiiMeters : [100, 150],
      geofences: payload.geofences || [],
      deviceIds: payload.devices.map((device) => device.deviceId),
      selectedPathDeviceIds: [],
      generatedCoordinates: base,
      routePoints,
      generatedPayload: payload,
      validationIssues: validateCombinedPayload(payload),
    })
    get().addLog(`Imported payload with ${payload.devices.length} device(s).`)
  },

  loadProjectConfig: (payload) => {
    const current = get()
    set({
      ...current,
      ...payload,
      activeTab: current.activeTab,
    })
  },

  setIncludeGeofencesInDeviceExports: (value) => set({ includeGeofencesInDeviceExports: value }),

  saveCurrentAsScenario: (name) => {
    const state = get()
    const payload = state.generatedPayload ?? state.generatePayload()
    const entry: SavedScenario = {
      id: crypto.randomUUID(),
      name: name.trim() || `Scenario ${state.savedScenarios.length + 1}`,
      createdAt: new Date().toISOString(),
      state: {
        routePoints: state.routePoints,
        geofences: state.geofences,
        geofenceRadiiMeters: state.geofenceRadiiMeters,
        deviceIds: state.deviceIds,
        generatorOptions: state.generatorOptions,
        scenarioOptions: state.scenarioOptions,
        scenarioQueue: state.scenarioQueue,
        generatedCoordinates: state.generatedCoordinates,
      },
      payload,
    }
    const savedScenarios = [entry, ...state.savedScenarios]
    set({ savedScenarios })
    persistSavedScenarios(savedScenarios)
    state.addLog(`Saved scenario "${entry.name}" (${payload?.devices.length ?? 0} device(s), ${payload?.geofences.length ?? 0} geofence(s)).`)
  },

  loadSavedScenario: (id) => {
    const state = get()
    const entry = state.savedScenarios.find((item) => item.id === id)
    if (!entry) return
    set({
      ...entry.state,
      generatedPayload: entry.payload,
      validationIssues: entry.payload ? validateCombinedPayload(entry.payload) : [],
    })
    state.addLog(`Loaded saved scenario "${entry.name}" for editing.`)
  },

  deleteSavedScenario: (id) => {
    const state = get()
    const entry = state.savedScenarios.find((item) => item.id === id)
    const savedScenarios = state.savedScenarios.filter((item) => item.id !== id)
    set({ savedScenarios })
    persistSavedScenarios(savedScenarios)
    if (entry) state.addLog(`Deleted saved scenario "${entry.name}".`)
  },

  renameSavedScenario: (id, name) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const state = get()
    const savedScenarios = state.savedScenarios.map((item) => (item.id === id ? { ...item, name: trimmed } : item))
    set({ savedScenarios })
    persistSavedScenarios(savedScenarios)
  },
}))
