import { mapFetch } from '../../../../mapServices'
import type {
  ActualPathPoint,
  CoordinatePoint,
  DeviceCoordinates,
  DeviceGeofenceMetrics,
  DeviceSnapshot,
  DeviceStatus,
  Geofence,
  GeofenceConfig,
  GeofenceEvent,
  ManualPolicy,
  ManualStartMeta,
  NextGeofenceInfo,
  RejoinSegment,
  SimulationSnapshot,
} from '../../types'
import { haversineMeters, nearestPointIndex, simplifyPath } from '../../utils/geo'

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type ConnectorMode = 'on-route' | 'rejoin' | 'nearest-geofence'

const CONNECTOR_LABELS: Record<ConnectorMode, string> = {
  'on-route': 'On-route',
  rejoin: 'Rejoin (return to drag start)',
  'nearest-geofence': 'Nearest geofence',
}

interface RadiusState {
  inside: boolean
  insideSince: number | null
  entries: number
  exits: number
  totalInsideMs: number
  lastDistanceMeters: number | null
}

interface DeviceRuntime {
  deviceId: string
  coordinates: CoordinatePoint[]
  status: DeviceStatus
  currentIndex: number
  currentPoint: (CoordinatePoint & { plannedIndex: number | null }) | null
  startedAt: string | null
  lastUpdate: string | null
  pointsSent: number
  actualPath: ActualPathPoint[]
  rejoinSegments: RejoinSegment[]
  speedMultiplier: number
}

export interface SendPointMeta {
  coordinateIndex?: number
  manual?: boolean
  manualPointIndex?: number
  transition?: boolean
  transitionMode?: string
  transitionStep?: number
}

export type SendPointFn = (deviceId: string, point: CoordinatePoint, meta: SendPointMeta) => Promise<void>

export interface SimulationEngineOptions {
  localOnly?: boolean
  sendPoint?: SendPointFn
  onLog?: (message: string) => void
  onDeviceUpdate?: () => void
  startStaggerMs?: number
}

export class SimulationEngine {
  devices: DeviceRuntime[] = []
  running = false
  paused = false
  playbackSpeed = 1
  geofences: Geofence[] = []
  geofenceRadiiMeters: number[] = [100, 200]
  startedAtMs: number | null = null
  startStaggerMs: number

  private geofenceStates = new Map<string, Record<string, Record<number, RadiusState>>>()
  private geofenceEventsByDevice = new Map<string, GeofenceEvent[]>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private nextGeofenceSeq = 1
  private localOnly: boolean
  private sendPoint?: SendPointFn
  private onLog: (message: string) => void
  private onDeviceUpdate: () => void

  constructor(options: SimulationEngineOptions = {}) {
    this.localOnly = options.localOnly ?? true
    this.sendPoint = options.sendPoint
    this.onLog = options.onLog ?? (() => {})
    this.onDeviceUpdate = options.onDeviceUpdate ?? (() => {})
    this.startStaggerMs = options.startStaggerMs ?? 0
  }

  setLocalOnly(value: boolean) {
    this.localOnly = value
  }

  setStartStagger(ms: number) {
    this.startStaggerMs = Math.max(0, ms)
  }

  configureGeofences(config: GeofenceConfig) {
    this.geofences = config.geofences.filter((g) => Number.isFinite(g.lat) && Number.isFinite(g.lng))
    this.geofenceRadiiMeters = config.geofenceRadiiMeters.length > 0 ? config.geofenceRadiiMeters : [100, 200]
    this.nextGeofenceSeq = this.geofences.length + 1
    this.initializeGeofenceTracking()
  }

  // Adds one geofence at runtime (e.g. clicked on the map) using the radii already configured for
  // every other geofence. Extends tracking state incrementally instead of calling
  // initializeGeofenceTracking(), which would wipe every device's accumulated entry/exit history.
  addGeofence(point: { lat: number; lng: number }): Geofence {
    const geofence: Geofence = {
      id: `map-gf-${this.nextGeofenceSeq}`,
      name: `Map Geofence ${this.nextGeofenceSeq}`,
      lat: point.lat,
      lng: point.lng,
    }
    this.nextGeofenceSeq += 1
    this.geofences = [...this.geofences, geofence]

    this.devices.forEach((device) => {
      const stateByGeofence = this.geofenceStates.get(device.deviceId) ?? {}
      stateByGeofence[geofence.id] = {}
      this.geofenceRadiiMeters.forEach((radius) => {
        stateByGeofence[geofence.id][radius] = {
          inside: false,
          insideSince: null,
          entries: 0,
          exits: 0,
          totalInsideMs: 0,
          lastDistanceMeters: null,
        }
      })
      this.geofenceStates.set(device.deviceId, stateByGeofence)
      if (!this.geofenceEventsByDevice.has(device.deviceId)) this.geofenceEventsByDevice.set(device.deviceId, [])
    })

    this.onDeviceUpdate()
    return geofence
  }

  removeGeofence(geofenceId: string): boolean {
    if (!this.geofences.some((g) => g.id === geofenceId)) return false
    this.geofences = this.geofences.filter((g) => g.id !== geofenceId)
    this.geofenceStates.forEach((stateByGeofence) => {
      delete stateByGeofence[geofenceId]
    })
    this.onDeviceUpdate()
    return true
  }

  loadDevices(devices: DeviceCoordinates[]) {
    this.stop({ silent: true, keepStatuses: false })
    this.devices = devices.map((device) => ({
      deviceId: device.deviceId,
      coordinates: device.coordinates.map((c) => ({ ...c })),
      status: 'ready',
      currentIndex: 0,
      currentPoint: device.coordinates[0] ? { ...device.coordinates[0], plannedIndex: 0 } : null,
      startedAt: null,
      lastUpdate: null,
      pointsSent: 0,
      actualPath: [],
      rejoinSegments: [],
      speedMultiplier: 1,
    }))
    this.startedAtMs = null
    this.initializeGeofenceTracking()
  }

  setPlaybackSpeed(speed: number) {
    this.playbackSpeed = Math.max(0.1, Number(speed) || 1)
  }

  // Per-device multiplier on top of the global playbackSpeed, so one vehicle can be sped up or
  // slowed down relative to the rest of the fleet without changing everyone else's pace.
  setDeviceSpeedMultiplier(deviceId: string, multiplier: number): boolean {
    const device = this.getDevice(deviceId)
    if (!device) return false
    device.speedMultiplier = Math.max(0.1, Number(multiplier) || 1)
    return true
  }

  start(): boolean {
    if (this.devices.length === 0) {
      this.onLog('Load data before starting simulation')
      return false
    }
    this.stop({ silent: true, keepStatuses: false })
    this.running = true
    this.paused = false
    this.startedAtMs = Date.now()
    this.initializeGeofenceTracking()

    this.devices.forEach((device, index) => {
      device.status = 'active'
      device.currentIndex = 0
      device.startedAt = new Date().toISOString()
      device.lastUpdate = null
      device.pointsSent = 0
      device.actualPath = []
      device.rejoinSegments = []
      this.scheduleDevice(device.deviceId, 10 + index * this.startStaggerMs)
    })

    this.onLog(`Simulation started for ${this.devices.length} device(s)`)
    return true
  }

  pauseAll() {
    if (!this.running || this.paused) return
    this.paused = true
    this.devices.forEach((device) => {
      if (device.status === 'active') device.status = 'paused'
      this.clearTimer(device.deviceId)
    })
  }

  resumeAll() {
    if (!this.running || !this.paused) return
    this.paused = false
    this.devices.forEach((device) => {
      if (device.status === 'paused') {
        device.status = 'active'
        this.scheduleDevice(device.deviceId, 20)
      }
    })
  }

  stop(options: { silent?: boolean; keepStatuses?: boolean } = {}) {
    const { silent = false, keepStatuses = true } = options
    this.running = false
    this.paused = false
    this.finalizeAllGeofenceSessions()
    this.timers.forEach((_, deviceId) => this.clearTimer(deviceId))

    if (!keepStatuses) {
      this.devices.forEach((device) => {
        device.status = 'ready'
        device.currentIndex = 0
      })
      this.startedAtMs = null
    } else {
      this.devices.forEach((device) => {
        if (!['completed', 'ready'].includes(device.status)) device.status = 'stopped'
      })
    }
    if (!silent) this.onLog('Simulation stopped')
  }

  getDevice(deviceId: string): DeviceRuntime | null {
    return this.devices.find((d) => d.deviceId === deviceId) ?? null
  }

  pauseDevice(deviceId: string): boolean {
    const device = this.getDevice(deviceId)
    if (!device || !this.running || device.status !== 'active') return false
    this.clearTimer(deviceId)
    device.status = 'paused'
    this.onLog(`Held: ${deviceId}`)
    return true
  }

  resumeDevice(deviceId: string, delayMs = 20): boolean {
    const device = this.getDevice(deviceId)
    if (!device || !this.running || device.status !== 'paused') return false
    device.status = 'active'
    this.scheduleDevice(deviceId, delayMs)
    this.onLog(`Resumed: ${deviceId}`)
    return true
  }

  stopDevice(deviceId: string): boolean {
    const device = this.getDevice(deviceId)
    if (!device || !['active', 'paused'].includes(device.status)) return false
    this.clearTimer(deviceId)
    this.finalizeOpenGeofenceSessionsForDevice(deviceId, device.currentPoint)
    device.status = 'stopped'
    this.onLog(`Stopped: ${deviceId}`)
    return true
  }

  pauseDeviceForManual(deviceId: string): boolean {
    const device = this.getDevice(deviceId)
    if (!device || !this.running) return false
    this.clearTimer(deviceId)
    device.status = 'manual'
    this.onLog(`Manual control: ${deviceId}`)
    return true
  }

  resumeDeviceFromManual(deviceId: string, delayMs = 40): boolean {
    const device = this.getDevice(deviceId)
    if (!device || !this.running) return false
    if (device.currentIndex >= device.coordinates.length) {
      this.completeDevice(device)
      return true
    }
    device.status = 'active'
    this.scheduleDevice(deviceId, delayMs)
    return true
  }

  recordLiveManualMovement(deviceId: string, point: { lat: number; lng: number; speed?: number }) {
    const device = this.getDevice(deviceId)
    if (!device) return
    const timestamp = new Date().toISOString()
    const manualPoint: ActualPathPoint = {
      lat: point.lat,
      lng: point.lng,
      speed: point.speed ?? 0,
      timestamp,
      mode: 'manual-live',
      plannedIndex: null,
      name: 'Manual drag (live)',
    }
    device.currentPoint = { ...manualPoint, duration: 0, plannedIndex: null }
    device.lastUpdate = timestamp
    device.actualPath.push(manualPoint)
    this.trackGeofencePoint(deviceId, manualPoint, null)
  }

  async applyManualPath(
    deviceId: string,
    rawPath: Array<{ lat: number; lng: number }>,
    policy: ManualPolicy,
    manualMeta: ManualStartMeta | null,
  ): Promise<void> {
    const device = this.getDevice(deviceId)
    if (!device) return

    const path = simplifyPath(rawPath)
    if (path.length > 0) {
      const now = Date.now()
      const stamped: ActualPathPoint[] = path.map((p, i) => ({
        lat: p.lat,
        lng: p.lng,
        speed: 0,
        timestamp: new Date(now + i * 50).toISOString(),
        mode: 'manual',
        plannedIndex: null,
        name: 'Manual drag point',
      }))
      device.actualPath.push(...stamped)
      stamped.forEach((p, i) => {
        this.trackGeofencePoint(deviceId, p, null)
        this.dispatchPoint(deviceId, p, { manual: true, manualPointIndex: i })
      })

      const finalManualPoint = stamped[stamped.length - 1]
      const resumePlan = await this.buildResumePlan(device, finalManualPoint, policy, manualMeta)

      if (resumePlan.transitionPoints.length > 0) {
        await this.streamTransitionPoints(device, resumePlan.transitionPoints)
      } else {
        device.currentPoint = { ...resumePlan.resumePoint, duration: 0, name: 'Resumed', speed: 0 }
      }

      device.rejoinSegments.push({
        from: { lat: finalManualPoint.lat, lng: finalManualPoint.lng },
        to: { lat: resumePlan.resumePoint.lat, lng: resumePlan.resumePoint.lng },
        policy,
        targetIndex: resumePlan.resumeIndex,
        timestamp: new Date().toISOString(),
      })
      device.currentIndex = resumePlan.resumeIndex
    }

    if (device.currentIndex >= device.coordinates.length) {
      this.completeDevice(device)
      return
    }
    device.status = 'active'
    this.scheduleDevice(deviceId, 250)
  }

  private dispatchPoint(deviceId: string, point: ActualPathPoint, meta: SendPointMeta) {
    if (this.localOnly || !this.sendPoint) return
    const coordinatePoint: CoordinatePoint = { lat: point.lat, lng: point.lng, duration: 0, name: point.name, speed: point.speed }
    void this.sendPoint(deviceId, coordinatePoint, meta).catch((error: Error) => {
      this.onLog(`API send failed for ${deviceId}: ${error.message}`)
    })
  }

  // Steps through the rejoin/return connector one point at a time (with a short real delay between
  // steps) instead of jumping the device straight to the end of it - this is what makes the marker
  // visibly drive back onto the route rather than teleport, and gives each point its own timestamp
  // to send to the API, matching how a real device would report its position along the way back.
  private async streamTransitionPoints(device: DeviceRuntime, transitionPoints: ActualPathPoint[]) {
    for (let i = 0; i < transitionPoints.length; i += 1) {
      const point = transitionPoints[i]
      device.actualPath.push(point)
      this.trackGeofencePoint(device.deviceId, point, point.plannedIndex)
      device.currentPoint = { ...point, duration: 0 }
      device.lastUpdate = point.timestamp
      this.dispatchPoint(device.deviceId, point, {
        transition: true,
        transitionMode: point.mode,
        transitionStep: i + 1,
      })
      this.onDeviceUpdate()
      if (i < transitionPoints.length - 1) {
        // Scale by playbackSpeed (and this device's own speedMultiplier) like the normal tick()
        // delay does - otherwise cranking the simulation speed up (or down) speeds up every
        // planned point except this connector, which would keep crawling back at a fixed
        // real-world pace no matter how fast the rest of the run - or this device - is going.
        await wait(15 / (this.playbackSpeed * device.speedMultiplier))
      }
    }
  }

  getActualPathForDevice(deviceId: string): ActualPathPoint[] {
    return this.getDevice(deviceId)?.actualPath ?? []
  }

  getRejoinSegmentsForDevice(deviceId: string): RejoinSegment[] {
    return this.getDevice(deviceId)?.rejoinSegments ?? []
  }

  getGlobalActualPathTimeRange(): { minMs: number; maxMs: number } | null {
    let minMs = Number.POSITIVE_INFINITY
    let maxMs = Number.NEGATIVE_INFINITY
    this.devices.forEach((device) => {
      device.actualPath.forEach((point) => {
        const ms = Date.parse(point.timestamp)
        if (ms < minMs) minMs = ms
        if (ms > maxMs) maxMs = ms
      })
    })
    if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) return null
    return { minMs, maxMs }
  }

  getActualPositionAtTime(deviceId: string, timeMs: number): ActualPathPoint | null {
    const path = this.getDevice(deviceId)?.actualPath
    if (!path || path.length === 0) return null
    let result: ActualPathPoint | null = null
    for (const point of path) {
      if (Date.parse(point.timestamp) <= timeMs) {
        result = point
      } else {
        break
      }
    }
    return result ?? path[0]
  }

  private async buildResumePlan(
    device: DeviceRuntime,
    finalManualPoint: ActualPathPoint,
    policy: ManualPolicy,
    manualMeta: ManualStartMeta | null,
  ): Promise<{ transitionPoints: ActualPathPoint[]; resumePoint: { lat: number; lng: number; plannedIndex: number }; resumeIndex: number }> {
    const plannedLength = device.coordinates.length
    const resumePathIndex = Number.isInteger(manualMeta?.resumePlannedIndex)
      ? Math.max(0, Math.min(manualMeta!.resumePlannedIndex, plannedLength - 1))
      : Math.max(0, Math.min(device.currentIndex, plannedLength - 1))
    const nearestIndex = nearestPointIndex(device.coordinates, finalManualPoint.lat, finalManualPoint.lng, resumePathIndex)
    const nearestPoint = device.coordinates[nearestIndex]

    // Rejoin undoes the excursion entirely: connect straight back to wherever manual control started.
    if (policy === 'rejoin' && manualMeta?.startPoint) {
      const startIndex = Number.isInteger(manualMeta.startPlannedIndex)
        ? Math.max(0, Math.min(manualMeta.startPlannedIndex, plannedLength - 1))
        : nearestIndex
      const startPoint = { lat: manualMeta.startPoint.lat, lng: manualMeta.startPoint.lng, plannedIndex: startIndex }
      let transitionPoints = await this.createRoadTransitionPoints(finalManualPoint, startPoint, 'rejoin', startIndex)
      if (transitionPoints.length === 0) {
        transitionPoints = this.createLinearTransitionPoints(finalManualPoint, startPoint, 'rejoin', startIndex)
      }
      return {
        transitionPoints,
        resumePoint: startPoint,
        resumeIndex: Math.max(0, Math.min(Math.max(resumePathIndex, startIndex), plannedLength - 1)),
      }
    }

    // Nearest geofence targets the closest planned point that falls inside whichever geofence is
    // nearest to the drop point. Falls through to plain on-route (nearest point) when there are no
    // geofences loaded, or no planned point actually falls inside any geofence's radius.
    if (policy === 'nearest-geofence' && this.geofences.length > 0) {
      const geofenceTarget = this.findGeofenceRejoinTarget(device, finalManualPoint, resumePathIndex)
      if (geofenceTarget) {
        const targetPoint = { lat: geofenceTarget.lat, lng: geofenceTarget.lng, plannedIndex: geofenceTarget.index }
        let transitionPoints = await this.createRoadTransitionPoints(finalManualPoint, targetPoint, 'nearest-geofence', geofenceTarget.index)
        if (transitionPoints.length === 0) {
          transitionPoints = this.createLinearTransitionPoints(finalManualPoint, targetPoint, 'nearest-geofence', geofenceTarget.index)
        }
        return {
          transitionPoints,
          resumePoint: targetPoint,
          resumeIndex: Math.max(0, Math.min(geofenceTarget.index, plannedLength - 1)),
        }
      }
    }

    // On-route (and the nearest-geofence fallback): connect to the nearest point on the remaining
    // route, searching forward only from the current planned position.
    const targetPoint = { lat: nearestPoint.lat, lng: nearestPoint.lng, plannedIndex: nearestIndex }
    let transitionPoints = await this.createRoadTransitionPoints(finalManualPoint, targetPoint, 'on-route', nearestIndex)
    if (transitionPoints.length === 0) {
      transitionPoints = this.createLinearTransitionPoints(finalManualPoint, targetPoint, 'on-route', nearestIndex)
    }

    return {
      transitionPoints,
      resumePoint: targetPoint,
      resumeIndex: Math.max(0, Math.min(nearestIndex, plannedLength - 1)),
    }
  }

  private findNearestGeofence(point: { lat: number; lng: number }): Geofence | null {
    let best: Geofence | null = null
    let bestDistance = Number.POSITIVE_INFINITY
    this.geofences.forEach((geofence) => {
      const distance = haversineMeters(point.lat, point.lng, geofence.lat, geofence.lng)
      if (distance < bestDistance) {
        bestDistance = distance
        best = geofence
      }
    })
    return best
  }

  private findGeofenceRejoinTarget(
    device: DeviceRuntime,
    point: { lat: number; lng: number },
    resumePathIndex: number,
  ): { lat: number; lng: number; index: number } | null {
    const geofence = this.findNearestGeofence(point)
    if (!geofence) return null
    const radius = this.geofenceRadiiMeters[0] ?? 100

    const withinRadius = (index: number) => {
      const coord = device.coordinates[index]
      return haversineMeters(coord.lat, coord.lng, geofence.lat, geofence.lng) <= radius
    }
    const nearestAmong = (indices: number[]): number | null => {
      let bestIndex: number | null = null
      let bestDistance = Number.POSITIVE_INFINITY
      indices.forEach((index) => {
        const coord = device.coordinates[index]
        const distance = haversineMeters(coord.lat, coord.lng, point.lat, point.lng)
        if (distance < bestDistance) {
          bestDistance = distance
          bestIndex = index
        }
      })
      return bestIndex
    }

    const allIndices = device.coordinates.map((_, index) => index)
    let targetIndex = nearestAmong(allIndices.filter((index) => index >= resumePathIndex && withinRadius(index)))
    if (targetIndex === null) {
      targetIndex = nearestAmong(allIndices.filter(withinRadius))
    }
    if (targetIndex === null) return null

    const target = device.coordinates[targetIndex]
    return { lat: target.lat, lng: target.lng, index: targetIndex }
  }

  private createLinearTransitionPoints(
    from: { lat: number; lng: number },
    to: { lat: number; lng: number; plannedIndex: number },
    mode: ConnectorMode,
    targetPlannedIndex: number,
  ): ActualPathPoint[] {
    const distance = haversineMeters(from.lat, from.lng, to.lat, to.lng)
    const steps = Math.min(120, Math.max(1, Math.ceil(distance / 15)))
    const now = Date.now()
    const points: ActualPathPoint[] = []
    for (let i = 1; i <= steps; i += 1) {
      const ratio = i / steps
      points.push({
        lat: from.lat + (to.lat - from.lat) * ratio,
        lng: from.lng + (to.lng - from.lng) * ratio,
        timestamp: new Date(now + i * 60).toISOString(),
        mode,
        plannedIndex: i === steps ? targetPlannedIndex : null,
        name: `${CONNECTOR_LABELS[mode]} connector point`,
        speed: 0,
      })
    }
    return points
  }

  private async createRoadTransitionPoints(
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
    mode: ConnectorMode,
    targetPlannedIndex: number,
  ): Promise<ActualPathPoint[]> {
    try {
      const geometry = await this.fetchRoadGeometry(from, to)
      if (geometry.length === 0) return []
      const now = Date.now()
      return geometry.map((coord, index) => ({
        lat: coord.lat,
        lng: coord.lng,
        timestamp: new Date(now + (index + 1) * 70).toISOString(),
        mode,
        plannedIndex: index === geometry.length - 1 ? targetPlannedIndex : null,
        name: `${CONNECTOR_LABELS[mode]} road path point`,
        speed: 0,
      }))
    } catch (error) {
      this.onLog(`Road path lookup failed, using fallback connector: ${(error as Error).message}`)
      return []
    }
  }

  private async fetchRoadGeometry(
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
  ): Promise<Array<{ lat: number; lng: number }>> {
    const fromStr = `${from.lng.toFixed(6)},${from.lat.toFixed(6)}`
    const toStr = `${to.lng.toFixed(6)},${to.lat.toFixed(6)}`
    const url = `https://router.project-osrm.org/route/v1/driving/${fromStr};${toStr}?overview=full&geometries=geojson&steps=false`
    const response = await mapFetch(url)
    if (!response.ok) throw new Error(`OSRM HTTP ${response.status}`)
    const payload = await response.json()
    const routeCoords: Array<[number, number]> | undefined = payload?.routes?.[0]?.geometry?.coordinates
    if (!routeCoords || routeCoords.length === 0) throw new Error('No OSRM route geometry')

    const reduced: Array<{ lat: number; lng: number }> = []
    for (const [lng, lat] of routeCoords) {
      const current = { lat: Number(lat), lng: Number(lng) }
      if (reduced.length === 0) {
        reduced.push(current)
        continue
      }
      const prev = reduced[reduced.length - 1]
      const distance = haversineMeters(prev.lat, prev.lng, current.lat, current.lng)
      if (distance >= 10) reduced.push(current)
    }
    return reduced
  }

  getNextGeofenceForDevice(deviceId: string): NextGeofenceInfo | null {
    if (this.geofences.length === 0) return null
    const device = this.getDevice(deviceId)
    if (!device) return null
    const point = device.currentPoint ?? device.coordinates[device.currentIndex] ?? device.coordinates[0]
    if (!point) return null
    const majorRadius = this.geofenceRadiiMeters[0]
    const stateByGeofence = this.geofenceStates.get(deviceId) ?? {}
    const candidates = this.geofences
      .filter((g) => !stateByGeofence[g.id]?.[majorRadius]?.inside)
      .map((g) => ({
        name: g.name,
        distanceMeters: Math.round(haversineMeters(point.lat, point.lng, g.lat, g.lng)),
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
    return candidates[0] ?? null
  }

  getGeofenceEventsForDevice(deviceId: string): GeofenceEvent[] {
    return this.geofenceEventsByDevice.get(deviceId) ?? []
  }

  getCombinedGeofenceEvents(): GeofenceEvent[] {
    return this.devices.flatMap((d) => this.getGeofenceEventsForDevice(d.deviceId))
  }

  getSnapshot(): SimulationSnapshot {
    const totalDevices = this.devices.length
    const active = this.devices.filter((d) => d.status === 'active').length
    const completed = this.devices.filter((d) => d.status === 'completed').length
    const pausedCount = this.devices.filter((d) => d.status === 'paused').length
    const pointsSent = this.devices.reduce((sum, d) => sum + d.pointsSent, 0)
    const totalCoordinates = this.devices.reduce((sum, d) => sum + d.coordinates.length, 0)
    const completedCoordinates = this.devices.reduce(
      (sum, d) => sum + Math.min(d.currentIndex, d.coordinates.length),
      0,
    )
    const percent = totalCoordinates > 0 ? (completedCoordinates / totalCoordinates) * 100 : 0
    let etaMs: number | null = null
    if (this.running && this.startedAtMs && completedCoordinates > 0) {
      const elapsed = Date.now() - this.startedAtMs
      const projectedTotal = elapsed / (completedCoordinates / totalCoordinates)
      etaMs = Math.max(0, projectedTotal - elapsed)
    }

    const devices: DeviceSnapshot[] = this.devices.map((device) => ({
      deviceId: device.deviceId,
      status: device.status,
      currentIndex: device.currentIndex,
      plannedCount: device.coordinates.length,
      currentPointName:
        device.currentPoint?.name ??
        device.coordinates[Math.min(device.currentIndex, device.coordinates.length - 1)]?.name ??
        null,
      percent:
        device.coordinates.length > 0
          ? (Math.min(device.currentIndex, device.coordinates.length) / device.coordinates.length) * 100
          : 0,
      startedAt: device.startedAt,
      lastUpdate: device.lastUpdate,
      geofence: this.getDeviceGeofenceMetrics(device.deviceId),
      nextGeofence: this.getNextGeofenceForDevice(device.deviceId),
      speedMultiplier: device.speedMultiplier,
    }))

    return {
      running: this.running,
      paused: this.paused,
      playbackSpeed: this.playbackSpeed,
      totalDevices,
      active,
      completed,
      paused_: pausedCount,
      pointsSent,
      totalCoordinates,
      completedCoordinates,
      percent,
      etaMs,
      devices,
    }
  }

  private getDeviceGeofenceMetrics(deviceId: string): DeviceGeofenceMetrics {
    const stateByGeofence = this.geofenceStates.get(deviceId)
    const metrics: DeviceGeofenceMetrics = {}
    if (!stateByGeofence || this.geofences.length === 0) return metrics
    this.geofenceRadiiMeters.forEach((radius) => {
      let insideCount = 0
      let entries = 0
      let exits = 0
      let totalInsideMs = 0
      const activeGeofences: Array<{ id: string; name: string; distanceMeters: number | null }> = []
      this.geofences.forEach((g) => {
        const radiusState = stateByGeofence[g.id]?.[radius]
        if (!radiusState) return
        if (radiusState.inside) {
          insideCount += 1
          activeGeofences.push({ id: g.id, name: g.name, distanceMeters: radiusState.lastDistanceMeters })
        }
        entries += radiusState.entries
        exits += radiusState.exits
        totalInsideMs += radiusState.totalInsideMs
      })
      activeGeofences.sort((a, b) => (a.distanceMeters ?? Number.MAX_SAFE_INTEGER) - (b.distanceMeters ?? Number.MAX_SAFE_INTEGER))
      metrics[radius] = { insideCount, entries, exits, totalInsideMs, activeGeofences }
    })
    return metrics
  }

  private initializeGeofenceTracking() {
    this.geofenceStates = new Map()
    this.geofenceEventsByDevice = new Map()
    this.devices.forEach((device) => {
      const stateByGeofence: Record<string, Record<number, RadiusState>> = {}
      this.geofences.forEach((g) => {
        stateByGeofence[g.id] = {}
        this.geofenceRadiiMeters.forEach((radius) => {
          stateByGeofence[g.id][radius] = {
            inside: false,
            insideSince: null,
            entries: 0,
            exits: 0,
            totalInsideMs: 0,
            lastDistanceMeters: null,
          }
        })
      })
      this.geofenceStates.set(device.deviceId, stateByGeofence)
      this.geofenceEventsByDevice.set(device.deviceId, [])
    })
  }

  private trackGeofencePoint(deviceId: string, point: { lat: number; lng: number }, plannedIndex: number | null) {
    if (this.geofences.length === 0) return
    const stateByGeofence = this.geofenceStates.get(deviceId)
    if (!stateByGeofence) return
    const events = this.geofenceEventsByDevice.get(deviceId) ?? []
    const timestamp = new Date().toISOString()
    const timestampMs = Date.parse(timestamp)

    this.geofences.forEach((g) => {
      const distance = haversineMeters(point.lat, point.lng, g.lat, g.lng)
      this.geofenceRadiiMeters.forEach((radius) => {
        const radiusState = stateByGeofence[g.id]?.[radius]
        if (!radiusState) return
        const isInside = distance <= radius
        const wasInside = radiusState.inside
        radiusState.lastDistanceMeters = distance

        if (!wasInside && isInside) {
          radiusState.inside = true
          radiusState.insideSince = timestampMs
          radiusState.entries += 1
          events.push({
            deviceId,
            geofenceId: g.id,
            geofenceName: g.name,
            radiusMeters: radius,
            eventType: 'entry',
            timestamp,
            lat: point.lat,
            lng: point.lng,
            distanceMeters: Number(distance.toFixed(2)),
            plannedIndex,
            dwellMs: 0,
          })
        } else if (wasInside && !isInside) {
          const dwellMs = radiusState.insideSince ? Math.max(0, timestampMs - radiusState.insideSince) : 0
          radiusState.inside = false
          radiusState.insideSince = null
          radiusState.exits += 1
          radiusState.totalInsideMs += dwellMs
          events.push({
            deviceId,
            geofenceId: g.id,
            geofenceName: g.name,
            radiusMeters: radius,
            eventType: 'exit',
            timestamp,
            lat: point.lat,
            lng: point.lng,
            distanceMeters: Number(distance.toFixed(2)),
            plannedIndex,
            dwellMs,
          })
        }
      })
    })

    this.geofenceEventsByDevice.set(deviceId, events)
  }

  private finalizeOpenGeofenceSessionsForDevice(
    deviceId: string,
    fallbackPoint: (CoordinatePoint & { plannedIndex: number | null }) | null,
  ) {
    if (this.geofences.length === 0) return
    const stateByGeofence = this.geofenceStates.get(deviceId)
    if (!stateByGeofence) return
    const events = this.geofenceEventsByDevice.get(deviceId) ?? []
    const timestamp = new Date().toISOString()
    const timestampMs = Date.parse(timestamp)

    this.geofences.forEach((g) => {
      this.geofenceRadiiMeters.forEach((radius) => {
        const radiusState = stateByGeofence[g.id]?.[radius]
        if (!radiusState || !radiusState.inside) return
        const dwellMs = radiusState.insideSince ? Math.max(0, timestampMs - radiusState.insideSince) : 0
        radiusState.inside = false
        radiusState.insideSince = null
        radiusState.exits += 1
        radiusState.totalInsideMs += dwellMs
        events.push({
          deviceId,
          geofenceId: g.id,
          geofenceName: g.name,
          radiusMeters: radius,
          eventType: 'exit',
          timestamp,
          lat: fallbackPoint?.lat ?? 0,
          lng: fallbackPoint?.lng ?? 0,
          distanceMeters: radiusState.lastDistanceMeters ?? 0,
          plannedIndex: fallbackPoint?.plannedIndex ?? null,
          dwellMs,
          closedBy: 'simulation-end',
        })
      })
    })

    this.geofenceEventsByDevice.set(deviceId, events)
  }

  private finalizeAllGeofenceSessions() {
    this.devices.forEach((device) => {
      this.finalizeOpenGeofenceSessionsForDevice(device.deviceId, device.currentPoint)
    })
  }

  private completeDevice(device: DeviceRuntime) {
    this.clearTimer(device.deviceId)
    this.finalizeOpenGeofenceSessionsForDevice(device.deviceId, device.currentPoint)
    device.status = 'completed'
    this.onLog(`Device completed: ${device.deviceId}`)

    const unfinished = this.devices.some((d) => ['active', 'manual', 'paused'].includes(d.status))
    if (!unfinished && this.running) {
      this.running = false
      this.paused = false
      this.onLog('All devices completed')
    }
  }

  private tick(deviceId: string) {
    const device = this.getDevice(deviceId)
    if (!device || !this.running || this.paused || device.status !== 'active') return
    if (device.currentIndex >= device.coordinates.length) {
      this.completeDevice(device)
      return
    }

    const coord = device.coordinates[device.currentIndex]
    const timestamp = new Date().toISOString()
    const point = { ...coord, plannedIndex: device.currentIndex }

    device.currentPoint = point
    device.lastUpdate = timestamp
    device.pointsSent += 1
    device.actualPath.push({
      lat: coord.lat,
      lng: coord.lng,
      speed: coord.speed,
      timestamp,
      mode: 'planned',
      plannedIndex: device.currentIndex,
      name: coord.name,
    })
    this.trackGeofencePoint(device.deviceId, coord, device.currentIndex)

    if (!this.localOnly && this.sendPoint) {
      void this.sendPoint(device.deviceId, coord, { coordinateIndex: device.currentIndex }).catch((error: Error) => {
        this.onLog(`API send failed for ${device.deviceId}: ${error.message}`)
      })
    }

    device.currentIndex += 1

    if (device.currentIndex >= device.coordinates.length) {
      this.completeDevice(device)
      return
    }

    const delayMs = Math.max(50, Number(coord.duration || 3000) / (this.playbackSpeed * device.speedMultiplier))
    this.scheduleDevice(device.deviceId, delayMs)
  }

  private scheduleDevice(deviceId: string, delayMs: number) {
    this.clearTimer(deviceId)
    const timer = setTimeout(() => this.tick(deviceId), Math.max(10, delayMs))
    this.timers.set(deviceId, timer)
  }

  private clearTimer(deviceId: string) {
    const timer = this.timers.get(deviceId)
    if (timer) clearTimeout(timer)
    this.timers.delete(deviceId)
  }
}
