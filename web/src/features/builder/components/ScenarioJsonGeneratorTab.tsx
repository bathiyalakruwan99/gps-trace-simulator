import { useMemo, useState } from 'react'
import { useBuilderStore } from '../store/useBuilderStore'
import {
  createFileName,
  downloadJsonFilesZip,
  downloadTextFile,
  toCombinedJsonText,
  toSingleDeviceJsonText,
} from '../modules/import-export/io'
import {
  autoLabelsForGeofences,
  generateMixedScenarioCombinedJson,
  generateScenarioJsonFiles,
  parsePlannedRouteInput,
  routeString,
  SCENARIO_JSON_OPTIONS,
} from '../modules/scenario-json-generator/generator'
import type {
  ScenarioDeviceAssignment,
  ScenarioJsonPreviewFile,
  ScenarioJsonType,
  ScenarioStopConfig,
  StopLabel,
  StopMarkerType,
} from '../types'

const STOP_MARKER_OPTIONS: Array<{ value: StopMarkerType; label: string }> = [
  { value: 'normal', label: 'Normal stop' },
  { value: 'short_stop', label: 'Short stop' },
  { value: 'revisit', label: 'Revisit' },
  { value: 'unplanned', label: 'Unplanned stop' },
  { value: 'repeated', label: 'Repeated stop' },
  { value: 'return_point', label: 'Return point' },
  { value: 'split_point', label: 'Split point' },
]

function initialScenarioSelection(): Record<ScenarioJsonType, boolean> {
  return {
    planned_normal: true,
    short_stop: false,
    unplanned_stop: false,
    incomplete_with_repeat: false,
    out_of_sequence: false,
    same_location_multiple: false,
    multi_activity_same_location: false,
    revisit: false,
    return_early: false,
    full_return: false,
    soft_start: false,
    reassignment_split: false,
  }
}

function initialScenarioAssignments(): Record<ScenarioJsonType, ScenarioDeviceAssignment> {
  const assignments = {} as Record<ScenarioJsonType, ScenarioDeviceAssignment>
  SCENARIO_JSON_OPTIONS.forEach((scenario) => {
    assignments[scenario.key] = { applyAllDevices: true, deviceIds: [] }
  })
  return assignments
}

function labelMapFromGeofences(geofenceIds: string[]): Partial<Record<StopLabel, string>> {
  const mapping: Partial<Record<StopLabel, string>> = {}
  const labels = autoLabelsForGeofences(geofenceIds.length)
  labels.forEach((label, index) => {
    if (geofenceIds[index]) mapping[label] = geofenceIds[index]
  })
  return mapping
}

export default function ScenarioJsonGeneratorTab() {
  const geofences = useBuilderStore((state) => state.geofences)
  const geofenceRadiiMeters = useBuilderStore((state) => state.geofenceRadiiMeters)
  const deviceIds = useBuilderStore((state) => state.deviceIds)
  const generatedPayload = useBuilderStore((state) => state.generatedPayload)
  const applyImportedCombinedPayload = useBuilderStore((state) => state.applyImportedCombinedPayload)
  const setSelectedPathDeviceIds = useBuilderStore((state) => state.setSelectedPathDeviceIds)
  const setActiveTab = useBuilderStore((state) => state.setActiveTab)

  const candidateDeviceIds = useMemo(() => {
    if (deviceIds.length > 0) return deviceIds
    return generatedPayload?.devices.map((device) => device.deviceId) ?? []
  }, [deviceIds, generatedPayload])
  const availableLabels = useMemo(() => autoLabelsForGeofences(geofences.length), [geofences.length])
  const autoLabelGeofenceMap = useMemo(() => labelMapFromGeofences(geofences.map((item) => item.id)), [geofences])

  const [labelGeofenceMap, setLabelGeofenceMap] = useState<Partial<Record<StopLabel, string>>>(() =>
    labelMapFromGeofences(geofences.map((item) => item.id)),
  )
  const mergedLabelGeofenceMap = useMemo(
    () => ({ ...autoLabelGeofenceMap, ...labelGeofenceMap }),
    [autoLabelGeofenceMap, labelGeofenceMap],
  )
  const [plannedRouteInput, setPlannedRouteInput] = useState('A > B > C > D')
  const [scenarioSelection, setScenarioSelection] = useState<Record<ScenarioJsonType, boolean>>(initialScenarioSelection)
  const [applyAllDevices, setApplyAllDevices] = useState(true)
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([])
  const [scenarioDeviceAssignments, setScenarioDeviceAssignments] = useState<Record<ScenarioJsonType, ScenarioDeviceAssignment>>(
    initialScenarioAssignments,
  )
  const [stopConfigByLabel, setStopConfigByLabel] = useState<Record<StopLabel, ScenarioStopConfig>>({})
  const [unplannedMode, setUnplannedMode] = useState<'inside' | 'outside' | 'both'>('inside')
  const [unplannedRepeatCount, setUnplannedRepeatCount] = useState(1)
  const [unplannedDurationMs, setUnplannedDurationMs] = useState(7 * 60_000)
  const [unplannedSpeed, setUnplannedSpeed] = useState(2)
  const [splitPointLabel, setSplitPointLabel] = useState<StopLabel>('B')
  const [files, setFiles] = useState<ScenarioJsonPreviewFile[]>([])
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [mixedWarnings, setMixedWarnings] = useState<string[]>([])

  const selectedScenarios = useMemo(
    () => SCENARIO_JSON_OPTIONS.filter((item) => scenarioSelection[item.key]).map((item) => item.key),
    [scenarioSelection],
  )

  const selectedFiles = useMemo(() => files.filter((file) => selectedFileIds.includes(file.id)), [files, selectedFileIds])
  const devicePool = useMemo(
    () => (applyAllDevices ? candidateDeviceIds : selectedDeviceIds),
    [applyAllDevices, candidateDeviceIds, selectedDeviceIds],
  )

  function updateLabelMapping(label: StopLabel, geofenceId: string) {
    setLabelGeofenceMap((current) => ({ ...current, [label]: geofenceId || undefined }))
  }

  function updateStopConfig(label: StopLabel, patch: Partial<ScenarioStopConfig>) {
    setStopConfigByLabel((current) => ({
      ...current,
      [label]: { ...(current[label] ?? { markerType: 'normal' as StopMarkerType }), ...patch },
    }))
  }

  function toggleScenario(key: ScenarioJsonType) {
    setScenarioSelection((current) => ({ ...current, [key]: !current[key] }))
  }

  function toggleDevice(deviceId: string) {
    setSelectedDeviceIds((current) => (current.includes(deviceId) ? current.filter((id) => id !== deviceId) : [...current, deviceId]))
  }

  function togglePreviewFile(fileId: string) {
    setSelectedFileIds((current) => (current.includes(fileId) ? current.filter((id) => id !== fileId) : [...current, fileId]))
  }

  function updateScenarioAssignment(key: ScenarioJsonType, patch: Partial<ScenarioDeviceAssignment>) {
    setScenarioDeviceAssignments((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }))
  }

  function toggleScenarioDevice(key: ScenarioJsonType, deviceId: string) {
    setScenarioDeviceAssignments((current) => {
      const assignment = current[key]
      const nextIds = assignment.deviceIds.includes(deviceId)
        ? assignment.deviceIds.filter((id) => id !== deviceId)
        : [...assignment.deviceIds, deviceId]
      return {
        ...current,
        [key]: {
          ...assignment,
          deviceIds: nextIds,
        },
      }
    })
  }

  async function handleGeneratePreview() {
    const plannedRoute = parsePlannedRouteInput(plannedRouteInput, availableLabels)
    setIsGenerating(true)
    try {
      const result = await generateScenarioJsonFiles({
        geofences,
        geofenceRadiiMeters,
        labelGeofenceMap: mergedLabelGeofenceMap,
        plannedRoute,
        selectedScenarios,
        allDeviceIds: devicePool,
        scenarioDeviceAssignments,
        stopConfigByLabel,
        unplannedSettings: {
          mode: unplannedMode,
          repeatCount: unplannedRepeatCount,
          durationMs: unplannedDurationMs,
          speed: unplannedSpeed,
        },
        splitPointLabel,
      })
      setErrors(result.errors)
      setFiles(result.files)
      setSelectedFileIds(result.files.map((file) => file.id))
      setMixedWarnings([])
    } finally {
      setIsGenerating(false)
    }
  }

  async function handleExportCombinedZip() {
    if (selectedFiles.length === 0) return
    await downloadJsonFilesZip(
      selectedFiles.map((file) => ({
        fileName: file.fileName,
        content: toCombinedJsonText(file.payload, true),
      })),
      `${createFileName('scenario_combined')}.zip`,
    )
  }

  async function handleExportSingleDeviceZip() {
    if (selectedFiles.length === 0) return
    const filesForZip: Array<{ fileName: string; content: string }> = []
    selectedFiles.forEach((file) => {
      file.payload.devices.forEach((device) => {
        filesForZip.push({
          fileName: file.fileName.replace('.json', `_${device.deviceId}.json`),
          content: toSingleDeviceJsonText([device], true),
        })
      })
    })
    await downloadJsonFilesZip(filesForZip, `${createFileName('scenario_single_device')}.zip`)
  }

  async function handleExportOneMixedJson() {
    const plannedRoute = parsePlannedRouteInput(plannedRouteInput, availableLabels)
    setIsGenerating(true)
    try {
      const result = await generateMixedScenarioCombinedJson({
        geofences,
        geofenceRadiiMeters,
        labelGeofenceMap: mergedLabelGeofenceMap,
        plannedRoute,
        selectedScenarios,
        allDeviceIds: devicePool,
        scenarioDeviceAssignments,
        stopConfigByLabel,
        unplannedSettings: {
          mode: unplannedMode,
          repeatCount: unplannedRepeatCount,
          durationMs: unplannedDurationMs,
          speed: unplannedSpeed,
        },
        splitPointLabel,
      })

      if (result.errors.length > 0 || !result.output) {
        setErrors(result.errors)
        return
      }

      setErrors([])
      setMixedWarnings(result.output.warnings)
      downloadTextFile(result.output.fileName, toCombinedJsonText(result.output.payload, true))
    } finally {
      setIsGenerating(false)
    }
  }

  return (
    <div className='panel-section'>
      <h3>Scenario JSON Generator</h3>

      <div className='grid-2'>
        <label>
          Planned Route Labels
          <input value={plannedRouteInput} onChange={(event) => setPlannedRouteInput(event.target.value)} placeholder='A > B > C > D > E ...' />
        </label>
        <label>
          Split Point Label
          <select value={splitPointLabel} onChange={(event) => setSplitPointLabel(event.target.value as StopLabel)}>
            {availableLabels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className='field-hint'>
        Planned Route Labels is the trip's intended stop order — every scenario is measured against this exact sequence (e.g.
        "Out-of-sequence" is defined as deviating from it). Split Point Label only matters for the Reassignment Split scenario:
        it marks which stop the route forks at, simulating a mid-route handoff to a different vehicle/driver.
      </p>

      <h4>Map Geofences to Labels (auto from geofences)</h4>
      <p className='field-hint'>
        Ties each letter in the Planned Route to a real geofence (an actual lat/lng zone from the Geofences tab) — this is what
        turns an abstract "B" into a place the simulator can physically drive to.
      </p>
      <div className='inline-actions'>
        <button
          type='button'
          className='btn sm'
          onClick={() => setLabelGeofenceMap(labelMapFromGeofences(geofences.map((item) => item.id)))}
        >
          Auto-map all geofences
        </button>
        <button
          type='button'
          className='btn sm'
          onClick={() => setPlannedRouteInput(availableLabels.join(' > '))}
        >
          Use mapped route order
        </button>
      </div>
      <p className='field-hint'>
        Auto-map all geofences assigns geofences to labels in creation order (GF-1→A, GF-2→B, …) instead of picking every dropdown
        by hand. Use mapped route order does the reverse — it rewrites Planned Route Labels above to match however the geofences
        were mapped.
      </p>
      <div className='table-scroll'>
        <table>
          <thead>
            <tr>
              <th>Label</th>
              <th>Geofence</th>
            </tr>
          </thead>
          <tbody>
            {availableLabels.map((label) => (
              <tr key={label}>
                <td>{label}</td>
                <td>
                  <select value={mergedLabelGeofenceMap[label] ?? ''} onChange={(event) => updateLabelMapping(label, event.target.value)}>
                    <option value=''>Select geofence</option>
                    {geofences.map((geofence) => (
                      <option key={geofence.id} value={geofence.id}>
                        {geofence.id} - {geofence.name}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4>Stop Type & Overrides</h4>
      <p className='field-hint'>
        Fine-tune one specific stop beyond the global scenario preset — e.g. force stop "A" to be a Short stop specifically, or
        pin an exact duration/speed. "auto" means "use the scenario preset's normal randomized range"; overrides exist for tests
        that need an exact, non-random number instead.
      </p>
      <div className='table-scroll'>
        <table>
          <thead>
            <tr>
              <th>Label</th>
              <th>Stop Type</th>
              <th>Duration (ms)</th>
              <th>Speed</th>
            </tr>
          </thead>
          <tbody>
            {availableLabels.map((label) => (
              <tr key={`config-${label}`}>
                <td>{label}</td>
                <td>
                  <select
                    value={stopConfigByLabel[label]?.markerType ?? 'normal'}
                    onChange={(event) => updateStopConfig(label, { markerType: event.target.value as StopMarkerType })}
                  >
                    {STOP_MARKER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type='number'
                    min={0}
                    value={stopConfigByLabel[label]?.durationMs ?? ''}
                    onChange={(event) =>
                      updateStopConfig(label, { durationMs: event.target.value ? Number(event.target.value) : undefined })
                    }
                    placeholder='auto'
                  />
                </td>
                <td>
                  <input
                    type='number'
                    min={0}
                    value={stopConfigByLabel[label]?.speed ?? ''}
                    onChange={(event) => updateStopConfig(label, { speed: event.target.value ? Number(event.target.value) : undefined })}
                    placeholder='auto'
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4>Scenario Selection (one or more)</h4>
      <div className='scenario-grid'>
        {SCENARIO_JSON_OPTIONS.map((scenario) => (
          <label key={scenario.key} className='scenario-checkbox'>
            <input type='checkbox' checked={scenarioSelection[scenario.key]} onChange={() => toggleScenario(scenario.key)} />
            <div>
              <strong>
                {scenario.index} - {scenario.title}
              </strong>
              <span>{scenario.description}</span>
            </div>
          </label>
        ))}
      </div>

      <h4>Device Selection (one or more)</h4>
      <div className='inline-toggles'>
        <label>
          <input type='checkbox' checked={applyAllDevices} onChange={(event) => setApplyAllDevices(event.target.checked)} />
          Apply to all devices
        </label>
      </div>
      {!applyAllDevices && (
        <>
          <div className='inline-actions'>
            <button type='button' className='btn sm' onClick={() => setSelectedDeviceIds(candidateDeviceIds)}>
              Select All
            </button>
            <button type='button' className='btn sm' onClick={() => setSelectedDeviceIds([])}>
              Clear
            </button>
          </div>
          <div className='chips'>
            {candidateDeviceIds.map((deviceId) => (
              <button
                key={deviceId}
                type='button'
                className={selectedDeviceIds.includes(deviceId) ? 'chip selected' : 'chip'}
                onClick={() => toggleDevice(deviceId)}
              >
                {deviceId}
              </button>
            ))}
          </div>
        </>
      )}

      <h4>Scenario to Device Assignment</h4>
      {selectedScenarios.length === 0 ? (
        <p className='muted'>Select one or more scenarios first.</p>
      ) : (
        <div className='scenario-assignment-list'>
          {selectedScenarios.map((scenarioKey) => {
            const scenario = SCENARIO_JSON_OPTIONS.find((item) => item.key === scenarioKey)
            const assignment = scenarioDeviceAssignments[scenarioKey]
            return (
              <div key={`assign-${scenarioKey}`} className='scenario-preview-card'>
                <strong>{scenario?.title ?? scenarioKey}</strong>
                <div className='inline-toggles'>
                  <label>
                    <input
                      type='checkbox'
                      checked={assignment.applyAllDevices}
                      onChange={(event) => updateScenarioAssignment(scenarioKey, { applyAllDevices: event.target.checked })}
                    />
                    Apply this scenario to all selected devices
                  </label>
                </div>
                {!assignment.applyAllDevices && (
                  <>
                    <div className='inline-actions'>
                      <button
                        type='button'
                        className='btn sm'
                        onClick={() => updateScenarioAssignment(scenarioKey, { deviceIds: [...devicePool] })}
                      >
                        Select All Devices
                      </button>
                      <button
                        type='button'
                        className='btn sm'
                        onClick={() => updateScenarioAssignment(scenarioKey, { deviceIds: [] })}
                      >
                        Clear
                      </button>
                    </div>
                    <div className='chips'>
                      {devicePool.map((deviceId) => (
                        <button
                          key={`${scenarioKey}-${deviceId}`}
                          type='button'
                          className={assignment.deviceIds.includes(deviceId) ? 'chip selected' : 'chip'}
                          onClick={() => toggleScenarioDevice(scenarioKey, deviceId)}
                        >
                          {deviceId}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}

      <h4>Unplanned Stop Settings</h4>
      <div className='grid-3'>
        <label>
          Location
          <select value={unplannedMode} onChange={(event) => setUnplannedMode(event.target.value as 'inside' | 'outside' | 'both')}>
            <option value='inside'>Inside nearby geofence</option>
            <option value='outside'>Outside geofence</option>
            <option value='both'>Both inside + outside</option>
          </select>
        </label>
        <label>
          Repeat Count
          <input
            type='number'
            min={1}
            value={unplannedRepeatCount}
            onChange={(event) => setUnplannedRepeatCount(Math.max(1, Number(event.target.value)))}
          />
        </label>
        <label>
          Duration (ms)
          <input type='number' min={5 * 60_000} value={unplannedDurationMs} onChange={(event) => setUnplannedDurationMs(Number(event.target.value))} />
        </label>
        <label>
          Speed
          <input type='number' min={0} value={unplannedSpeed} onChange={(event) => setUnplannedSpeed(Number(event.target.value))} />
        </label>
      </div>

      <div className='inline-actions'>
        <button type='button' className='btn primary' onClick={() => void handleGeneratePreview()} disabled={isGenerating}>
          {isGenerating ? 'Generating...' : 'Generate Scenario Preview'}
        </button>
        <button type='button' className='btn' onClick={handleExportCombinedZip} disabled={selectedFiles.length === 0}>
          Export Combined JSON ZIP (All devices)
        </button>
        <button type='button' className='btn' onClick={() => void handleExportOneMixedJson()} disabled={isGenerating}>
          Export One Mixed-Scenario JSON
        </button>
        <button
          type='button'
          className='btn'
          onClick={() => {
            const first = selectedFiles[0]
            if (!first) return
            applyImportedCombinedPayload(first.payload)
            setSelectedPathDeviceIds(first.payload.devices.map((device) => device.deviceId))
            setActiveTab('device_paths')
          }}
          disabled={selectedFiles.length === 0}
        >
          Show Selected Scenario On Map (All device arrows)
        </button>
        <button type='button' className='btn' onClick={handleExportSingleDeviceZip} disabled={selectedFiles.length === 0}>
          Export Single-device ZIP
        </button>
      </div>

      {errors.length > 0 && (
        <ul className='issues'>
          {errors.map((error) => (
            <li key={error} className='error'>
              {error}
            </li>
          ))}
        </ul>
      )}

      {mixedWarnings.length > 0 && (
        <ul className='issues'>
          {mixedWarnings.map((warning) => (
            <li key={warning} className='warning'>
              {warning}
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <div className='scenario-preview-list'>
          <h4>Scenario Preview</h4>
          {files.map((file) => (
            <div key={file.id} className='scenario-preview-card'>
              <label className='inline-actions'>
                <input type='checkbox' checked={selectedFileIds.includes(file.id)} onChange={() => togglePreviewFile(file.id)} />
                <strong>{file.fileName}</strong>
              </label>
              <p className='muted'>Planned: {routeString(file.plannedRoute)}</p>
              <p className='muted'>Generated: {routeString(file.generatedRoute)}</p>
              <p className='muted'>Inserted: {file.insertedStops.length ? file.insertedStops.join(', ') : '-'}</p>
              <p className='muted'>Skipped: {file.skippedStops.length ? file.skippedStops.join(', ') : '-'}</p>
              <p className='muted'>Repeated: {file.repeatedStops.length ? file.repeatedStops.join(', ') : '-'}</p>
              <p className='muted'>Short stops: {file.shortStops.length ? file.shortStops.join(', ') : '-'}</p>
              <button
                type='button'
                className='btn sm'
                onClick={() => {
                  applyImportedCombinedPayload(file.payload)
                  setSelectedPathDeviceIds(file.payload.devices.map((device) => device.deviceId))
                  setActiveTab('device_paths')
                }}
              >
                Show this file on map
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
