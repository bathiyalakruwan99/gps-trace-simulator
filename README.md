# gps-trace-simulator

A command-line tool that generates deterministic GPS traces from waypoint scenarios and reports circular-geofence events as JSON and CSV.

## Why

Code that consumes GPS data needs test input with known ground truth. Recorded device logs are irregular and hard to reason about; this tool produces traces from a small JSON config where every sample time, position and geofence event can be predicted and checked in tests. No randomness is used: the same config always produces byte-identical output files, so diffs in reviews and regression tests are meaningful. The config's `seed` is only recorded in the output for traceability; it does not change any sample.

## What it does

- Reads a JSON config: locations as `[lat, lon]`, vehicles with `speed_kmh` and `interval_s`, and scenarios as waypoint lists.
- Walks each vehicle along its waypoints at the configured speed, sampling every `interval_s` of travel.
- Evaluates circular geofences (one per location by default, with a shared radius) against every sample.
- Writes three files per run: a JSON trace, a CSV trace, and a JSON event log.

Distances use the haversine formula with an Earth radius of 6 371 008.8 m. Interpolation between waypoints is linear in latitude and longitude, which is accurate enough for legs of a few kilometres.

Each leg ends exactly on its waypoint at the true arrival time, so timestamps are not always multiples of `interval_s`.

## Quick start

Requires Python 3.11 or newer. Runtime uses only the standard library; pytest is needed for the tests.

```
python -m venv .venv
.venv\Scripts\activate                    # Windows; on Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
pytest
python -m gps_sim generate samples/scenarios.json --scenario normal --out out/
```

The last command writes `out/normal.json`, `out/normal.csv` and `out/normal.events.json`. On some Windows machines pytest's shared temporary folder may be locked; `pytest --basetemp .pytest-tmp` works around it.

The CLI exits with code 2 on config errors: unknown scenario or vehicle, bad speed or interval, bad coordinates, invalid JSON, and similar problems.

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

## Tests

`pytest` runs 57 tests, all passing as of 2026-12-01. They cover geometry, trace generation, geofence rules, fault modes, config validation and the CLI, including byte-identical output across repeated runs.

CI: `.github/workflows/tests.yml` runs the tests and a byte-identical output check on Python 3.11 and 3.14 First run 2026-12-01: passed on both versions (57 tests each).

## Limitations

- No map display; output is JSON and CSV only.
- No real GPS device or network sending; nothing leaves the process.
- Interpolation is linear in latitude and longitude.
- Sampling can miss short fence crossings; these are reported as `possible_missed_crossing`, not hidden.
- Single process; no parallel generation.

## Licence

MIT, see [LICENSE](LICENSE).

## Learning guide

[LEARNING.md](LEARNING.md) explains every source file, function, business rule and test for a reader new to Python.
