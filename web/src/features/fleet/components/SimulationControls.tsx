import { useSimulationStore } from '../store/useSimulationStore'

export default function SimulationControls() {
  const snapshot = useSimulationStore((s) => s.snapshot)
  const start = useSimulationStore((s) => s.start)
  const stop = useSimulationStore((s) => s.stop)
  const pauseAll = useSimulationStore((s) => s.pauseAll)
  const resumeAll = useSimulationStore((s) => s.resumeAll)
  const setPlaybackSpeed = useSimulationStore((s) => s.setPlaybackSpeed)
  const setMaxConcurrent = useSimulationStore((s) => s.setMaxConcurrent)
  const setStartStagger = useSimulationStore((s) => s.setStartStagger)
  const localOnly = useSimulationStore((s) => s.localOnly)
  const playbackSpeed = useSimulationStore((s) => s.engine.playbackSpeed)
  const maxConcurrent = useSimulationStore((s) => s.maxConcurrent)
  const startStagger = useSimulationStore((s) => s.startStaggerMs)
  const queueStats = useSimulationStore((s) => s.queueStats)

  if (!snapshot || snapshot.totalDevices === 0) return null

  return (
    <section className="card">
      <h3>Simulation</h3>
      <label>
        Playback Speed
        <input
          type="number"
          min={0.1}
          step={0.1}
          value={playbackSpeed}
          onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
        />
      </label>
      <div className="grid-2">
        <label>
          Start Stagger (ms/device)
          <input type="number" min={0} step={10} value={startStagger} onChange={(e) => setStartStagger(Number(e.target.value))} />
        </label>
        <label>
          Max Concurrent Sends
          <input type="number" min={1} step={1} value={maxConcurrent} onChange={(e) => setMaxConcurrent(Number(e.target.value))} />
        </label>
      </div>
      <p className="field-hint">
        Start Stagger spaces out each device's first GPS point so 100 devices don't all hit the API in the same instant. Max
        Concurrent Sends caps how many requests are in flight at once — the rest queue and dispatch as slots free up.
      </p>
      {!localOnly && (
        <p className="field-hint">
          Queue: {queueStats.inFlight} in flight, {queueStats.queued} queued, {queueStats.dispatched} sent, {queueStats.failed} failed.
        </p>
      )}
      <div className="inline-actions">
        {!snapshot.running && (
          <button type="button" className="btn btn-success" onClick={start}>
            Start
          </button>
        )}
        {snapshot.running && !snapshot.paused && (
          <button type="button" className="btn btn-warning" onClick={pauseAll}>
            Pause
          </button>
        )}
        {snapshot.running && snapshot.paused && (
          <button type="button" className="btn btn-success" onClick={resumeAll}>
            Resume
          </button>
        )}
        <button type="button" className="btn btn-danger" disabled={!snapshot.running} onClick={stop}>
          Stop
        </button>
      </div>
      <div className="mini-stats">
        <div>Active: {snapshot.active}</div>
        <div>Completed: {snapshot.completed}</div>
        <div>Points Sent: {snapshot.pointsSent}</div>
      </div>
      <div className="overall-progress-track">
        <div className="overall-progress-fill" style={{ width: `${Math.min(100, snapshot.percent)}%` }} />
      </div>
      <p className="field-hint">
        {snapshot.percent.toFixed(1)}% complete
        {snapshot.etaMs != null ? ` — ETA ${Math.round(snapshot.etaMs / 1000)}s` : ''}
      </p>
    </section>
  )
}
