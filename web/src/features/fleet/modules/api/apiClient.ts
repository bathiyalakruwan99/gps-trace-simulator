import type { CoordinatePoint } from '../../types'

export const DEFAULT_ENDPOINT = 'http://localhost:8787/api/gps'

export interface ApiConfig {
  token: string
  customUrl: string
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export class ApiClient {
  config: ApiConfig = { token: '', customUrl: DEFAULT_ENDPOINT }

  setConfig(config: Partial<ApiConfig>) {
    this.config = { ...this.config, ...config }
  }

  getEndpoint(): string {
    return this.config.customUrl
  }

  async sendGpsPoint(
    deviceId: string,
    point: CoordinatePoint,
    meta: {
      coordinateIndex?: number
      manual?: boolean
      manualPointIndex?: number
      transition?: boolean
      transitionMode?: string
      transitionStep?: number
    },
  ): Promise<void> {
    const url = this.getEndpoint()
    if (!url) throw new Error('No API endpoint configured')

    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(this.config.token && { Authorization: `Bearer ${this.config.token}` }),
      },
      body: JSON.stringify({
        deviceId,
        lat: point.lat,
        lon: point.lng,
        speed: point.speed,
        timestamp: new Date().toISOString(),
        ...meta,
      }),
    })

    if (!response.ok) {
      throw new HttpError(response.status, `HTTP ${response.status}`)
    }
  }
}
