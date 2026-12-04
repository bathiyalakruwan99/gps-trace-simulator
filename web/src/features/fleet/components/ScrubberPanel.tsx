import { useSimulationStore } from '../store/useSimulationStore'

function formatTime(ms: number | null) {
  if (ms == null) return '--'
  return new Date(ms).toLocaleTimeString()
}

export default function ScrubberPanel() {
  const snapshot = useSimulationStore((s) => s.snapshot)
  const engine = useSimulationStore((s) => s.engine)
  const scrubActive = useSimulationStore((s) => s.scrubActive)
  const scrubTimeMs = useSimulationStore((s) => s.scrubTimeMs)
  const scrubPlaying = useSimulationStore((s) => s.scrubPlaying)
  const enterScrubMode = useSimulationStore((s) => s.enterScrubMode)
  const exitScrubMode = useSimulationStore((s) => s.exitScrubMode)
  const setScrubTime = useSimulationStore((s) => s.setScrubTime)
  const toggleScrubPlay = useSimulationStore((s) => s.toggleScrubPlay)

  if (!snapshot || snapshot.totalDevices === 0) return null

  const hasHistory = engine.devices.some((d) => d.actualPath.length > 0)
  if (!hasHistory) return null

  const range = engine.getGlobalActualPathTimeRange()

  return (
    <section className="card">
      <h3>Post-Run Scrubber</h3>
      {!scrubActive ? (
        <>
          <p className="field-hint">
            Replay this run point-by-point using each device's recorded actual path — no need to run it live again.
          </p>
          <button type="button" className="btn btn-secondary" disabled={snapshot.running} onClick={enterScrubMode}>
            {snapshot.running ? 'Stop the simulation first' : 'Enter Scrub Mode'}
          </button>
        </>
      ) : (
        <>
          <input
            type="range"
            min={range?.minMs ?? 0}
            max={range?.maxMs ?? 0}
            value={scrubTimeMs ?? 0}
            onChange={(e) => setScrubTime(Number(e.target.value))}
          />
          <p className="field-hint">
            {formatTime(range?.minMs ?? null)} — <strong>{formatTime(scrubTimeMs)}</strong> — {formatTime(range?.maxMs ?? null)}
          </p>
          <div className="inline-actions">
            <button type="button" className="btn btn-small" onClick={toggleScrubPlay}>
              {scrubPlaying ? '⏸️ Pause' : '▶️ Play'}
            </button>
            <button type="button" className="btn btn-small btn-secondary" onClick={exitScrubMode}>
              Exit Scrub Mode
            </button>
          </div>
        </>
      )}
    </section>
  )
}
