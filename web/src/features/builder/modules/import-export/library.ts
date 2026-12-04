import type { SavedScenario } from '../../types'

const STORAGE_KEY = 'gps-unified-builder:saved-scenarios'

export function loadSavedScenarios(): SavedScenario[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function persistSavedScenarios(scenarios: SavedScenario[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scenarios))
  } catch {
    // localStorage unavailable or over quota - saved list stays in-memory only for this tab session.
  }
}
