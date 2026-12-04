import { create } from 'zustand'
import { SimulationEngine } from '../modules/simulation/engine'
import { ApiClient } from '../modules/api/apiClient'
import { SendQueue } from '../modules/api/sendQueue'
import { haversineMeters } from '../utils/geo'
import type { DeviceCoordinates, GeofenceConfig, ManualPolicy, ManualStartMeta, SimulationSnapshot } from '../types'

const SNAPSHOT_INTERVAL_MS = 600
const DEFAULT_VISUALIZED_COUNT = 5
const MANUAL_DRAG_SYNC_MS = 150

interface QueueStats {
  inFlight: number
  queued: number
  dispatched: number
  failed: number
}

interface SimulationStoreState {
  engine: SimulationEngine
  apiClient: ApiClient
  sendQueue: SendQueue
  snapshot: SimulationSnapshot | null
  queueStats: QueueStats
  logs: string[]
  localOnly: boolean
  maxConcurrent: number
  startStaggerMs: number
  visualizedDeviceIds: Set<string>
  loadData: (devices: DeviceCoordinates[], geofenceConfig: GeofenceConfig) => void
  start: () => boolean
  stop: () => void
  pauseAll: () => void
  resumeAll: () => void
  pauseDevice: (deviceId: string) => void
  resumeDevice: (deviceId: string) => void
  stopDevice: (deviceId: string) => void
  setDeviceSpeedMultiplier: (deviceId: string, multiplier: number) => void
  holdAll: () => void
  resumeAllHeld: () => void
  stopAllExcept: (keepDeviceIds: string[]) => void
  toggleVisualized: (deviceId: string) => void
  setVisualizedIds: (deviceIds: string[]) => void
  clearVisualized: () => void
  manualControlActive: boolean
  manualSelectedIds: string[]
  manualDragPaths: Map<string, Array<{ lat: number; lng: number }>>
  manualStartMeta: Map<string, ManualStartMeta>
  manualPolicy: ManualPolicy
  startManualControl: (deviceIds: string[]) => void
  recordManualDragPoint: (deviceId: string, point: { lat: number; lng: number }) => void
  finalizeManualDragPoint: (deviceId: string, point: { lat: number; lng: number }) => void
  continueManualControl: () => Promise<void>
  cancelManualControl: () => void
  setManualPolicy: (policy: ManualPolicy) => void
  scrubActive: boolean
  scrubTimeMs: number | null
  scrubPlaying: boolean
  enterScrubMode: () => void
  exitScrubMode: () => void
  setScrubTime: (ms: number) => void
  toggleScrubPlay: () => void
  setPlaybackSpeed: (speed: number) => void
  setLocalOnly: (value: boolean) => void
  setMaxConcurrent: (value: number) => void
  setStartStagger: (ms: number) => void
  setToken: (token: string) => void
  setCustomUrl: (url: string) => void
  refreshSnapshot: () => void
  addLog: (message: string) => void
  clearLogs: () => void
  addGeofenceMode: boolean
  setAddGeofenceMode: (value: boolean) => void
  addGeofence: (point: { lat: number; lng: number }) => void
  removeGeofence: (geofenceId: string) => void
}

export const useSimulationStore = create<SimulationStoreState>((set, get) => {
  const apiClient = new ApiClient()
  const sendQueue = new SendQueue({ maxConcurrent: 6 })
  let scrubPlayTimer: number | null = null
  const lastManualSyncAt = new Map<string, number>()

  const engine = new SimulationEngine({
    localOnly: true,
    startStaggerMs: 0,
    onLog: (message) => get().addLog(message),
    sendPoint: (deviceId, point, meta) => sendQueue.run(() => apiClient.sendGpsPoint(deviceId, point, meta)),
    // Lets the rejoin/return connector's per-point animation (streamTransitionPoints, 15ms/step)
    // refresh the map immediately at each step, instead of waiting for the next 600ms snapshot tick -
    // matching the vanilla tool's imperative per-point MapRenderer.updateDevicePosition() call.
    onDeviceUpdate: () => get().refreshSnapshot(),
  })

  if (typeof window !== 'undefined') {
    window.setInterval(() => {
      get().refreshSnapshot()
      set({ queueStats: sendQueue.getStats() })
    }, SNAPSHOT_INTERVAL_MS)
  }

  return {
    engine,
    apiClient,
    sendQueue,
    snapshot: engine.getSnapshot(),
    queueStats: sendQueue.getStats(),
    logs: [],
    localOnly: true,
    maxConcurrent: 6,
    startStaggerMs: 0,
    visualizedDeviceIds: new Set(),
    manualControlActive: false,
    manualSelectedIds: [],
    manualDragPaths: new Map(),
    manualStartMeta: new Map(),
    manualPolicy: 'on-route',
    addGeofenceMode: false,

    loadData: (devices, geofenceConfig) => {
      engine.configureGeofences(geofenceConfig)
      engine.loadDevices(devices)
      const defaultVisualized = new Set(devices.slice(0, DEFAULT_VISUALIZED_COUNT).map((d) => d.deviceId))
      set({ visualizedDeviceIds: defaultVisualized })
      get().refreshSnapshot()
    },

    start: () => {
      const started = engine.start()
      get().refreshSnapshot()
      return started
    },

    stop: () => {
      engine.stop()
      get().refreshSnapshot()
    },

    pauseAll: () => {
      engine.pauseAll()
      get().refreshSnapshot()
    },

    resumeAll: () => {
      engine.resumeAll()
      get().refreshSnapshot()
    },

    pauseDevice: (deviceId) => {
      engine.pauseDevice(deviceId)
      get().refreshSnapshot()
    },

    resumeDevice: (deviceId) => {
      engine.resumeDevice(deviceId)
      get().refreshSnapshot()
    },

    stopDevice: (deviceId) => {
      engine.stopDevice(deviceId)
      get().refreshSnapshot()
    },

    setDeviceSpeedMultiplier: (deviceId, multiplier) => {
      engine.setDeviceSpeedMultiplier(deviceId, multiplier)
      get().refreshSnapshot()
    },

    holdAll: () => {
      engine.devices.filter((d) => d.status === 'active').forEach((d) => engine.pauseDevice(d.deviceId))
      get().refreshSnapshot()
    },

    resumeAllHeld: () => {
      engine.devices.filter((d) => d.status === 'paused').forEach((d) => engine.resumeDevice(d.deviceId))
      get().refreshSnapshot()
    },

    stopAllExcept: (keepDeviceIds) => {
      const keep = new Set(keepDeviceIds)
      engine.devices
        .filter((d) => !keep.has(d.deviceId) && ['active', 'paused'].includes(d.status))
        .forEach((d) => engine.stopDevice(d.deviceId))
      get().refreshSnapshot()
    },

    toggleVisualized: (deviceId) => {
      set((state) => {
        const next = new Set(state.visualizedDeviceIds)
        if (next.has(deviceId)) next.delete(deviceId)
        else next.add(deviceId)
        return { visualizedDeviceIds: next }
      })
    },

    setVisualizedIds: (deviceIds) => set({ visualizedDeviceIds: new Set(deviceIds) }),

    clearVisualized: () => set({ visualizedDeviceIds: new Set() }),

    startManualControl: (deviceIds) => {
      if (deviceIds.length === 0) return
      const dragPaths = new Map<string, Array<{ lat: number; lng: number }>>()
      const startMeta = new Map<string, ManualStartMeta>()
      deviceIds.forEach((id) => {
        engine.pauseDeviceForManual(id)
        const device = engine.getDevice(id)
        if (!device) return
        const startPlannedIndex = device.currentPoint?.plannedIndex ?? Math.max(0, Math.min(device.currentIndex - 1, device.coordinates.length - 1))
        const seed = device.currentPoint ?? device.coordinates[startPlannedIndex] ?? device.coordinates[0]
        startMeta.set(id, {
          startPoint: seed ? { lat: seed.lat, lng: seed.lng } : null,
          startPlannedIndex,
          resumePlannedIndex: Math.max(0, Math.min(device.currentIndex, device.coordinates.length)),
        })
        dragPaths.set(id, seed ? [{ lat: seed.lat, lng: seed.lng }] : [])
      })
      set({ manualControlActive: true, manualSelectedIds: deviceIds, manualDragPaths: dragPaths, manualStartMeta: startMeta })
      get().addLog(`Manual control started for: ${deviceIds.join(', ')}`)
      get().refreshSnapshot()
    },

    recordManualDragPoint: (deviceId, point) => {
      set((state) => {
        const dragPaths = new Map(state.manualDragPaths)
        const path = dragPaths.get(deviceId) ?? []
        const last = path[path.length - 1]
        const distance = last ? haversineMeters(last.lat, last.lng, point.lat, point.lng) : Number.POSITIVE_INFINITY
        if (distance >= 1.5 || path.length === 0) {
          dragPaths.set(deviceId, [...path, point])
        }
        return { manualDragPaths: dragPaths }
      })

      // Throttled: engine.recordLiveManualMovement + refreshSnapshot recompute the whole fleet's
      // derived data (status/percent/geofence metrics for every device), not just the dragged one.
      // Leaflet already moves the marker's DOM element natively on every mousemove regardless of
      // React state, so calling this on every drag tick was pure waste - it made dragging feel
      // laggy/broken because the entire app re-rendered dozens of times per second mid-drag.
      const now = Date.now()
      const lastSync = lastManualSyncAt.get(deviceId) ?? 0
      if (now - lastSync >= MANUAL_DRAG_SYNC_MS) {
        lastManualSyncAt.set(deviceId, now)
        engine.recordLiveManualMovement(deviceId, point)
        get().refreshSnapshot()
      }
    },

    finalizeManualDragPoint: (deviceId, point) => {
      lastManualSyncAt.set(deviceId, Date.now())
      engine.recordLiveManualMovement(deviceId, point)
      get().refreshSnapshot()
    },

    continueManualControl: async () => {
      const { manualSelectedIds, manualDragPaths, manualStartMeta, manualPolicy } = get()
      for (const id of manualSelectedIds) {
        const path = manualDragPaths.get(id) ?? []
        const meta = manualStartMeta.get(id) ?? null
        // Drop this device out of manual-selected BEFORE streaming its connector - otherwise
        // MapCanvas keeps its marker position frozen at the drop point (the fix that stops active
        // dragging from fighting itself) straight through the rejoin animation, so it never visibly
        // moves. Once Continue is clicked the drag itself is over, so nothing needs that freeze anymore.
        set((state) => ({ manualSelectedIds: state.manualSelectedIds.filter((selectedId) => selectedId !== id) }))
        await engine.applyManualPath(id, path, manualPolicy, meta)
      }
      get().addLog(`Manual control continued (${manualPolicy}) for: ${manualSelectedIds.join(', ')}`)
      set({ manualControlActive: false, manualDragPaths: new Map(), manualStartMeta: new Map() })
      get().refreshSnapshot()
    },

    cancelManualControl: () => {
      const { manualSelectedIds } = get()
      manualSelectedIds.forEach((id) => engine.resumeDeviceFromManual(id, 20))
      get().addLog(`Manual control cancelled for: ${manualSelectedIds.join(', ')}`)
      set({ manualControlActive: false, manualSelectedIds: [], manualDragPaths: new Map(), manualStartMeta: new Map() })
      get().refreshSnapshot()
    },

    setManualPolicy: (policy) => set({ manualPolicy: policy }),

    scrubActive: false,
    scrubTimeMs: null,
    scrubPlaying: false,

    enterScrubMode: () => {
      const range = engine.getGlobalActualPathTimeRange()
      if (!range) {
        get().addLog('No recorded path history to scrub yet — run a simulation first.')
        return
      }
      set({ scrubActive: true, scrubTimeMs: range.minMs, scrubPlaying: false })
    },

    exitScrubMode: () => {
      if (scrubPlayTimer) {
        clearInterval(scrubPlayTimer)
        scrubPlayTimer = null
      }
      set({ scrubActive: false, scrubTimeMs: null, scrubPlaying: false })
    },

    setScrubTime: (ms) => set({ scrubTimeMs: ms }),

    toggleScrubPlay: () => {
      const { scrubPlaying } = get()
      if (scrubPlaying) {
        if (scrubPlayTimer) {
          clearInterval(scrubPlayTimer)
          scrubPlayTimer = null
        }
        set({ scrubPlaying: false })
        return
      }
      const range = engine.getGlobalActualPathTimeRange()
      if (!range) return
      set({ scrubPlaying: true })
      const stepMs = Math.max(200, (range.maxMs - range.minMs) / 100)
      scrubPlayTimer = window.setInterval(() => {
        const state = get()
        if (state.scrubTimeMs == null) return
        const next = state.scrubTimeMs + stepMs
        if (next >= range.maxMs) {
          set({ scrubTimeMs: range.maxMs, scrubPlaying: false })
          if (scrubPlayTimer) {
            clearInterval(scrubPlayTimer)
            scrubPlayTimer = null
          }
        } else {
          set({ scrubTimeMs: next })
        }
      }, 200)
    },

    setPlaybackSpeed: (speed) => {
      engine.setPlaybackSpeed(speed)
      set({})
    },

    setLocalOnly: (value) => {
      engine.setLocalOnly(value)
      set({ localOnly: value })
    },

    setMaxConcurrent: (value) => {
      sendQueue.setMaxConcurrent(value)
      set({ maxConcurrent: value })
    },

    setStartStagger: (ms) => {
      engine.setStartStagger(ms)
      set({ startStaggerMs: ms })
    },

    setToken: (token) => {
      apiClient.setConfig({ token })
      set({})
    },

    setCustomUrl: (customUrl) => {
      if (customUrl !== apiClient.config.customUrl) apiClient.setConfig({ customUrl, token: '' })
      set({})
    },

    refreshSnapshot: () => set({ snapshot: engine.getSnapshot() }),

    addLog: (message) => {
      const time = new Date().toLocaleTimeString()
      set((state) => ({ logs: [...state.logs.slice(-199), `[${time}] ${message}`] }))
    },

    clearLogs: () => set({ logs: [] }),

    setAddGeofenceMode: (value) => set({ addGeofenceMode: value }),

    addGeofence: (point) => {
      const geofence = engine.addGeofence(point)
      get().addLog(`Geofence added from map: ${geofence.name} (${geofence.lat.toFixed(5)}, ${geofence.lng.toFixed(5)})`)
      get().refreshSnapshot()
    },

    removeGeofence: (geofenceId) => {
      if (engine.removeGeofence(geofenceId)) get().addLog(`Geofence removed: ${geofenceId}`)
      get().refreshSnapshot()
    },
  }
})
