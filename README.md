# gps-trace-simulator

GPS test data for QA, in two parts:

1. **`gps-sim` CLI** (TypeScript): generates deterministic GPS traces from waypoint scenarios and reports circular-geofence events as JSON and CSV. Same config in, byte-identical files out.
2. **GPS QA Toolkit** (`web/`): a browser app to build scenarios, simulate a fleet on a map, send points to an endpoint, and inspect recorded paths, plus a local **mock receiver** to send them to.

## Status

| Part | Status | Proof |
|---|---|---|
| CLI: traces, geofence events, faults, config validation | Implemented | 78 vitest tests (57 unit tests + 20 golden parity cases + 1 coverage check) |
| Parity with the original Python v1 | Implemented | `test/parity.test.ts`: 20 cases, exit code, stderr and every output file byte for byte against `parity/golden/` |
| Mock receiver | Implemented | 5 `node:test` tests (`mock-receiver/server.test.mjs`) |
| Web app: Fleet Simulator, Scenario Builder | Implemented, checked by hand | Type-check and build in CI; browser check 2026-12-04: 2 sample vans sent 10 points, receiver recorded 5 per device, 0 failed |
| Static tools: Path Visualizer, Live Manual Simulator, Path Maker | Implemented, checked by hand | Loaded in the browser 2026-12-04 with no script errors; no automated UI tests yet |
| Automated UI tests for the web app | Planned | |

All data in this repo is synthetic. The web tools send only to the URL you type (default: the local mock receiver).

## Why

Code that consumes GPS data needs test input with known ground truth. Recorded device logs are irregular and hard to reason about; this tool produces traces from a small JSON config where every sample time, position and geofence event can be predicted and checked in tests. No randomness is used: the same config always produces byte-identical output files, so diffs in reviews and regression tests are meaningful. The config's `seed` is only recorded in the output for traceability; it does not change any sample.

The web toolkit covers the other half of GPS testing: watching a fleet move, steering a vehicle off route by hand, sending points to a backend at a controlled rate, and comparing the backend's geofence events with what the simulator actually computed.

## Quick start

Requires Node.js 24 or newer.

```
npm ci
npm run check                                     # type-check, tests, mock receiver tests, web build
npm run sim -- generate samples/scenarios.json --scenario normal --out out/
```

The last command writes `out/normal.json`, `out/normal.csv` and `out/normal.events.json`. The CLI exits with code 2 on config errors: unknown scenario or vehicle, bad speed or interval, bad coordinates, invalid JSON, and similar problems.

Web toolkit (starts the app and the mock receiver together):

```
npm run web:install
npm run web:dev                                   # app: http://localhost:5173, receiver: http://localhost:8787/api/gps
```

See [web/README.md](web/README.md) for the pages and how to point them at another endpoint.

## Web toolkit

| Page | What it does |
|---|---|
| Fleet Simulator | Loads device traces (JSON), plays them on a map with per-device speed, hold/resume, manual drag with rejoin policies, geofence tracking, a post-run scrubber, a backend diff (paste your backend's geofence events and compare), session save/load, and export of the actual path and geofence CSV. Sends points with a start stagger and a cap on concurrent requests. |
| Scenario Builder | Draws routes (straight line, or road routing when online maps are on), places geofences, generates devices, applies scenario presets, generates scenario JSON, validates it and exports it. |
| Path Visualizer (`/tools/path-visualizer/`) | Drag-and-drop JSON or CSV paths, including this CLI's output; one coloured line per vehicle, path statistics and playback. |
| Live Manual Simulator (`/tools/live-manual-simulator/`) | Multi-device playback with manual control and JSON, CSV and PNG export. |
| Path Maker (`/tools/path-maker/`) | Click and drag to draw a path, set speed and interval, send single or batch points, see each response. |

Maps work offline (coordinate grid). The "Online maps" switch turns on OpenStreetMap tiles, place search and road routing, which need internet access.

### Mock receiver

`npm run receiver` (or started by `web:dev`) listens on `http://localhost:8787`:

- `POST /api/gps`: one point or an array (`deviceId`, `lat`, `lon`/`lng`, `timestamp`, optional `speed`). Returns `{accepted, rejected: [{index, reason}]}`; 400 when every point is rejected.
- `GET /api/gps/received`: counts per device and the last 50 points.
- `DELETE /api/gps/received`: clears them.
- `--fail-rate 0.1` and `--latency-ms 200` simulate a flaky or slow backend.

## Example

The sample `normal` scenario sends VAN-1 from A to B to C to D at 30 km/h, sampled every 5 s: 82 points. Geofence events, where seq is the sequence number of the sample that produced the event:

| seq | fence | event | note                                              |
|----:|-------|-------|---------------------------------------------------|
| 0   | A     | enter | `initial_inside`: the vehicle starts inside A     |
| 3   | A     | exit  |                                                   |
| 25  | B     | enter |                                                   |
| 30  | B     | exit  |                                                   |
| 52  | C     | enter |                                                   |
| 57  | C     | exit  |                                                   |
| 79  | D     | enter | open: still inside D when the trace ends          |

The first three lines of `out/normal.csv`:

```
vehicle_id,seq,timestamp,lat,lon
VAN-1,0,2026-01-01T00:00:00Z,0.000000,0.000000
VAN-1,1,2026-01-01T00:00:05Z,0.000000,0.000375
```

## Rules and definitions

- Distances use the haversine formula with an Earth radius of 6 371 008.8 m. Interpolation between waypoints is linear in latitude and longitude, which is accurate enough for legs of a few kilometres.
- Each leg ends exactly on its waypoint at the true arrival time, so timestamps are not always multiples of `interval_s`.
- A sample is inside a fence when its haversine distance to the fence centre is less than or equal to the radius.
- A vehicle that starts inside a fence gets an `enter` at its first sample, with reason `initial_inside`.
- Events are emitted only on transitions between inside and outside.
- An enter still active at the end of the trace is marked `open`; no exit is invented for it.
- If two consecutive samples are both outside a fence but the straight segment between them reaches the radius, the tool reports `possible_missed_crossing` instead of inventing enter and exit events. The event carries the closest-approach distance and `previous_seq` of the earlier sample.
- Events are ordered by timestamp, sequence number, fence ID and event type.

## Scenarios and faults

The sample config `samples/scenarios.json` defines:

- `normal`: A to B to C to D.
- `skipped`: A to C to D; the vehicle passes fence B at about 786 m, so B produces no events.
- `repeated`: the route visits B twice.
- `out-of-order`: the route visits C before B.
- `return`: the vehicle drives back to A and ends inside fence A.
- `stationary`: the vehicle dwells 30 s at B.
- `deviation`: a 300 m sideways detour on the first leg.
- `two-vans`: VAN-1 at 30 km/h and VAN-2 at 45 km/h; events are reported per vehicle.

Faults inject realistic data defects after generation and never appear in normal output. Each use of `--fault` appends one mode, applied in flag order: `duplicate_timestamps`, `out_of_order_timestamps`, `drop_points`. Faulted output files get a `.<mode>` suffix, for example `out/normal.drop_points.json`.

## How the port was proven

Version 1 was Python (tag `v1-python`). Before any TypeScript was written, `parity/generate_golden.py` ran the Python CLI on the 20 cases in `parity/cases.json` (all 8 scenarios, a single vehicle from a two-vehicle scenario, each fault and a chain of all three, custom geofences, and 6 error cases) and stored the exit code, stderr and output files in `parity/golden/`. The TypeScript CLI must reproduce them byte for byte; only the invalid-JSON message is compared by prefix, because the parser wording differs between languages. The 57 Python unit tests were ported one to one.

## Tests

`npm test` runs 78 vitest tests: geometry, trace generation, geofence rules, fault modes, config validation, the CLI, and the 20 parity cases. `npm run test:receiver` runs the 5 mock receiver tests. All passing locally on 2026-12-04.

CI (`.github/workflows/tests.yml`, Node 24): type-check, unit and parity tests, receiver tests, web build, and a byte-identical output check across two CLI runs.

## Limitations

- Interpolation is linear in latitude and longitude.
- Sampling can miss short fence crossings; these are reported as `possible_missed_crossing`, not hidden.
- The web pages have no automated UI tests yet; they were checked by hand in a browser.
- Road routing and place search use public OpenStreetMap-based services and need internet access; offline mode draws straight lines.

## Licence

MIT, see [LICENSE](LICENSE).

## Learning guide

[LEARNING.md](LEARNING.md) explains every source file, function, business rule and test for a reader new to the project.
