import { useSimulationStore } from '../store/useSimulationStore'

export default function GeofencePanel() {
  // Subscribing (without using the value) re-renders this component whenever the snapshot
  // changes, which is what keeps this list in sync with engine.geofences - addGeofence() and
  // removeGeofence() replace it with a new array reference on every change.
  useSimulationStore((s) => s.snapshot)
  const engine = useSimulationStore((s) => s.engine)
  const addGeofenceMode = useSimulationStore((s) => s.addGeofenceMode)
  const setAddGeofenceMode = useSimulationStore((s) => s.setAddGeofenceMode)
  const removeGeofence = useSimulationStore((s) => s.removeGeofence)

  const geofences = engine.geofences

  return (
    <section className="card">
      <h3>Geofences ({geofences.length})</h3>
      <p className="field-hint">
        Radii: {engine.geofenceRadiiMeters.join('m, ')}m. New geofences use these radii and are immediately usable by
        geofence tracking and the "Nearest geofence" off-route policy.
      </p>
      <button
        type="button"
        className={`btn btn-small ${addGeofenceMode ? 'btn-warning' : ''}`}
        onClick={() => setAddGeofenceMode(!addGeofenceMode)}
      >
        {addGeofenceMode ? 'Click the map to place — click here to stop' : 'Add Geofence'}
      </button>
      {geofences.length > 0 && (
        <ul className="geofence-list">
          {geofences.map((geofence) => (
            <li key={geofence.id} className="geofence-list-item">
              <span className="geofence-list-name">{geofence.name}</span>
              <span className="field-hint">
                ({geofence.lat.toFixed(5)}, {geofence.lng.toFixed(5)})
              </span>
              <button type="button" className="btn-icon" title="Remove" onClick={() => removeGeofence(geofence.id)}>
                🗑️
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
