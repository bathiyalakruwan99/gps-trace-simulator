import { create } from 'zustand'

export const useMapServices = create(() => ({ online: false }))

export function mapFetch(url: string, options?: RequestInit) {
  if (!useMapServices.getState().online) throw new Error('Online maps are disabled')
  return fetch(url, { ...options, signal: AbortSignal.timeout(8000) })
}
