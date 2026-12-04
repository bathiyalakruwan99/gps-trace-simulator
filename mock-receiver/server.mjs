import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'

const ingest = '/api/gps'
const history = ingest + '/received'

function localOrigin(origin) {
  try {
    const url = new URL(origin)
    return ['http:', 'https:'].includes(url.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.origin === origin
  } catch {
    return false
  }
}

function validTimestamp(value) {
  if (typeof value !== 'string') return false
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
  if (!match || !Number.isFinite(Date.parse(value))) return false
  // Date.parse rolls February 30 into March.
  return new Date(match[1]).toISOString().slice(0, 10) === match[1]
}

function validate(point) {
  if (!point || Array.isArray(point) || typeof point !== 'object') return 'Expected a point object'
  const id = point.deviceId ?? point.vehicle_id
  if (typeof id !== 'string' || !id.trim()) return 'Expected a device identifier'
  if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90) return 'Latitude must be between -90 and 90'
  const lon = point.lon ?? point.lng
  if (!Number.isFinite(lon) || Math.abs(lon) > 180) return 'Longitude must be between -180 and 180'
  if (!validTimestamp(point.timestamp)) return 'Expected an ISO timestamp with a time zone'
  if (point.speed !== undefined && !Number.isFinite(point.speed)) return 'Speed must be a number'
}

export function createReceiver({ failRate = 0, latencyMs = 0 } = {}) {
  if (!Number.isFinite(failRate) || failRate < 0 || failRate > 1) throw new Error('Expected --fail-rate from 0 to 1')
  if (!Number.isSafeInteger(latencyMs) || latencyMs < 0 || latencyMs > 2147483647) throw new Error('Invalid --latency-ms')
  const counts = new Map()
  const points = []
  return createServer(async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    const origin = req.headers.origin
    if (origin) {
      if (!localOrigin(origin)) return reply(403, { error: 'Expected a local origin' })
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
    }
    if (![ingest, history].includes(req.url)) return reply(404, { error: 'Unknown route' })
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      return reply(204)
    }
    if (req.url === history && req.method === 'GET') return reply(200, { counts: Object.fromEntries(counts), points })
    if (req.url === history && req.method === 'DELETE') {
      counts.clear()
      points.length = 0
      return reply(200, { cleared: true })
    }
    if (req.method !== 'POST' || req.url !== ingest) return reply(405, { error: 'Unsupported method' })
    if (latencyMs) await delay(latencyMs)
    if (Math.random() < failRate) return reply(503, { error: 'Simulated receiver failure' })
    let payload
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4 * 1024 * 1024) return reply(413, { error: 'Batch exceeds 4 MiB' })
        chunks.push(chunk)
      }
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return reply(400, { accepted: 0, rejected: [{ index: 0, reason: 'Invalid JSON' }] })
    }
    const batch = Array.isArray(payload) ? payload : [payload]
    const rejected = []
    batch.forEach((point, index) => {
      const reason = validate(point)
      if (reason) {
        rejected.push({ index, reason })
        return
      }
      const deviceId = (point.deviceId ?? point.vehicle_id).trim()
      counts.set(deviceId, (counts.get(deviceId) ?? 0) + 1)
      points.push({ deviceId, lat: point.lat, lon: point.lon ?? point.lng, timestamp: point.timestamp, speed: point.speed })
      if (points.length > 50) points.shift()
    })
    const accepted = batch.length - rejected.length
    reply(accepted ? 200 : 400, { accepted, rejected })
  })
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { 'fail-rate': { type: 'string' }, 'latency-ms': { type: 'string' } } })
  const server = createReceiver({ failRate: Number(values['fail-rate'] ?? 0), latencyMs: Number(values['latency-ms'] ?? 0) })
  server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1', () => {
    console.log('Mock receiver listening at http://localhost:' + server.address().port + ingest)
  })
}
