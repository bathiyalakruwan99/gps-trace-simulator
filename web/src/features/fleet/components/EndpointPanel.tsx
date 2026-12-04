import { useSimulationStore } from '../store/useSimulationStore'

export default function EndpointPanel() {
  const localOnly = useSimulationStore((s) => s.localOnly)
  const setLocalOnly = useSimulationStore((s) => s.setLocalOnly)
  const setToken = useSimulationStore((s) => s.setToken)
  const setCustomUrl = useSimulationStore((s) => s.setCustomUrl)
  const { token, customUrl } = useSimulationStore((s) => s.apiClient.config)
  return (
    <section className="card">
      <h3>Endpoint</h3>
      <label>Receiver URL
        <input type="url" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} />
      </label>
      <label>Bearer token (optional)
        <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      <label className="checkbox-line">
        <input type="checkbox" checked={localOnly} onChange={(e) => setLocalOnly(e.target.checked)} />
        <span>Local mode only (skip sending points)</span>
      </label>
    </section>
  )
}
