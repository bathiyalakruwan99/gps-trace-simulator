import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createReceiver } from './server.mjs'

const point = { deviceId: 'VAN-1', lat: -90, lon: 180, timestamp: '2024-02-29T12:00:00Z', speed: 20 }

async function setup(t, options) {
  const server = createReceiver(options)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port + '/api/gps'
  return {
    post: (body) => fetch(url, { method: 'POST', body: JSON.stringify(body) }),
    received: (options) => fetch(url + '/received', options),
  }
}

test('accepts a single point and retains the latest 50 across devices', async (t) => {
  const { post, received } = await setup(t)
  assert.deepEqual(await (await post(point)).json(), { accepted: 1, rejected: [] })
  const alias = { vehicle_id: 'VAN-2', lat: 90, lng: -180, timestamp: point.timestamp }
  assert.equal((await (await post(Array(51).fill(alias))).json()).accepted, 51)
  const result = await (await received()).json()
  assert.deepEqual(result.counts, { 'VAN-1': 1, 'VAN-2': 51 })
  assert.equal(result.points.length, 50)
  assert.ok(result.points.every(p => p.deviceId === 'VAN-2' && p.lon === -180))
})

test('rejects invalid identifiers, coordinates, dates and speeds', async (t) => {
  const { post } = await setup(t)
  const invalid = [{ deviceId: '' }, { lat: -91 }, { lon: 181 }, { timestamp: 'yesterday' },
    { timestamp: '2025-02-29T00:00:00Z' }, { speed: 'fast' }]
  const response = await post(invalid.map(fields => ({ ...point, ...fields })))
  assert.equal(response.status, 400)
  const { accepted, rejected } = await response.json()
  assert.equal(accepted, 0)
  assert.deepEqual(rejected.map(({ index }) => index), invalid.map((_, i) => i))
  assert.ok(rejected.every(({ reason }) => reason))
})

test('keeps valid entries from a mixed batch and clears history', async (t) => {
  const { post, received } = await setup(t)
  const response = await post([null, point])
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.accepted, 1)
  assert.equal(body.rejected[0].index, 0)
  assert.equal((await received({ method: 'DELETE' })).status, 200)
  assert.deepEqual(await (await received()).json(), { counts: {}, points: [] })
})

test('fail rate 1 rejects ingestion before recording points', async (t) => {
  const { post, received } = await setup(t, { failRate: 1 })
  assert.equal((await post(point)).status, 503)
  assert.deepEqual((await (await received()).json()).counts, {})
})

test('allows loopback preflight and rejects foreign origins', async (t) => {
  const { received } = await setup(t)
  const origin = 'http://localhost:5173'
  const response = await received({ method: 'OPTIONS', headers: { origin } })
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal((await received({ headers: { origin: 'https://example.org' } })).status, 403)
})
