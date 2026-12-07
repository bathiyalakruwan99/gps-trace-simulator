# gps-trace-simulator

GPS test data for QA, in two parts:

1. **`gps-sim` CLI** (TypeScript) generates deterministic GPS traces from waypoint scenarios and reports
   circular-geofence events as JSON and CSV. Same config in, byte-identical files out.
2. **GPS QA Toolkit** (`web/`) is a browser app to build scenarios, simulate a fleet on a map, send points
   to an endpoint, and inspect recorded paths. It includes a local **mock receiver**.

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

## Screenshots

![Fleet Simulator after sending the sample fleet to the mock receiver](docs/screenshots/gps-fleet-simulator.png)

Fleet Simulator, launched with `npm run web:dev`, shows the sample run with 2 vans, 3 geofences, Online maps on,
10 points sent to the local mock receiver (5 recorded per device), and 0 failed on 2026-12-04.

## Why

Code that consumes GPS data needs test input with known ground truth. Recorded device logs are irregular and hard
to reason about. This tool produces traces from a small JSON config where every sample time, position and geofence
event can be predicted and checked in tests. The same config always produces byte-identical output files, so diffs
in reviews and regression tests are meaningful. Generation uses no randomness. The config's `seed` serves only
as output metadata for traceability.

The web toolkit lets you watch a fleet move, steer a vehicle off route by hand, send points to a backend at a
controlled rate, and compare the backend's geofence events with what the simulator computed.

## Quick start

Requires Node.js 24 or newer.

```
npm ci
npm run check                                     # type-check, tests, mock receiver tests, web build
npm run sim -- generate samples/scenarios.json --scenario normal --out out/
```

The last command writes `out/normal.json`, `out/normal.csv` and `out/normal.events.json`. The CLI exits with code 2
for errors such as an unknown scenario or vehicle, bad speed or interval, bad coordinates, or invalid JSON.

Web toolkit (starts the app and the mock receiver together):

```
npm run web:install
npm run web:dev                                   # app: http://localhost:5173, receiver: http://localhost:8787/api/gps
```

See [web/README.md](web/README.md) for the pages and how to point them at another endpoint.

## Web toolkit

- **Fleet Simulator** loads device traces (JSON) and plays them on a map with per-device speed, hold/resume,
  manual drag with rejoin policies, geofence tracking and a post-run scrubber. It compares pasted backend geofence
  events, saves and loads sessions, and exports the actual path and geofence CSV. Sends use a start stagger and
  a cap on concurrent requests.
- **Scenario Builder** draws straight-line routes or uses road routing with online maps, places geofences,
  generates devices, applies presets, and generates, validates and exports scenario JSON.
- **Path Visualizer** (`/tools/path-visualizer/`) accepts dragged-in JSON or CSV, including this CLI's output.
  It shows one coloured line per vehicle, path statistics and playback.
- **Live Manual Simulator** (`/tools/live-manual-simulator/`) supports multi-device playback with manual control
  and JSON, CSV and PNG export.
- **Path Maker** (`/tools/path-maker/`) lets you draw a path, set speed and interval, send single or batch points,
  and see each response.

Maps work offline (coordinate grid). The "Online maps" switch turns on OpenStreetMap tiles, place search and road
routing, which need internet access.

### Mock receiver

`npm run receiver` (or started by `web:dev`) listens on `http://localhost:8787`:

- `POST /api/gps` accepts one point or an array (`deviceId`, `lat`, `lon`/`lng`, `timestamp`, optional `speed`).
  It returns `{accepted, rejected: [{index, reason}]}` and responds with HTTP 400 when every point is rejected.
- `GET /api/gps/received`: counts per device and the last 50 points.
- `DELETE /api/gps/received`: clears them.
- `--fail-rate 0.1` and `--latency-ms 200` simulate a flaky or slow backend.

## Example

The sample `normal` scenario sends VAN-1 from A to B to C to D at 30 km/h, sampled every 5 s, for a total of 82
points. The `seq` column gives the sequence number of the sample that produced each geofence event.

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

- Distances use the haversine formula with an Earth radius of 6 371 008.8 m. Interpolation between waypoints is
  linear in latitude and longitude, which is accurate enough for legs of a few kilometres.
- Each leg ends exactly on its waypoint at the true arrival time, which can fall between `interval_s` ticks.
- A sample is inside a fence when its haversine distance to the fence centre is less than or equal to the radius.
- A vehicle that starts inside a fence gets an `enter` at its first sample, with reason `initial_inside`.
- Events are emitted only on transitions between inside and outside.
- An enter still active at the end of the trace is marked `open`; no exit is invented for it.
- If two consecutive samples are outside a fence and the straight segment between them reaches the radius, the
  tool reports `possible_missed_crossing`. The event carries the closest-approach distance and `previous_seq` of
  the earlier sample.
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

Faults inject realistic data defects after generation when requested. Each use of `--fault` appends one mode,
applied in flag order. The modes are `duplicate_timestamps`, `out_of_order_timestamps` and `drop_points`.
Faulted output files get a `.<mode>` suffix, as in `out/normal.drop_points.json`.

## How the port was proven

Version 1 was Python (tag `v1-python`). Before any TypeScript was written, `parity/generate_golden.py` ran the Python
CLI on the 20 cases in `parity/cases.json`. They cover all 8 scenarios, a single vehicle from a two-vehicle scenario,
each fault and a chain of all three, custom geofences, and 6 error cases. The script stored exit codes, stderr and
output files in `parity/golden/`. The TypeScript CLI must reproduce them byte for byte, with a prefix comparison for
the invalid-JSON message because parser wording differs between languages. The 57 Python unit tests were ported one
to one.

## Tests

`npm test` runs 78 Vitest tests covering geometry, trace generation, geofence rules, fault modes, config validation,
the CLI, and the 20 parity cases. `npm run test:receiver` runs the 5 mock receiver tests. All tests passed locally
on 2026-12-04, along with type-checking and the web build.

CI (`.github/workflows/tests.yml`, Node 24) runs type-checking, unit and parity tests, receiver tests, the web build,
and a byte-identical output check across two CLI runs.

## Limitations

- Interpolation is linear in latitude and longitude.
- Sampling can miss short fence crossings. The CLI reports `possible_missed_crossing` when a segment suggests one.
- The web pages were checked by hand in a browser. Automated UI tests are planned.
- The fleet map can jump zoom level after a run (seen twice, under investigation). One run jumped to world view
  and the other to street level.
- Road routing and place search use OpenStreetMap-based services and need internet access. Offline routes use
  straight lines.

## My role and AI assistance

I defined the GPS scenarios, the geofence rules and edge cases, and the expected outputs.
I specified the tests for those rules and used the Python v1 outputs as the baseline for the TypeScript port.
Claude Code and Codex CLI wrote much of the code, tests and documentation with me.
I reviewed every change and re-ran its tests before accepting it.

## Licence

MIT, see [LICENSE](LICENSE).

## Learning guide

[LEARNING.md](LEARNING.md) explains every source file, function, business rule and test for a reader new to the project.

[INTERVIEW_GUIDE.md](INTERVIEW_GUIDE.md) covers the design decisions, tests and limitations with links to the code.
