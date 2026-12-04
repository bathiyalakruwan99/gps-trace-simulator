import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import MapCanvas from './components/MapCanvas'
import ScenarioJsonGeneratorTab from './components/ScenarioJsonGeneratorTab'
import { SCENARIO_PRESETS } from './modules/scenario-engine/presets'
import {
  createFileName,
  downloadPerDeviceZip,
  downloadTextFile,
  parseImportedPayload,
  readFileJson,
  toCombinedJsonText,
  toSingleDeviceJsonText,
} from './modules/import-export/io'
import { searchOsmPlace } from './modules/map-ui/placeSearch'
import { parseRadiiInput } from './modules/geofence-manager/geofenceManager'
import { buildDeviceRange } from './modules/device-generator/deviceGenerator'
import { buildDeviceColorMap } from '../../utils/color'
import { useBuilderStore } from './store/useBuilderStore'
import type { BuilderTab, CombinedExport } from './types'

const tabs: Array<{ key: BuilderTab; label: string }> = [
  { key: 'route', label: 'Route' },
  { key: 'geofences', label: 'Geofences' },
  { key: 'devices', label: 'Devices' },
  { key: 'scenarios', label: 'Scenarios' },
  { key: 'device_paths', label: 'Device Paths' },
  { key: 'scenario_json_generator', label: 'Scenario JSON Generator' },
  { key: 'export', label: 'Export' },
]

function App() {
  const activeTab = useBuilderStore((state) => state.activeTab)
  const setActiveTab = useBuilderStore((state) => state.setActiveTab)
  const mapAddMode = useBuilderStore((state) => state.mapAddMode)
  const setMapAddMode = useBuilderStore((state) => state.setMapAddMode)
  const routeGenerationMode = useBuilderStore((state) => state.routeGenerationMode)
  const setRouteGenerationMode = useBuilderStore((state) => state.setRouteGenerationMode)
  const isGeneratingRoute = useBuilderStore((state) => state.isGeneratingRoute)
  const routePoints = useBuilderStore((state) => state.routePoints)
  const addRoutePoint = useBuilderStore((state) => state.addRoutePoint)
  const updateRoutePoint = useBuilderStore((state) => state.updateRoutePoint)
  const removeRoutePoint = useBuilderStore((state) => state.removeRoutePoint)
  const moveRoutePoint = useBuilderStore((state) => state.moveRoutePoint)
  const insertMidpointAfter = useBuilderStore((state) => state.insertMidpointAfter)
  const clearRoutePoints = useBuilderStore((state) => state.clearRoutePoints)
  const generateInterpolatedRoute = useBuilderStore((state) => state.generateInterpolatedRoute)
  const generatedCoordinates = useBuilderStore((state) => state.generatedCoordinates)

  const geofences = useBuilderStore((state) => state.geofences)
  const addGeofence = useBuilderStore((state) => state.addGeofence)
  const updateGeofence = useBuilderStore((state) => state.updateGeofence)
  const removeGeofence = useBuilderStore((state) => state.removeGeofence)
  const geofenceRadiiMeters = useBuilderStore((state) => state.geofenceRadiiMeters)
  const setGeofenceRadiiMeters = useBuilderStore((state) => state.setGeofenceRadiiMeters)

  const deviceIds = useBuilderStore((state) => state.deviceIds)
  const setVehicleInputText = useBuilderStore((state) => state.setVehicleInputText)
  const vehicleInputText = useBuilderStore((state) => state.vehicleInputText)
  const parseVehicleTextToList = useBuilderStore((state) => state.parseVehicleTextToList)
  const addDeviceIdsByRange = useBuilderStore((state) => state.addDeviceIdsByRange)
  const removeDeviceId = useBuilderStore((state) => state.removeDeviceId)
  const setDeviceIds = useBuilderStore((state) => state.setDeviceIds)

  const generatorOptions = useBuilderStore((state) => state.generatorOptions)
  const setGeneratorOptions = useBuilderStore((state) => state.setGeneratorOptions)
  const scenarioOptions = useBuilderStore((state) => state.scenarioOptions)
  const setScenarioOptions = useBuilderStore((state) => state.setScenarioOptions)
  const setScenarioPreset = useBuilderStore((state) => state.setScenarioPreset)
  const scenarioQueue = useBuilderStore((state) => state.scenarioQueue)
  const addScenarioToQueue = useBuilderStore((state) => state.addScenarioToQueue)
  const updateScenarioQueueItem = useBuilderStore((state) => state.updateScenarioQueueItem)
  const removeScenarioQueueItem = useBuilderStore((state) => state.removeScenarioQueueItem)
  const moveScenarioQueueItem = useBuilderStore((state) => state.moveScenarioQueueItem)
  const scenarioDescription = useBuilderStore((state) => state.scenarioDescription)
  const logs = useBuilderStore((state) => state.logs)
  const addLog = useBuilderStore((state) => state.addLog)

  const generatedPayload = useBuilderStore((state) => state.generatedPayload)
  const generatePayload = useBuilderStore((state) => state.generatePayload)
  const applyImportedCombinedPayload = useBuilderStore((state) => state.applyImportedCombinedPayload)
  const selectedPathDeviceIds = useBuilderStore((state) => state.selectedPathDeviceIds)
  const setSelectedPathDeviceIds = useBuilderStore((state) => state.setSelectedPathDeviceIds)
  const togglePathDeviceSelection = useBuilderStore((state) => state.togglePathDeviceSelection)
  const clearPathDeviceSelection = useBuilderStore((state) => state.clearPathDeviceSelection)
  const validationIssues = useBuilderStore((state) => state.validationIssues)
  const previewPretty = useBuilderStore((state) => state.previewPretty)
  const setPreviewPretty = useBuilderStore((state) => state.setPreviewPretty)
  const loadProjectConfig = useBuilderStore((state) => state.loadProjectConfig)
  const routeSearchQuery = useBuilderStore((state) => state.routeSearchQuery)
  const setRouteSearchQuery = useBuilderStore((state) => state.setRouteSearchQuery)
  const geofenceSearchQuery = useBuilderStore((state) => state.geofenceSearchQuery)
  const setGeofenceSearchQuery = useBuilderStore((state) => state.setGeofenceSearchQuery)

  const includeGeofencesInDeviceExports = useBuilderStore((state) => state.includeGeofencesInDeviceExports)
  const setIncludeGeofencesInDeviceExports = useBuilderStore((state) => state.setIncludeGeofencesInDeviceExports)
  const savedScenarios = useBuilderStore((state) => state.savedScenarios)
  const saveCurrentAsScenario = useBuilderStore((state) => state.saveCurrentAsScenario)
  const loadSavedScenario = useBuilderStore((state) => state.loadSavedScenario)
  const deleteSavedScenario = useBuilderStore((state) => state.deleteSavedScenario)
  const renameSavedScenario = useBuilderStore((state) => state.renameSavedScenario)

  const [rangePrefix, setRangePrefix] = useState('VAN-')
  const [rangeStart, setRangeStart] = useState(1)
  const [rangeEnd, setRangeEnd] = useState(30)
  const [rangePad, setRangePad] = useState(5)
  const [manualGeofenceName, setManualGeofenceName] = useState('')
  const [manualGeofenceLat, setManualGeofenceLat] = useState('')
  const [manualGeofenceLng, setManualGeofenceLng] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [deviceSearch, setDeviceSearch] = useState('')
  const [pathDeviceSearch, setPathDeviceSearch] = useState('')
  const [quickDeviceId, setQuickDeviceId] = useState('')
  const [scenarioTemplates, setScenarioTemplates] = useState<Array<{ name: string; options: typeof scenarioOptions }>>([])
  const projectFileInput = useRef<HTMLInputElement>(null)

  const previewJson = useMemo(() => {
    if (!generatedPayload) return '// Click "Generate JSON" to preview output.'
    return toCombinedJsonText(generatedPayload, previewPretty)
  }, [generatedPayload, previewPretty])

  const filteredRoutePoints = useMemo(() => {
    if (!routeSearchQuery.trim()) return routePoints
    const query = routeSearchQuery.toLowerCase()
    return routePoints.filter((point) => point.name.toLowerCase().includes(query))
  }, [routePoints, routeSearchQuery])

  const filteredGeofences = useMemo(() => {
    if (!geofenceSearchQuery.trim()) return geofences
    const query = geofenceSearchQuery.toLowerCase()
    return geofences.filter(
      (geofence) => geofence.name.toLowerCase().includes(query) || geofence.id.toLowerCase().includes(query),
    )
  }, [geofences, geofenceSearchQuery])

  const filteredDevices = useMemo(() => {
    if (!deviceSearch.trim()) return deviceIds
    const query = deviceSearch.toLowerCase()
    return deviceIds.filter((id) => id.toLowerCase().includes(query))
  }, [deviceIds, deviceSearch])

  const pathDevices = useMemo(() => generatedPayload?.devices ?? [], [generatedPayload])
  const devicePathColorMap = useMemo(
    () => buildDeviceColorMap(pathDevices.map((device) => device.deviceId)),
    [pathDevices],
  )
  const filteredPathDevices = useMemo(() => {
    if (!pathDeviceSearch.trim()) return pathDevices
    const query = pathDeviceSearch.toLowerCase()
    return pathDevices.filter((device) => device.deviceId.toLowerCase().includes(query))
  }, [pathDevices, pathDeviceSearch])

  const focusedPathDevice = useMemo(() => {
    const selectedDeviceId = selectedPathDeviceIds[selectedPathDeviceIds.length - 1]
    if (!selectedDeviceId) return null
    return pathDevices.find((device) => device.deviceId === selectedDeviceId) ?? null
  }, [pathDevices, selectedPathDeviceIds])

  async function handlePlaceSearchForRoute() {
    try {
      const input = window.prompt('Search place for route point')
      if (!input) return
      const result = await searchOsmPlace(input)
      if (!result) {
        addLog(`No route search result found for: ${input}`)
        return
      }
      addRoutePoint({
        name: routePoints.length === 0 ? 'Start' : `Stop ${routePoints.length + 1}`,
        lat: Number(result.lat.toFixed(6)),
        lng: Number(result.lng.toFixed(6)),
      })
      addLog(`Route point added from search: ${result.name}`)
    } catch (error) {
      addLog(`Route search failed: ${(error as Error).message}`)
    }
  }

  async function handlePlaceSearchForGeofence() {
    try {
      const input = window.prompt('Search place for geofence')
      if (!input) return
      const result = await searchOsmPlace(input)
      if (!result) {
        addLog(`No geofence search result found for: ${input}`)
        return
      }
      addGeofence({
        name: result.name.split(',')[0] || `Geofence ${geofences.length + 1}`,
        lat: Number(result.lat.toFixed(6)),
        lng: Number(result.lng.toFixed(6)),
      })
      addLog(`Geofence added from search: ${result.name}`)
    } catch (error) {
      addLog(`Geofence search failed: ${(error as Error).message}`)
    }
  }

  async function handleGenerate() {
    await generateInterpolatedRoute()
    const payload = generatePayload()
    if (payload) {
      addLog(`JSON generated for ${payload.devices.length} devices.`)
    }
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const raw = await readFileJson(file)
      const parsed = parseImportedPayload(raw)
      applyImportedCombinedPayload(parsed.combined)
      addLog(
        `Imported ${parsed.summary.sourceFormat} file: ${parsed.summary.devices} devices, ${parsed.summary.geofences} geofences.`,
      )
    } catch (error) {
      addLog(`Import failed: ${(error as Error).message}`)
    } finally {
      event.target.value = ''
    }
  }

  function handleExportCombined(overridePayload?: CombinedExport | null) {
    const payload = overridePayload ?? generatedPayload ?? generatePayload()
    if (!payload) return
    downloadTextFile(`${createFileName('combined-gps-data')}.json`, toCombinedJsonText(payload, previewPretty))
  }

  function handleExportSingleDevice(overridePayload?: CombinedExport | null) {
    const payload = overridePayload ?? generatedPayload ?? generatePayload()
    if (!payload) return
    const geofenceBundle = includeGeofencesInDeviceExports
      ? { geofenceRadiiMeters: payload.geofenceRadiiMeters, geofences: payload.geofences }
      : undefined
    downloadTextFile(
      `${createFileName('single-device-gps-data')}.json`,
      toSingleDeviceJsonText(payload.devices, previewPretty, geofenceBundle),
    )
  }

  async function handleExportPerDeviceZip(overridePayload?: CombinedExport | null) {
    const payload = overridePayload ?? generatedPayload ?? generatePayload()
    if (!payload) return
    const geofenceBundle = includeGeofencesInDeviceExports
      ? { geofenceRadiiMeters: payload.geofenceRadiiMeters, geofences: payload.geofences }
      : undefined
    await downloadPerDeviceZip(payload.devices, createFileName('gps-device'), geofenceBundle)
  }

  function handleSaveCurrentScenario() {
    const defaultName = `Scenario ${savedScenarios.length + 1}`
    const name = window.prompt('Name this saved scenario', defaultName)
    if (name === null) return
    saveCurrentAsScenario(name)
  }

  function handleRenameSavedScenario(id: string, currentName: string) {
    const name = window.prompt('Rename saved scenario', currentName)
    if (name === null) return
    renameSavedScenario(id, name)
  }

  function handleDeleteSavedScenario(id: string, name: string) {
    if (!window.confirm(`Delete saved scenario "${name}"? This cannot be undone.`)) return
    deleteSavedScenario(id)
  }

  function handleSaveProjectConfig() {
    const config = {
      routePoints,
      geofences,
      geofenceRadiiMeters,
      deviceIds,
      generatorOptions,
      scenarioOptions,
      scenarioQueue,
      generatedCoordinates,
    }
    downloadTextFile(`${createFileName('gps-project-config')}.json`, JSON.stringify(config, null, 2))
  }

  function handleLoadProjectConfig(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    file
      .text()
      .then((text) => JSON.parse(text))
      .then((config) => {
        loadProjectConfig(config)
        addLog('Project configuration loaded.')
      })
      .catch((error) => {
        addLog(`Project load failed: ${(error as Error).message}`)
      })
      .finally(() => {
        event.target.value = ''
      })
  }

  function handleSnapRouteEndsToGeofences() {
    if (routePoints.length < 2 || geofences.length === 0) return
    const startGeofence = geofences[0]
    const endGeofence = geofences[geofences.length - 1]
    updateRoutePoint(routePoints[0].id, { lat: startGeofence.lat, lng: startGeofence.lng, name: startGeofence.name })
    updateRoutePoint(routePoints[routePoints.length - 1].id, {
      lat: endGeofence.lat,
      lng: endGeofence.lng,
      name: endGeofence.name,
    })
    addLog('Snapped route start/end to first and last geofence.')
  }

  return (
    <div className='app-shell'>
      <header className='top-header'>
        <h1>Scenario Builder</h1>
        <p>Create device traces from routes, geofences, and scenario presets.</p>
      </header>

      <div className='workspace'>
        <aside className='left-panel'>
          <div className='tabs'>
            {tabs.map((tab) => (
              <button
                key={tab.key}
                className={`tab-btn ${activeTab === tab.key ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.key)}
                type='button'
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className='panel-section mode-toggle'>
            <label>Map Click Mode</label>
            <div className='inline-actions'>
              <button
                type='button'
                className={mapAddMode === 'route' ? 'btn active' : 'btn'}
                onClick={() => setMapAddMode('route')}
              >
                Add Route Point
              </button>
              <button
                type='button'
                className={mapAddMode === 'geofence' ? 'btn active' : 'btn'}
                onClick={() => setMapAddMode('geofence')}
              >
                Add Geofence
              </button>
            </div>
          </div>

          {activeTab === 'route' && (
            <div className='panel-section'>
              <h3>Route Builder</h3>
              <div className='inline-actions'>
                <button type='button' className='btn' onClick={handlePlaceSearchForRoute}>
                  Search & Add Point
                </button>
                <button type='button' className='btn' onClick={clearRoutePoints}>
                  Clear
                </button>
              </div>

              <label>
                Search Route Points
                <input value={routeSearchQuery} onChange={(event) => setRouteSearchQuery(event.target.value)} />
              </label>

              <div className='grid-2'>
                <label>
                  Density
                  <select
                    value={generatorOptions.density}
                    onChange={(event) => setGeneratorOptions({ density: event.target.value as 'sparse' | 'normal' | 'dense' })}
                  >
                    <option value='sparse'>Sparse</option>
                    <option value='normal'>Normal</option>
                    <option value='dense'>Dense</option>
                  </select>
                </label>
                <label>
                  Speed
                  <input
                    type='number'
                    value={generatorOptions.defaultSpeed}
                    min={0}
                    onChange={(event) => setGeneratorOptions({ defaultSpeed: Number(event.target.value) })}
                  />
                </label>
              </div>

              <label>
                Path Mode
                <select
                  value={routeGenerationMode}
                  onChange={(event) => setRouteGenerationMode(event.target.value as 'auto_road' | 'straight')}
                >
                  <option value='auto_road'>Auto-select Road Path (recommended)</option>
                  <option value='straight'>Straight Line Path</option>
                </select>
              </label>

              <label>
                Default Point Duration (ms)
                <input
                  type='number'
                  value={generatorOptions.defaultDurationMs}
                  min={0}
                  onChange={(event) => setGeneratorOptions({ defaultDurationMs: Number(event.target.value) })}
                />
              </label>

              <div className='inline-actions'>
                <button
                  type='button'
                  className='btn'
                  onClick={() => void generateInterpolatedRoute()}
                  disabled={isGeneratingRoute}
                >
                  {isGeneratingRoute ? 'Generating...' : routeGenerationMode === 'auto_road' ? 'Auto Select Road Path' : 'Interpolate Route'}
                </button>
                <button type='button' className='btn' onClick={handleSnapRouteEndsToGeofences}>
                  Snap Start/End to Geofences
                </button>
              </div>

              <div className='table-scroll'>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Lat</th>
                      <th>Lng</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRoutePoints.map((point) => {
                      const actualIndex = routePoints.findIndex((routePoint) => routePoint.id === point.id)
                      return (
                        <tr
                          key={point.id}
                          draggable
                          onDragStart={() => setDragIndex(actualIndex)}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={() => {
                            if (dragIndex === null) return
                            moveRoutePoint(dragIndex, actualIndex)
                            setDragIndex(null)
                          }}
                        >
                        <td>
                          <input value={point.name} onChange={(event) => updateRoutePoint(point.id, { name: event.target.value })} />
                        </td>
                        <td>
                          <input
                            type='number'
                            value={point.lat}
                            onChange={(event) => updateRoutePoint(point.id, { lat: Number(event.target.value) })}
                          />
                        </td>
                        <td>
                          <input
                            type='number'
                            value={point.lng}
                            onChange={(event) => updateRoutePoint(point.id, { lng: Number(event.target.value) })}
                          />
                        </td>
                        <td>
                          <div className='inline-actions'>
                            <button type='button' className='btn sm' onClick={() => insertMidpointAfter(actualIndex)}>
                              +Mid
                            </button>
                            <button type='button' className='btn sm danger' onClick={() => removeRoutePoint(point.id)}>
                              Delete
                            </button>
                          </div>
                        </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className='muted'>Interpolated points: {generatedCoordinates.length}</p>
            </div>
          )}

          {activeTab === 'geofences' && (
            <div className='panel-section'>
              <h3>Geofence Manager</h3>
              <div className='inline-actions'>
                <button type='button' className='btn' onClick={handlePlaceSearchForGeofence}>
                  Search & Add Geofence
                </button>
              </div>

              <label>
                Search Geofences
                <input value={geofenceSearchQuery} onChange={(event) => setGeofenceSearchQuery(event.target.value)} />
              </label>

              <div className='grid-3'>
                <label>
                  Name
                  <input value={manualGeofenceName} onChange={(event) => setManualGeofenceName(event.target.value)} />
                </label>
                <label>
                  Lat
                  <input value={manualGeofenceLat} onChange={(event) => setManualGeofenceLat(event.target.value)} />
                </label>
                <label>
                  Lng
                  <input value={manualGeofenceLng} onChange={(event) => setManualGeofenceLng(event.target.value)} />
                </label>
              </div>
              <div className='inline-actions'>
                <button
                  type='button'
                  className='btn'
                  onClick={() => {
                    if (!manualGeofenceName || !manualGeofenceLat || !manualGeofenceLng) return
                    addGeofence({
                      name: manualGeofenceName,
                      lat: Number(manualGeofenceLat),
                      lng: Number(manualGeofenceLng),
                    })
                    setManualGeofenceName('')
                    setManualGeofenceLat('')
                    setManualGeofenceLng('')
                  }}
                >
                  Add Manual Geofence
                </button>
                <button
                  type='button'
                  className='btn'
                  onClick={() => {
                    const fromRoute = routePoints[0]
                    if (!fromRoute) return
                    addGeofence({ name: fromRoute.name || `From Route ${geofences.length + 1}`, lat: fromRoute.lat, lng: fromRoute.lng })
                  }}
                >
                  Add from First Route Point
                </button>
              </div>

              <label>
                Geofence Radii (comma-separated meters)
                <input
                  value={geofenceRadiiMeters.join(', ')}
                  onChange={(event) => {
                    const radii = event.target.value
                      .split(',')
                      .map((value) => value.trim())
                      .join(',')
                    const parsed = parseRadiiInput(radii)
                    setGeofenceRadiiMeters(parsed)
                  }}
                />
              </label>

              <div className='table-scroll'>
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Name</th>
                      <th>Lat</th>
                      <th>Lng</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGeofences.map((geofence) => (
                      <tr key={geofence.id}>
                        <td>
                          <input value={geofence.id} onChange={(event) => updateGeofence(geofence.id, { id: event.target.value })} />
                        </td>
                        <td>
                          <input
                            value={geofence.name}
                            onChange={(event) => updateGeofence(geofence.id, { name: event.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type='number'
                            value={geofence.lat}
                            onChange={(event) => updateGeofence(geofence.id, { lat: Number(event.target.value) })}
                          />
                        </td>
                        <td>
                          <input
                            type='number'
                            value={geofence.lng}
                            onChange={(event) => updateGeofence(geofence.id, { lng: Number(event.target.value) })}
                          />
                        </td>
                        <td>
                          <button type='button' className='btn sm danger' onClick={() => removeGeofence(geofence.id)}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'devices' && (
            <div className='panel-section'>
              <h3>Vehicle / Device Generator</h3>
              <label>
                Quick Add Device ID
                <div className='inline-actions'>
                  <input
                    value={quickDeviceId}
                    placeholder='e.g. VAN-00031'
                    onChange={(event) => setQuickDeviceId(event.target.value)}
                  />
                  <button
                    type='button'
                    className='btn'
                    onClick={() => {
                      const value = quickDeviceId.trim()
                      if (!value) return
                      setDeviceIds([...deviceIds, value])
                      setQuickDeviceId('')
                    }}
                  >
                    Add
                  </button>
                </div>
              </label>
              <p className='field-hint'>Adds a single device ID straight to the pool below — for one-off additions.</p>

              <label>
                Paste device IDs (line, comma, or range like VAN-00001 to VAN-00030)
                <textarea value={vehicleInputText} onChange={(event) => setVehicleInputText(event.target.value)} rows={5} />
              </label>
              <div className='inline-actions'>
                <button type='button' className='btn' onClick={parseVehicleTextToList}>
                  Parse IDs
                </button>
                <button type='button' className='btn' onClick={() => setDeviceIds([])}>
                  Clear IDs
                </button>
              </div>
              <p className='field-hint'>
                Parse IDs turns the pasted text above into the actual device list — bring in an ID list from a spreadsheet or spec
                doc without retyping. Clear IDs empties the whole pool.
              </p>

              <div className='grid-4'>
                <label>
                  Prefix
                  <input value={rangePrefix} onChange={(event) => setRangePrefix(event.target.value)} />
                </label>
                <label>
                  Start
                  <input type='number' value={rangeStart} onChange={(event) => setRangeStart(Number(event.target.value))} />
                </label>
                <label>
                  End
                  <input type='number' value={rangeEnd} onChange={(event) => setRangeEnd(Number(event.target.value))} />
                </label>
                <label>
                  Pad
                  <input type='number' value={rangePad} onChange={(event) => setRangePad(Number(event.target.value))} />
                </label>
              </div>
              <p className='field-hint'>
                Generates a sequential batch without typing each one — e.g. Prefix "VAN-", Start 1, End 30, Pad 5 produces
                VAN-00001 … VAN-00030 (Pad = how many digits the number is zero-padded to). The "give me 500 devices" shortcut.
              </p>

              <button
                type='button'
                className='btn'
                onClick={() => {
                  const range = buildDeviceRange(rangePrefix, rangeStart, rangeEnd, rangePad)
                  addDeviceIdsByRange(rangePrefix, rangeStart, rangeEnd, rangePad)
                  addLog(`Generated ${range.length} IDs from prefix range.`)
                }}
              >
                Add Prefix Range
              </button>

              <div className='inline-toggles'>
                <label>
                  <input
                    type='checkbox'
                    checked={generatorOptions.randomizeSpeed}
                    onChange={(event) => setGeneratorOptions({ randomizeSpeed: event.target.checked })}
                  />
                  Randomize Speed
                </label>
                <p className='field-hint'>
                  Applies a random variation around the base speed per device, so 50 simulated vehicles look like 50 different
                  trucks instead of one clone repeated.
                </p>
                <label>
                  <input
                    type='checkbox'
                    checked={generatorOptions.randomizeTiming}
                    onChange={(event) => setGeneratorOptions({ randomizeTiming: event.target.checked })}
                  />
                  Randomize Timing
                </label>
                <p className='field-hint'>
                  Varies how long each device spends between points, so devices don't move in perfect lockstep — an obvious tell
                  that data is synthetic.
                </p>
                <label>
                  <input
                    type='checkbox'
                    checked={generatorOptions.randomizeDwellAtGeofence}
                    onChange={(event) => setGeneratorOptions({ randomizeDwellAtGeofence: event.target.checked })}
                  />
                  Randomize Dwell
                </label>
                <p className='field-hint'>
                  Varies dwell duration specifically at stops/geofences (independent of general timing) — real stop durations are
                  never identical.
                </p>
                <label>
                  <input
                    type='checkbox'
                    checked={generatorOptions.applyPathOffset}
                    onChange={(event) => setGeneratorOptions({ applyPathOffset: event.target.checked })}
                  />
                  Slight Path Offset
                </label>
                <p className='field-hint'>
                  Nudges each device's path sideways by the "Path Offset (meters)" distance below, so overlapping devices on the
                  same route don't render as the exact same GPS point.
                </p>
                <label>
                  <input
                    type='checkbox'
                    checked={generatorOptions.reverseDirectionAlternate}
                    onChange={(event) => setGeneratorOptions({ reverseDirectionAlternate: event.target.checked })}
                  />
                  Alternate Reverse Direction
                </label>
                <p className='field-hint'>
                  Every other device in the pool travels the same route backwards — simulates return-trip / opposite-direction
                  traffic without building a second route.
                </p>
              </div>

              <div className='grid-2'>
                <label>
                  Start Offset / Device (ms)
                  <input
                    type='number'
                    value={generatorOptions.perDeviceStartOffsetMs}
                    onChange={(event) => setGeneratorOptions({ perDeviceStartOffsetMs: Number(event.target.value) })}
                  />
                </label>
                <label>
                  Path Offset (meters)
                  <input
                    type='number'
                    value={generatorOptions.pathOffsetMeters}
                    onChange={(event) => setGeneratorOptions({ pathOffsetMeters: Number(event.target.value) })}
                  />
                </label>
              </div>
              <p className='field-hint'>
                Start Offset staggers when each device begins moving (device 2 starts N ms after device 1, etc.) so they don't all
                report their first point at the identical timestamp, and so the initial burst of API calls is spread out instead of
                hitting the backend all at once. Path Offset controls how far apart the "Slight Path Offset" lanes above are.
              </p>

              <div className='inline-toggles'>
                <label>
                  <input
                    type='checkbox'
                    checked={generatorOptions.insertRandomStops}
                    onChange={(event) => setGeneratorOptions({ insertRandomStops: event.target.checked })}
                  />
                  Insert Random Stops
                </label>
              </div>
              <div className='grid-3'>
                <label>
                  Stops per Device
                  <input
                    type='number'
                    min={0}
                    disabled={!generatorOptions.insertRandomStops}
                    value={generatorOptions.randomStopCount}
                    onChange={(event) => setGeneratorOptions({ randomStopCount: Number(event.target.value) })}
                  />
                </label>
                <label>
                  Min Duration (min)
                  <input
                    type='number'
                    min={0}
                    disabled={!generatorOptions.insertRandomStops}
                    value={generatorOptions.randomStopMinMinutes}
                    onChange={(event) => setGeneratorOptions({ randomStopMinMinutes: Number(event.target.value) })}
                  />
                </label>
                <label>
                  Max Duration (min)
                  <input
                    type='number'
                    min={0}
                    disabled={!generatorOptions.insertRandomStops}
                    value={generatorOptions.randomStopMaxMinutes}
                    onChange={(event) => setGeneratorOptions({ randomStopMaxMinutes: Number(event.target.value) })}
                  />
                </label>
              </div>
              <p className='field-hint'>
                Adds extra 0-speed stops at random points along each vehicle's path (not the start/end, which are already forced
                to 0) — each with its own random duration between Min and Max Duration. Positions and durations are randomized
                independently per device, so vehicles don't all stop in the same place for the same length of time. Off by
                default; turn on and set Stops per Device above 0 to use it.
              </p>

              <div className='chips'>
                <input
                  placeholder='Search devices...'
                  value={deviceSearch}
                  onChange={(event) => setDeviceSearch(event.target.value)}
                />
                {filteredDevices.map((id) => (
                  <button key={id} className='chip' type='button' onClick={() => removeDeviceId(id)}>
                    {id} ✕
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'scenarios' && (
            <div className='panel-section'>
              <h3>Scenario Settings</h3>
              <div className='scenario-grid'>
                {SCENARIO_PRESETS.map((preset) => (
                  <button
                    type='button'
                    key={preset.key}
                    className={`scenario-card ${scenarioOptions.preset === preset.key ? 'active' : ''}`}
                    onClick={() => setScenarioPreset(preset.key)}
                  >
                    <strong>{preset.title}</strong>
                    <span>{preset.description}</span>
                  </button>
                ))}
              </div>

              <div className='grid-2'>
                <label>
                  Unplanned Stop Location
                  <select
                    value={scenarioOptions.unplannedStopLocation}
                    onChange={(event) =>
                      setScenarioOptions({ unplannedStopLocation: event.target.value as 'inside_geofence' | 'outside_geofence' })
                    }
                  >
                    <option value='inside_geofence'>Inside Geofence</option>
                    <option value='outside_geofence'>Outside Geofence</option>
                  </select>
                </label>
                <label>
                  Unplanned Stop Minutes (must be &gt; 7)
                  <input
                    type='number'
                    min={8}
                    value={scenarioOptions.unplannedStopDurationMinutes}
                    onChange={(event) =>
                      setScenarioOptions({ unplannedStopDurationMinutes: Math.max(8, Number(event.target.value)) })
                    }
                  />
                </label>
              </div>

              <div className='grid-3'>
                <label>
                  Revisit Count
                  <input
                    type='number'
                    min={1}
                    value={scenarioOptions.revisitCount}
                    onChange={(event) => setScenarioOptions({ revisitCount: Math.max(1, Number(event.target.value)) })}
                  />
                </label>
                <label>
                  Long Stop Minutes
                  <input
                    type='number'
                    min={1}
                    value={scenarioOptions.longStopMinutes}
                    onChange={(event) => setScenarioOptions({ longStopMinutes: Math.max(1, Number(event.target.value)) })}
                  />
                </label>
                <label>
                  Short Dwell Seconds
                  <input
                    type='number'
                    min={1}
                    value={scenarioOptions.shortDwellSeconds}
                    onChange={(event) => setScenarioOptions({ shortDwellSeconds: Math.max(1, Number(event.target.value)) })}
                  />
                </label>
              </div>

              <div className='inline-toggles'>
                <span className='muted'>Scenario Randomization</span>
                <label>
                  <input
                    type='checkbox'
                    checked={scenarioOptions.randomizePlacement}
                    onChange={(event) => setScenarioOptions({ randomizePlacement: event.target.checked })}
                  />
                  Randomize insertion places
                </label>
              </div>

              <div className='inline-actions'>
                <button type='button' className='btn primary' onClick={addScenarioToQueue}>
                  Add Scenario To Queue
                </button>
                <button
                  type='button'
                  className='btn'
                  onClick={() => {
                    const templateName = `${scenarioOptions.preset}-${scenarioTemplates.length + 1}`
                    setScenarioTemplates((prev) => [...prev, { name: templateName, options: { ...scenarioOptions } }])
                    addLog(`Scenario cloned as template: ${templateName}`)
                  }}
                >
                  Clone Scenario
                </button>
                {scenarioTemplates.length > 0 && (
                  <select
                    onChange={(event) => {
                      const template = scenarioTemplates.find((item) => item.name === event.target.value)
                      if (!template) return
                      setScenarioOptions(template.options)
                      addLog(`Scenario template applied: ${template.name}`)
                    }}
                    defaultValue=''
                  >
                    <option value='' disabled>
                      Apply template...
                    </option>
                    {scenarioTemplates.map((template) => (
                      <option key={template.name} value={template.name}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className='notes-list'>
                <h4>Scenario Queue (applies into one final JSON)</h4>
                {scenarioQueue.length === 0 ? (
                  <p className='muted'>No queued scenarios. Add scenarios above.</p>
                ) : (
                  <div className='scenario-queue'>
                    {scenarioQueue.map((item, index) => (
                      <div key={item.id} className='scenario-queue-item'>
                        <div className='inline-actions'>
                          <strong>
                            {index + 1}. {item.name}
                          </strong>
                          <label className='inline-toggle'>
                            <input
                              type='checkbox'
                              checked={item.enabled}
                              onChange={(event) => updateScenarioQueueItem(item.id, { enabled: event.target.checked })}
                            />
                            Enabled
                          </label>
                        </div>

                        <div className='grid-3'>
                          <label>
                            Preset
                            <select
                              value={item.preset}
                              onChange={(event) =>
                                updateScenarioQueueItem(item.id, {
                                  preset: event.target.value as typeof item.preset,
                                  options: { ...item.options, preset: event.target.value as typeof item.preset },
                                })
                              }
                            >
                              {SCENARIO_PRESETS.map((preset) => (
                                <option key={preset.key} value={preset.key}>
                                  {preset.title}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Apply Mode
                            <select
                              value={item.applyMode}
                              onChange={(event) =>
                                updateScenarioQueueItem(item.id, {
                                  applyMode: event.target.value as 'stacked' | 'independent',
                                })
                              }
                            >
                              <option value='stacked'>Stacked (mutate current route)</option>
                              <option value='independent'>Independent (append from base)</option>
                            </select>
                          </label>
                          <label>
                            Repeat Count
                            <input
                              type='number'
                              min={1}
                              value={item.repeatCount}
                              onChange={(event) =>
                                updateScenarioQueueItem(item.id, { repeatCount: Math.max(1, Number(event.target.value)) })
                              }
                            />
                          </label>
                        </div>

                        <div className='grid-3'>
                          <label>
                            Device Scope
                            <select
                              value={item.deviceScope}
                              onChange={(event) =>
                                updateScenarioQueueItem(item.id, {
                                  deviceScope: event.target.value as 'all' | 'random_percent' | 'selected_devices',
                                })
                              }
                            >
                              <option value='all'>All Devices</option>
                              <option value='random_percent'>Random Device %</option>
                              <option value='selected_devices'>Selected Devices Only</option>
                            </select>
                          </label>
                          <label>
                            Random Device %
                            <input
                              type='number'
                              min={1}
                              max={100}
                              value={item.randomDevicePercent}
                              disabled={item.deviceScope !== 'random_percent'}
                              onChange={(event) =>
                                updateScenarioQueueItem(item.id, {
                                  randomDevicePercent: Math.min(100, Math.max(1, Number(event.target.value))),
                                })
                              }
                            />
                          </label>
                          <label>
                            Selected Device IDs (comma)
                            <input
                              value={item.selectedDeviceIds.join(', ')}
                              disabled={item.deviceScope !== 'selected_devices'}
                              onChange={(event) =>
                                updateScenarioQueueItem(item.id, {
                                  selectedDeviceIds: event.target.value
                                    .split(',')
                                    .map((value) => value.trim())
                                    .filter(Boolean),
                                })
                              }
                            />
                          </label>
                        </div>

                        <div className='inline-actions'>
                          <button
                            type='button'
                            className='btn sm'
                            disabled={index === 0}
                            onClick={() => moveScenarioQueueItem(index, index - 1)}
                          >
                            ↑
                          </button>
                          <button
                            type='button'
                            className='btn sm'
                            disabled={index === scenarioQueue.length - 1}
                            onClick={() => moveScenarioQueueItem(index, index + 1)}
                          >
                            ↓
                          </button>
                          <button type='button' className='btn sm danger' onClick={() => removeScenarioQueueItem(item.id)}>
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className='notes-list'>
                <h4>Scenario Change Notes</h4>
                {scenarioDescription.length === 0 ? (
                  <p className='muted'>Generate JSON to see exact scenario changes and additions.</p>
                ) : (
                  <ul>
                    {scenarioDescription.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {activeTab === 'device_paths' && (
            <div className='panel-section'>
              <h3>Device Paths</h3>
              {pathDevices.length === 0 ? (
                <p className='muted'>Generate or import JSON first to view per-device coordinates and paths.</p>
              ) : (
                <>
                  <label>
                    Search Device IDs
                    <input value={pathDeviceSearch} onChange={(event) => setPathDeviceSearch(event.target.value)} />
                  </label>

                  <div className='inline-actions'>
                    <button
                      type='button'
                      className='btn'
                      onClick={() => setSelectedPathDeviceIds(filteredPathDevices.map((device) => device.deviceId))}
                    >
                      Select Filtered
                    </button>
                    <button type='button' className='btn' onClick={clearPathDeviceSelection}>
                      Clear Selection
                    </button>
                    <span className='muted'>
                      Selected: {selectedPathDeviceIds.length}/{pathDevices.length}
                    </span>
                  </div>

                  <div className='table-scroll'>
                    <table>
                      <thead>
                        <tr>
                          <th>Show</th>
                          <th>Color</th>
                          <th>Device ID</th>
                          <th>Coordinates</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPathDevices.map((device) => {
                          const selected = selectedPathDeviceIds.includes(device.deviceId)
                          return (
                            <tr
                              key={device.deviceId}
                              className={selected ? 'device-path-row selected' : 'device-path-row'}
                              onClick={() => togglePathDeviceSelection(device.deviceId)}
                            >
                              <td>
                                <input
                                  type='checkbox'
                                  checked={selected}
                                  onChange={() => togglePathDeviceSelection(device.deviceId)}
                                  onClick={(event) => event.stopPropagation()}
                                />
                              </td>
                              <td>
                                <span
                                  className='device-color-dot'
                                  style={{ backgroundColor: devicePathColorMap.get(device.deviceId) ?? '#94a3b8' }}
                                  title={devicePathColorMap.get(device.deviceId) ?? ''}
                                />
                              </td>
                              <td>{device.deviceId}</td>
                              <td>{device.coordinates.length}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {focusedPathDevice ? (
                    <>
                      <h4>Coordinates: {focusedPathDevice.deviceId}</h4>
                      <div className='table-scroll'>
                        <table>
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Lat</th>
                              <th>Lng</th>
                              <th>Duration</th>
                              <th>Speed</th>
                            </tr>
                          </thead>
                          <tbody>
                            {focusedPathDevice.coordinates.map((coordinate, index) => (
                              <tr key={`${focusedPathDevice.deviceId}-coord-${index}`}>
                                <td>{index + 1}</td>
                                <td>{coordinate.lat}</td>
                                <td>{coordinate.lng}</td>
                                <td>{coordinate.duration}</td>
                                <td>{coordinate.speed}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : (
                    <p className='muted'>Select a device to view full coordinates and draw path arrows on the map.</p>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'scenario_json_generator' && <ScenarioJsonGeneratorTab />}

          {activeTab === 'export' && (
            <div className='panel-section'>
              <h3>Export / Import</h3>
              <div className='inline-actions'>
                <button type='button' className='btn primary' onClick={() => void handleGenerate()}>
                  Generate JSON
                </button>
                <button type='button' className='btn' onClick={() => handleExportCombined()}>
                  Export Combined JSON
                </button>
                <button type='button' className='btn' onClick={() => handleExportSingleDevice()}>
                  Export Single-device JSON
                </button>
                <button type='button' className='btn' onClick={() => void handleExportPerDeviceZip()}>
                  Export Per-device ZIP
                </button>
              </div>

              <div className='inline-toggles'>
                <label>
                  <input
                    type='checkbox'
                    checked={includeGeofencesInDeviceExports}
                    onChange={(event) => setIncludeGeofencesInDeviceExports(event.target.checked)}
                  />
                  Include geofences in Single-device JSON / Per-device ZIP
                </label>
                <p className='field-hint'>
                  Off by default: those two exports produce a bare device array with no geofence data, matching the
                  original legacy format. Turn this on to bundle geofenceRadiiMeters + geofences into those files too,
                  so a simulator loading them can still draw the geofence circles.
                </p>
              </div>

              <div className='inline-actions'>
                <button type='button' className='btn' onClick={handleSaveProjectConfig}>
                  Save Project Config
                </button>
                <button type='button' className='btn' onClick={() => projectFileInput.current?.click()}>
                  Load Project Config
                </button>
                <input ref={projectFileInput} type='file' accept='.json' hidden onChange={handleLoadProjectConfig} />
              </div>

              <label className='file-upload'>
                Import Existing JSON (combined or single-device)
                <input type='file' accept='.json' onChange={handleImportFile} />
              </label>

              <h3>Saved Paths</h3>
              <p className='field-hint'>
                Keeps generated paths in this browser so you can come back later, re-download with any export option,
                or load one back into the editor to tweak and re-save.
              </p>
              <div className='inline-actions'>
                <button type='button' className='btn' onClick={handleSaveCurrentScenario}>
                  Save Current as New
                </button>
              </div>

              {savedScenarios.length === 0 ? (
                <p className='muted'>No saved paths yet. Generate a path, then click "Save Current as New".</p>
              ) : (
                <div className='table-scroll'>
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Saved</th>
                        <th>Devices</th>
                        <th>Geofences</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {savedScenarios.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.name}</td>
                          <td>{new Date(entry.createdAt).toLocaleString()}</td>
                          <td>{entry.payload?.devices.length ?? 0}</td>
                          <td>{entry.payload?.geofences.length ?? 0}</td>
                          <td>
                            <div className='inline-actions'>
                              <button type='button' className='btn sm' onClick={() => loadSavedScenario(entry.id)}>
                                Load to Edit
                              </button>
                              <button type='button' className='btn sm' onClick={() => handleExportCombined(entry.payload)}>
                                Combined
                              </button>
                              <button type='button' className='btn sm' onClick={() => handleExportSingleDevice(entry.payload)}>
                                Single-device
                              </button>
                              <button type='button' className='btn sm' onClick={() => void handleExportPerDeviceZip(entry.payload)}>
                                ZIP
                              </button>
                              <button
                                type='button'
                                className='btn sm'
                                onClick={() => handleRenameSavedScenario(entry.id, entry.name)}
                              >
                                Rename
                              </button>
                              <button
                                type='button'
                                className='btn sm danger'
                                onClick={() => handleDeleteSavedScenario(entry.id, entry.name)}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </aside>

        <section className='map-area'>
          <MapCanvas />
        </section>

        <aside className='right-panel'>
          <div className='panel-section'>
            <div className='inline-actions'>
              <h3>JSON Preview</h3>
              <label className='inline-toggle'>
                <input
                  type='checkbox'
                  checked={previewPretty}
                  onChange={(event) => setPreviewPretty(event.target.checked)}
                />
                Pretty format
              </label>
            </div>
            <pre className='json-preview'>{previewJson}</pre>
          </div>

          <div className='panel-section'>
            <h3>Validation</h3>
            {validationIssues.length === 0 ? (
              <p className='ok'>No validation issues.</p>
            ) : (
              <ul className='issues'>
                {validationIssues.map((issue, idx) => (
                  <li key={`${issue.message}-${idx}`} className={issue.type}>
                    [{issue.type}] {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className='panel-section'>
            <h3>Generation Logs</h3>
            <div className='logs'>
              {logs.length === 0 ? (
                <p className='muted'>Logs will appear here.</p>
              ) : (
                logs.map((log) => <div key={log}>{log}</div>)
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

export default App
