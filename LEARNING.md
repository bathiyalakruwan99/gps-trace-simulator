# Learning guide: gps-trace-simulator

> How this guide was made: drafted with AI assistance from the code as of 2026-12-04, then checked by script (every `file:line` exists and is in range; every function and test named exists; every `file path` exists). If code and guide disagree, the code wins. Run the commands yourself while reading.

Software that consumes GPS data needs predictable test input with known ground truth, while recorded device logs are noisy and irregular. `gps-trace-simulator` has two parts. The `gps-sim` CLI reads a JSON scenario file and produces deterministic GPS traces and circular-geofence event logs as JSON and CSV. The GPS QA Toolkit under `web/` is a browser app that builds scenarios, plays a fleet on a map, and sends points to an endpoint; a local mock receiver ships with the repo to send points to. The CLI uses no randomness: the same config always produces byte-identical files, so diffs in reviews and regression tests are meaningful.

## How it works

Data flows through six steps from CLI input to output files:

1. **Parse CLI arguments** — `main` (`src/cli.ts:127`) calls `parseArgs` (`src/cli.ts:33`), which accepts the `generate` command, the argparse-style help texts (`src/cli.ts:8-26`), flag abbreviations, and validates `--fault` against `MODES` (`src/cli.ts:75-79`).
2. **Load and validate config** — `main` calls `load` (`src/config.ts:182`), which decodes the file with `parsePythonJson` (`src/python-json.ts:92`) and runs `validate` (`src/config.ts:99`). `validate` checks `seed` (`src/config.ts:101`), `start_time` via `parseStartTime` (`src/config.ts:50`), locations, geofences, vehicles, and scenarios.
3. **Generate GPS points** — `generate` (`src/trace.ts:21`) picks the scenario and vehicle(s) with `select` (`src/config.ts:197`) and calls `generateVehicle` (`src/trace.ts:53`). Inside it, `travel` (`src/trace.ts:81`) walks legs using `haversineM` (`src/geo.ts:16`) and `interpolate` (`src/geo.ts:27`), `shiftedMidpoint` (`src/trace.ts:31`) handles detours, and `dwellAt` (`src/trace.ts:98`) adds stationary samples. Multi-vehicle points are sorted by `(timestamp, vehicle_id, seq)` (`src/trace.ts:26-28`).
4. **Inject optional faults** — if `--fault` was passed, `applyFaults` (`src/faults.ts:13`) copies the point list and applies each fault mode in flag order.
5. **Detect geofence events** — `writeExports` (`src/export.ts:28`) builds fences with `fencesFor` (`src/geofence.ts:16`) and runs `detectEvents` (`src/geofence.ts:42`), which uses `haversineM` for inside checks and `closestApproach` (`src/geofence.ts:26`) for missed crossings.
6. **Write output files and exit** — `writeExports` formats points via `pointRow` (`src/export.ts:14`), `timestamp` (`src/time.ts:82`), and `fixed` (`src/numeric.ts:18`), and writes JSON via `writeJson` (`src/export.ts:20`), which serializes with `dumpPythonJson` (`src/python-json.ts:180`). `main` returns `0` on success, or prints to `stderr` and returns `2` on argument, config, or file-system errors (`src/cli.ts:138-150`).

Real command from the README quick start:

```sh
npm run sim -- generate samples/scenarios.json --scenario normal --out out/
```

What it prints: nothing to `stdout` or `stderr` on success (exit code `0`). It writes three files into the `--out` directory: `normal.json` (the trace), `normal.csv` (the same points as CSV), and `normal.events.json` (the geofence events). The first three lines of `normal.csv` are:

```csv
vehicle_id,seq,timestamp,lat,lon
VAN-1,0,2026-01-01T00:00:00Z,0.000000,0.000000
VAN-1,1,2026-01-01T00:00:05Z,0.000000,0.000375
```

If the config or ID is invalid (for example `--scenario missing`), it prints `gps_sim: Unknown scenario 'missing'` to `stderr` and exits with code `2`. This exact text is pinned by the parity golden files (see "How the Python port was proven").

## TypeScript you need for this repo

Only constructs actually used in this codebase are listed below.

| TypeScript construct | Meaning | Used at |
|---|---|---|
| `interface` with `extends` | An object type that adds fields to another. | `Event` adds fields to `Point` (`src/geofence.ts:7`) |
| String literal unions | A type restricted to exact string values. | `"enter" \| "exit" \| "possible_missed_crossing"` (`src/geofence.ts:9`) |
| `bigint` | Exact integer arithmetic, no rounding. Timestamps are microseconds since the epoch. | `src/time.ts:3` |
| `readonly` types | Arrays or parameters a function may not modify. | `applyFaults(points: readonly Point[], ...)` (`src/faults.ts:13`) |
| Generics with `extends` | A type parameter constrained to a shape. | `select<T extends { id: string }>` (`src/config.ts:197`) |
| `Record<string, X>` | An object keyed by strings. | `locations: Record<string, Coordinates>` (`src/config.ts:42`) |
| `Map` and `Set` | Keyed state and unique-value collections. | active fences (`src/geofence.ts:44-45`), seen IDs (`src/config.ts:86`) |
| `??` and optional `?` fields | Default value when a field is missing. | `config.geofence_radius_m ?? 100` (`src/geofence.ts:18`) |
| `class ... extends Error` | A custom error type caught by name. | `ConfigError` (`src/config.ts:5`) |
| `as const` | Freezes an array into literal types. | `MODES` (`src/faults.ts:5`), `CSV_COLUMNS` (`src/export.ts:12`) |
| `WeakMap` | Attaches metadata to objects without changing them. | float slots and key order (`src/python-json.ts:2`) |
| `import.meta.main` | Runs a block only when the file is the entry point. | `src/cli.ts:153` |
| Imports ending in `.ts` | Explicit extensions so Node can run the sources directly. | `src/config.ts:2-3` |
| `Number.isFinite` / `Number.isInteger` | Number guards that reject non-finite values and booleans. | `finiteNumber` (`src/config.ts:56-58`) |

## File by file

### `bin/gps-sim.mjs`
The executable script behind `npm run sim` (`package.json:8`). It registers the tsx loader (`bin/gps-sim.mjs:2`), imports the CLI module from `src/cli.ts`, and sets `process.exitCode` from `main`. tsx transpiles the TypeScript sources on the fly, so there is no build step for the CLI.

### `src/cli.ts`
CLI entry point. Parses command-line flags, runs the generation pipeline, and maps errors to exit code `2`.

| Function | What it does | Called by |
|---|---|---|
| `main` (`src/cli.ts:127`) | Calls `parseArgs`, prints help if requested, runs `load`, `generate`, `applyFaults`, and `writeExports`, and returns `0`, or `2` after printing `ArgumentError` usage, `ConfigError`, or file-system errors. | `bin/gps-sim.mjs:5-6`, tests (`test/faults.test.ts`, `test/geofence.test.ts`) |
| `parseArgs` (`src/cli.ts:33`) | Accepts `-h`/`--help`, the `generate` command, flag abbreviations like argparse, `--` to end options, and negative numbers as positional; rejects missing required arguments and unrecognized ones. | `main` (`src/cli.ts:129`) |
| `pythonPath` (`src/cli.ts:110`) | Converts forward-slash paths to native separators on Windows so error messages match the golden files. | `main` (`src/cli.ts:134,136`) |
| `ioMessage` (`src/cli.ts:119`) | Renders Node file-system errors as Python-style `[Errno N] ...` messages using `ioErrors` (`src/cli.ts:96-108`). | `main` (`src/cli.ts:145`) |
| `ArgumentError` (`src/cli.ts:29`) | Error subclass that carries the usage text to print before the message. | `parseArgs` (`src/cli.ts:36-91`) |

### `src/config.ts`
Defines `ConfigError` (`src/config.ts:5`) and the config interfaces (`Vehicle`, `DwellWaypoint`, `Deviation`, `Scenario`, `Fence`, `Config` at `src/config.ts:10-48`). Loads and validates JSON configs and looks up entries by ID.

| Function | What it does | Called by |
|---|---|---|
| `parseStartTime` (`src/config.ts:50`) | Parses an ISO 8601 string with a required timezone into a `Timestamp`; throws `ConfigError` otherwise. | `validate` (`src/config.ts:102`), `generateVehicle` (`src/trace.ts:58`) |
| `finiteNumber` (`src/config.ts:56`) | Accepts only finite `number` or `bigint` values; rejects booleans because `typeof true` is `"boolean"`. | `validateCoordinates`, `validatePositive`, `validate` (`src/config.ts:70-176`) |
| `integer` (`src/config.ts:60`) | Accepts `bigint` or whole `number` values that were not written as JSON floats (see `isFloat`). | `validate` (`src/config.ts:101,173`) |
| `validateCoordinates` (`src/config.ts:65`) | Verifies a value is a 2-item array with finite `lat` in `[-90, 90]` and `lon` in `[-180, 180]`. | `validate` (`src/config.ts:107,117`) |
| `validatePositive` (`src/config.ts:78`) | Verifies a value is a finite number strictly greater than `0`. | `validate` (`src/config.ts:110,118`) |
| `validateEntries` (`src/config.ts:84`) | Verifies a value is a non-empty list of objects with unique, non-empty string `id` fields. | `validate` (`src/config.ts:115,123,134`) |
| `validate` (`src/config.ts:99`) | Validates all sections of a decoded JSON config and returns the original object unchanged for hashing. | `load` (`src/config.ts:194`), tests (`test/geofence.test.ts`, `test/scenarios.test.ts`, `test/trace.test.ts`) |
| `load` (`src/config.ts:182`) | Reads the file, decodes strict UTF-8, parses with `parsePythonJson`, converts parse errors into `ConfigError`, and calls `validate`. | `main` (`src/cli.ts:134`), tests (`test/config.test.ts`, `test/faults.test.ts`, `test/geofence.test.ts`, `test/scenarios.test.ts`, `test/trace.test.ts`) |
| `select` (`src/config.ts:197`) | Returns the first entry whose `id` matches, or throws `ConfigError`. | `generate` (`src/trace.ts:22,24,27`) |

### `src/geo.ts`
Geographic math helpers using `EARTH_RADIUS_M = 6_371_008.8` (`src/geo.ts:3`).

| Function | What it does | Called by |
|---|---|---|
| `remainder` (`src/geo.ts:9`) | IEEE remainder with ties to even; wraps longitude differences into the nearest branch. | `haversineM` (`src/geo.ts:21`), `shiftedMidpoint` (`src/trace.ts:33`), `closestApproach` (`src/geofence.ts:27-29`) |
| `haversineM` (`src/geo.ts:16`) | Calculates great-circle distance in metres between two `[lat, lon]` pairs, handling matching poles and clamping `h` to `1.0`. | `travel` (`src/trace.ts:82`), `detectEvents` (`src/geofence.ts:53`), tests (`test/geo.test.ts`, `test/geofence.test.ts`, `test/trace.test.ts`) |
| `interpolate` (`src/geo.ts:27`) | Linearly interpolates latitude and longitude independently by `fraction` between `a` and `b`. | `travel` (`src/trace.ts:90`), `test/geo.test.ts:9` |

### `src/trace.ts`
Defines `Point` (`src/trace.ts:7-13`, timestamp as `bigint` microseconds) and generates fixed-interval traces along waypoint routes with dwell, deviation, and multi-vehicle support.

| Function | What it does | Called by |
|---|---|---|
| `generate` (`src/trace.ts:21`) | Selects the scenario and vehicle(s): an explicit `--vehicle` wins, otherwise the scenario's `vehicles` list, otherwise the first configured vehicle. Multi-vehicle runs are merged and sorted by `(timestamp, vehicle_id, seq)`. | `main` (`src/cli.ts:135`), tests (`test/config.test.ts`, `test/faults.test.ts`, `test/geofence.test.ts`, `test/scenarios.test.ts`, `test/trace.test.ts`) |
| `copyCoordinateKinds` (`src/trace.ts:15`) | Copies the int/float marks for `lat` and `lon` between two points (see `src/python-json.ts`). | `withTimestamp` (`src/faults.ts:9`), `emit` (`src/geofence.ts:57`), `pointRow` (`src/export.ts:16`) |
| `shiftedMidpoint` (`src/trace.ts:31`) | Computes a midpoint shifted `offset_m` metres along the leg's left normal in a local equirectangular projection; rejects zero-length or polar legs and out-of-range results. | `generateVehicle` (`src/trace.ts:118`) |
| `generateVehicle` (`src/trace.ts:53`) | Generates all `Point` records for one vehicle across waypoints, dwells, and optional deviation; converts a `RangeError` (timestamp overflow) into `ConfigError` (`src/trace.ts:126-129`). | `generate` (`src/trace.ts:24-27`) |
| `append` *(nested in `generateVehicle`)* (`src/trace.ts:69`) | Enforces strictly increasing timestamps and appends a `Point` with `seq = points.length`. | `travel` (`src/trace.ts:92,94`), `dwellAt` (`src/trace.ts:105`), `generateVehicle` (`src/trace.ts:111`) |
| `travel` *(nested in `generateVehicle`)* (`src/trace.ts:81`) | Emits intermediate points every `interval_s` while they stay before the true arrival time, and finishes with an exact arrival point at `b`. | `generateVehicle` (`src/trace.ts:119-122`) |
| `dwellAt` *(nested in `generateVehicle`)* (`src/trace.ts:98`) | Emits stationary samples every `interval_s` at `position` for `duration` seconds, capped by `nextUp(duration)`, and advances `elapsed`. | `generateVehicle` (`src/trace.ts:113,124`) |

### `src/faults.ts`
Defines `MODES` (`src/faults.ts:5`) and injects deterministic data defects after trace generation.

| Function | What it does | Called by |
|---|---|---|
| `withTimestamp` (`src/faults.ts:7`) | Builds a new point with a replaced timestamp and copied `lat`/`lon` float marks. | `applyFaults` (`src/faults.ts:18,23,24`) |
| `applyFaults` (`src/faults.ts:13`) | Copies `points` and applies requested fault modes (`duplicate_timestamps`, `out_of_order_timestamps`, `drop_points`) in order; throws `ConfigError` on unknown mode. | `main` (`src/cli.ts:136`), `test/faults.test.ts` |

### `src/geofence.ts`
Defines `Event` extending `Point` (`src/geofence.ts:7-14`), resolves circular geofences, and detects enter, exit, and missed-crossing events.

| Function | What it does | Called by |
|---|---|---|
| `fencesFor` (`src/geofence.ts:16`) | Returns explicit `geofences` sorted by ID, or builds one circle per location sorted by name with `geofence_radius_m` (default `100`). | `writeExports` (`src/export.ts:42`), tests (`test/geofence.test.ts`, `test/scenarios.test.ts`) |
| `closestApproach` (`src/geofence.ts:26`) | Projects the segment `a -> b` around the fence center in local equirectangular coordinates and returns the minimum distance in metres, clamped to the segment. | `detectEvents` (`src/geofence.ts:72`) |
| `detectEvents` (`src/geofence.ts:42`) | Evaluates every point against every fence per vehicle (keyed state at `src/geofence.ts:52`), emits `enter`/`exit`/`possible_missed_crossing`, marks active enters `open=True` (`src/geofence.ts:79`), and sorts events (`src/geofence.ts:80-81`). | `writeExports` (`src/export.ts:43`), tests (`test/geofence.test.ts`, `test/scenarios.test.ts`) |

### `src/export.ts`
Defines `CSV_COLUMNS` (`src/export.ts:12`) and writes byte-stable `.json`, `.events.json`, and `.csv` output files.

| Function | What it does | Called by |
|---|---|---|
| `pointRow` (`src/export.ts:14`) | Copies a point with a formatted `timestamp` and `lat`/`lon` rounded to 6 decimals. | `writeExports` (`src/export.ts:41,43-44`) |
| `writeJson` (`src/export.ts:20`) | Writes UTF-8 LF-terminated JSON produced by `dumpPythonJson` with indent `2`. | `writeExports` (`src/export.ts:50,53`) |
| `csvField` (`src/export.ts:24`) | Quotes a CSV field when it contains a comma, quote, or newline. | `writeExports` (`src/export.ts:57`) |
| `writeExports` (`src/export.ts:28`) | Validates `scenario_id` filename safety and fault modes (`src/export.ts:31-36`), computes the SHA-256 `config_hash` over the canonical JSON (`src/export.ts:39-40`), detects events, creates `out_dir`, and writes `.json`, `.events.json`, and `.csv`. | `main` (`src/cli.ts:136`) |

### `src/python-json.ts`
This file exists for one reason: the retired v1 CLI was Python, and the TypeScript CLI must reproduce its bytes. Python's json module formats numbers, separators, and key order differently from JavaScript's `JSON.stringify`. This module re-creates Python's exact behavior so the parity golden files stay byte-identical.

| Function | What it does | Called by |
|---|---|---|
| `markFloat` / `isFloat` (`src/python-json.ts:4,13`) | Records in a `WeakMap` that a number was parsed from a JSON float literal (`100.0`), because a JavaScript `number` cannot tell it apart from an integer (`100`). | parser and dumper (`src/python-json.ts:134,150`), `copyCoordinateKinds` (`src/trace.ts:16`) |
| `compareStrings` (`src/python-json.ts:18`) | Compares strings code-point by code-point, matching how Python sorts strings for the output key order. | sorting in `src/geofence.ts:17,80`, `src/trace.ts:28`, `dumpPythonJson` (`src/python-json.ts:193`) |
| `isObject` (`src/python-json.ts:28`) | Checks a value is a non-array, non-null object. | `validate` (`src/config.ts:100,143`), `repr` (`src/python-json.ts:74`) |
| `repr` (`src/python-json.ts:46`) | Reproduces Python's `repr()` for error messages: quote choice, escapes, `None`, `True`, and `floatRepr` numbers (`src/python-json.ts:34`). | CLI errors (`src/cli.ts:38,77`), config errors (`src/config.ts:92,116`) |
| `entries` (`src/python-json.ts:85`) | Returns object entries preserving the key order the parser saw, because ordinary JS objects enumerate integer-like keys first. | `validate` (`src/config.ts:106`), `repr` (`src/python-json.ts:75`) |
| `parsePythonJson` (`src/python-json.ts:92`) | A hand-written JSON parser matching Python's json module: insertion key order (`keyOrder`, `src/python-json.ts:83`), safe integers or `bigint` (`src/python-json.ts:166-167`), non-finite values (`src/python-json.ts:165`), and Python-style "line X column Y (char Z)" error messages (`src/python-json.ts:95-99`). | `load` (`src/config.ts:187`) |
| `dumpPythonJson` (`src/python-json.ts:180`) | Serializes Python-style: keys sorted with `compareStrings`, indent `2` with `, ` separators (`src/python-json.ts:201-205`), and floats via `floatRepr` (whole floats keep `.0`, `-0.0`, `NaN`, `Infinity`, exponent form outside `[1e-4, 1e16)`). | `writeJson` (`src/export.ts:21`), `config_hash` (`src/export.ts:39`), tests writing configs (`test/geofence.test.ts:52,86`) |

### `src/numeric.ts`
Numeric helpers that reproduce Python's float behavior exactly.

| Function | What it does | Called by |
|---|---|---|
| `roundHalfEven` (`src/numeric.ts:3`) | Rounds halves to an even neighbour, matching Python's `round()`; used for the microsecond part of `addSeconds`. | `addSeconds` (`src/time.ts:76`) |
| `nextUp` (`src/numeric.ts:9`) | Smallest representable float greater than `value`; makes the dwell loop tolerant of float limits. | `dwellAt` (`src/trace.ts:102`) |
| `fixed` (`src/numeric.ts:18`) | Produces an exact decimal string from a float's binary value, scaling once to avoid double rounding. | `round` (`src/numeric.ts:38`), CSV columns (`src/export.ts:57-58`) |
| `round` (`src/numeric.ts:37`) | Rounds a finite number to `places` decimals the way Python's `round()` does. | `pointRow` (`src/export.ts:15`), `distance_m` (`src/geofence.ts:56`) |

### `src/time.ts`
Timestamp math built on `Timestamp = bigint` microseconds since the Unix epoch (`src/time.ts:3`), with explicit range limits (`src/time.ts:6-7`).

| Function | What it does | Called by |
|---|---|---|
| `parseIsoTimestamp` (`src/time.ts:50`) | Parses calendar dates, ISO week dates, optional fractional seconds, and `Z` or offset times; rejects impossible dates such as February 30 (`src/time.ts:22`); an offset with zero whole seconds counts as UTC (`src/time.ts:66-67`). | `parseStartTime` (`src/config.ts:51`) |
| `addSeconds` (`src/time.ts:73`) | Adds a possibly fractional number of seconds using `bigint` math and `roundHalfEven`; throws `RangeError` on overflow. | `travel` (`src/trace.ts:85,88`), `dwellAt` (`src/trace.ts:101,105`) |
| `timestamp` (`src/time.ts:82`) | Formats a `Timestamp` as UTC ISO 8601 ending in `Z`, using milliseconds when microsecond fields are non-zero. | `pointRow` (`src/export.ts:15`) |

### Supporting project files
- `package.json` — npm metadata and scripts: `sim`, `test` (vitest), `typecheck`, `receiver`, `test:receiver`, the `web:*` scripts, and `check`, which chains type-check, tests, receiver tests, and web build (`package.json:7-16`).
- `samples/scenarios.json:1-20` — Sample config with 4 locations (`A`–`D`), 2 vehicles (`VAN-1` at 30 km/h, `VAN-2` at 45 km/h), and 8 scenarios (`normal`, `skipped`, `repeated`, `out-of-order`, `return`, `stationary`, `deviation`, `two-vans`).
- `test/helpers.ts` — Shared test utilities: `SAMPLE` (`test/helpers.ts:7`), `tempDir` (`test/helpers.ts:11`), `runCli` which spawns `node bin/gps-sim.mjs` (`test/helpers.ts:21`), and `approx`, a pytest-like relative-tolerance comparison (`test/helpers.ts:27`).

## How the Python port was proven

Version 1 was Python (tag `v1-python`). Before any TypeScript was written, `parity/generate_golden.py` ran the Python CLI on the 20 cases listed in `parity/cases.json` — all 8 scenarios, a single-vehicle run of `two-vans`, each fault plus a chain of all three, custom geofences from `parity/configs/`, and 6 error cases — and stored the exit code, `stderr`, and every output file under `parity/golden/`. The TypeScript CLI must reproduce them byte for byte; only the invalid-JSON message is compared by prefix (`stderr_prefix`), because the parser wording differs between languages (`parity/cases.json:20`). `test/parity.test.ts` runs each case, compares the exit code and `stderr` exactly or by prefix, lists the output files recursively, and byte-compares every file (`test/parity.test.ts:28-52`). A coverage test pins the case count at 20 (`test/parity.test.ts:24-26`). The 57 Python unit tests were ported one to one into the vitest files below.

## Business rules

- **R1 — Valid JSON object root**: `load` wraps parse failures as `ConfigError` (`src/config.ts:186-193`), and `validate` requires an object root (`src/config.ts:100`). Proved by `test_cli_bad_or_missing_config` (non-dict root has no dedicated test).
- **R2 — `seed` must be an integer written without a decimal point and is traceability-only**: `validate` rejects non-integers (`src/config.ts:101`), and `integer` also rejects values the source JSON wrote as floats like `42.0` (`src/config.ts:60-63`); `seed` is copied to trace JSON (`src/export.ts:51`) without adding randomness. Export proved by `test_cli_exports_repeatable_bytes` (invalid `seed` has no dedicated test).
- **R3 — `start_time` must be ISO 8601 with a timezone**: `parseStartTime` throws when `parseIsoTimestamp` fails (`src/config.ts:50-54`); offsets convert to UTC and an offset with zero whole seconds counts as UTC (`src/time.ts:66-69`). UTC parsing proved by `test_normal_trace_waypoints_and_time` (invalid `start_time` has no dedicated test).
- **R4 — Coordinates must be finite `[lat, lon]` within bounds**: Every location and explicit geofence center must be a 2-element array with finite `lat` in `[-90, 90]` and `lon` in `[-180, 180]` (`src/config.ts:65-76`, used at `src/config.ts:107,117`). Proved by `test_load_rejects_invalid_config` and `test_invalid_fence_center_exits_with_code_two`.
- **R5 — Geofence radii must be positive finite numbers (booleans rejected)**: Shared `geofence_radius_m` and explicit `radius_m` use `validatePositive` (`src/config.ts:78-82`, used at `src/config.ts:110,118`); `finiteNumber` rejects `true` because booleans are not numbers (`src/config.ts:56-58`). Proved by `test_invalid_radius`.
- **R6 — Explicit `geofences` validation and override**: `geofences` must be a list; if non-empty, each entry needs a unique non-empty string `id`, valid `center`, and positive `radius_m` (`src/config.ts:111-121`); an empty list disables all fences because `fencesFor` returns it unchanged (`src/geofence.ts:17`). Proved by `test_invalid_radius`, `test_invalid_fence_center_exits_with_code_two`, and `test_sparse_trace_exports_only_a_possible_crossing` (empty `[]` and duplicate fence IDs have no dedicated test).
- **R7 — Vehicles and scenarios must be non-empty lists with unique non-empty string IDs**: `validateEntries` enforces non-empty list, string `id`, non-empty `id`, and uniqueness (`src/config.ts:84-97`). Valid path exercised across tests; invalid empty/duplicate IDs have no dedicated test.
- **R8 — Vehicle `speed_kmh` and `interval_s` must be positive finite numbers**: Checked in `validate` (`src/config.ts:125-132`). Proved by `test_load_rejects_invalid_config`.
- **R9 — Scenario waypoints require at least 2 known locations and non-negative finite `dwell_s`**: Checked in `validate` (`src/config.ts:136-154`). Proved by `test_load_rejects_invalid_config` and `test_invalid_scenario_options`.
- **R10 — Optional scenario `vehicles` must be a non-empty list of unique, defined vehicle IDs**: Checked in `validate` (`src/config.ts:155-168`). Proved by `test_invalid_scenario_options`.
- **R11 — Optional scenario `deviation` needs valid zero-based integer `leg` and finite `offset_m`**: `0 <= leg < waypoints.length - 1` with `integer` and finite `offset_m` (`src/config.ts:169-177`). Proved by `test_invalid_scenario_options`.
- **R12 — Unknown scenario or vehicle IDs raise `ConfigError`**: `select` throws when no entry matches (`src/config.ts:197-202`). Proved by `test_generate_rejects_unknown_ids`.
- **R13 — Distance uses haversine (`6_371_008.8` m Earth radius); mid-leg positions use linear lat/lon interpolation**: `src/geo.ts:3,16-29`. Proved by `test_haversine_small_step` and `test_interpolate`.
- **R14 — Vehicle selection precedence**: Explicit `vehicle_id` (`--vehicle`) overrides scenario config; if omitted and the scenario has no `vehicles`, the first configured vehicle runs; otherwise all vehicles in `scenario.vehicles` run (`src/trace.ts:21-29`). Proved by `test_explicit_vehicle_selection`, `test_cli_vehicle_selects_one_van`, `test_normal_trace_waypoints_and_time`, and `test_two_vans_have_independent_traces_and_events`.
- **R15 — Fixed-interval sampling with exact waypoint arrival**: Speed is `speed_kmh / 3.6` m/s (`src/trace.ts:59`); intermediate points are spaced by `interval_s`, and every non-zero leg ends on the waypoint at its true arrival timestamp (`src/trace.ts:81-96`). Proved by `test_normal_trace_waypoints_and_time` and `test_normal_legacy_trace`.
- **R16 — Zero-length legs add no point**: If `haversineM(a, b)` is `0`, `travel` returns early (`src/trace.ts:82-83`). Proved by `test_zero_length_leg_adds_no_point`.
- **R17 — Dwell emits stationary samples every `interval_s` and shifts later arrivals**: `dwellAt` emits points up to `nextUp(duration)` capped at `duration` and advances `elapsed` by `duration` (`src/trace.ts:98-108`, `src/numeric.ts:9-15`). Proved by `test_stationary_samples_and_fence`.
- **R18 — Deviation detours via a left-normal shifted midpoint**: When `leg == deviation.leg`, `shiftedMidpoint` offsets the leg midpoint left by `offset_m` and the leg is split into two `travel` calls (`src/trace.ts:31-51,117-120`). Zero-length/polar legs or out-of-range coordinates throw `ConfigError` (`src/trace.ts:39,44-46`). Detour geometry proved by `test_deviation_midpoint_and_fence` (error branches have no dedicated test).
- **R19 — Numeric guards and strictly increasing timestamps**: A zero `stepDistance` (`src/trace.ts:61-64`), non-increasing timestamps at microsecond precision (`src/trace.ts:71-72`), and timestamp overflow from `addSeconds` (`src/trace.ts:126-129`) all raise `ConfigError`. Strict increase proved by `test_normal_legacy_trace` and `test_two_vans_have_independent_traces_and_events` (overflow error branches have no dedicated test).
- **R20 — Multi-vehicle sorting and per-vehicle sequence numbers**: Each vehicle has its own `0..N-1` `seq` (`src/trace.ts:75`), and combined output is sorted by `(timestamp, vehicle_id, seq)` (`src/trace.ts:26-28`). Proved by `test_two_vans_have_independent_traces_and_events`.
- **R21 — Deterministic fault rules applied in order without mutating input**: `applyFaults` (`src/faults.ts:13-33`) copies the list and replaces changed points with new objects:
  - `duplicate_timestamps`: indices `9, 19, 29, ...` copy timestamp from `index - 1` (`src/faults.ts:16-19`).
  - `out_of_order_timestamps`: swaps timestamps of pairs `(9, 10), (29, 30), ...` (`src/faults.ts:20-25`); leaves an unpaired last point untouched.
  - `drop_points`: removes every 5th point (`(index + 1) % 5 === 0`, `src/faults.ts:26-27`).
  - Unknown mode throws `ConfigError` (`src/faults.ts:28-29`).
  Proved by `test_fault_changes_only_expected_points`, `test_out_of_order_leaves_unpaired_point_untouched`, and `test_cli_fault_flags_are_repeatable_and_byte_stable`.
- **R22 — Default circular geofence radius is `100` m**: When `geofences` is absent, one fence is created per location using `geofence_radius_m` or `100` (`src/geofence.ts:18-23`). Proved by `test_sample_events`.
- **R23 — Inclusive geofence boundary (`<=`) and 1-decimal distance**: The inside check is `distance <= fence.radius_m` (`src/geofence.ts:63`); `distance_m` is rounded with `round(distance, 1)` (`src/geofence.ts:56`). Proved by `test_boundary_initial_inside_and_exit`.
- **R24 — State-transition geofence events, `initial_inside`, and `open`**: The first sample inside emits `enter` with `reason="initial_inside"` (`src/geofence.ts:65-67`); later events emit only on inside/outside transitions per `(vehicle_id, fence_id)` (`src/geofence.ts:63-70`); active enters at trace end get `open: true` with no invented exit (`src/geofence.ts:79`). Proved by `test_sample_events`, `test_boundary_initial_inside_and_exit`, `test_state_is_independent_for_interleaved_vehicles`, `test_stationary_samples_and_fence`, and `test_two_vans_have_independent_traces_and_events`.
- **R25 — Missed crossing detection between consecutive outside points**: If both `prior` and `point` are outside a fence but `closestApproach(prior, point, center)` reaches the radius, `detectEvents` emits `possible_missed_crossing` carrying the second point's fields, `previous_seq`, and rounded closest distance (`src/geofence.ts:71-73`). Proved by `test_sparse_trace_exports_only_a_possible_crossing`.
- **R26 — Deterministic event ordering**: `detectEvents` sorts events by `(timestamp, seq, fence_id, type)` (`src/geofence.ts:80-81`). Proved by `test_sample_events` and `test_events_file_is_byte_identical_on_two_cli_runs`.
- **R27 — Filename safety, fault suffixes, and conditional `faults` metadata**: `scenario_id` cannot contain `/`, `\`, `:`, or `\0` (`src/export.ts:31-33`); fault modes must be in `MODES` (`src/export.ts:34-36`); the output basename is `scenario_id` plus one `.<mode>` suffix per flag, and `"faults"` is written to JSON only when faults are used (`src/export.ts:37-38,50-54`). Proved by `test_cli_fault_flags_are_repeatable_and_byte_stable` (illegal characters in `scenario_id` have no dedicated test).
- **R28 — Byte-identical output formatting and `config_hash`**: JSON uses Python-style dumping with sorted keys and indent `2` (`src/python-json.ts:180-207`); CSV uses LF newlines and `fixed(lat, 6)` (`src/export.ts:56-59`); timestamps are UTC `Z` with seconds or milliseconds (`src/time.ts:82-88`); `config_hash` is SHA-256 over the canonical dump (`src/export.ts:39-40`). Proved by `test_cli_exports_repeatable_bytes` and `test_events_file_is_byte_identical_on_two_cli_runs`.
- **R29 — CLI exit code `2` and no output directory on error**: `main` catches argument, config, and file-system errors, prints to `stderr`, and returns `2` (`src/cli.ts:138-150`); `writeExports` validates `scenario_id` and faults before `mkdirSync` runs (`src/export.ts:31-49`). Proved by `test_cli_bad_or_missing_config` and `test_invalid_fence_center_exits_with_code_two`.
- **R30 — JSON numbers keep Python's int/float distinction at their original slots**: The parser marks float literals (`src/python-json.ts:130-134,148-150`), and `markFloat`/`isFloat` carry those marks through objects and arrays (`src/python-json.ts:1-16`), so `100` and `100.0` serialize differently and the marks can move through generated points via `copyCoordinateKinds`. Proved by all 20 parity cases.
- **R31 — Timestamps are exact `bigint` microseconds**: `addSeconds` uses integer math with banker's rounding for the fractional part (`src/time.ts:73-80`) instead of float seconds, and `timestamp` prints milliseconds when the microsecond fields are non-zero (`src/time.ts:82-88`). Proved by `test_normal_legacy_trace` and the `normal` parity case.

## Tests

`npm test` runs 78 vitest tests: 57 unit tests across the files below plus 20 golden parity cases and 1 coverage check (`README`'s Status table).

### `test/cli.test.ts`
- `test_cli_exports_repeatable_bytes` (`test/cli.test.ts:11`) -> Two CLI runs on `normal` produce byte-identical LF-only JSON and CSV files matching `config_hash`, `seed` `42`, 82 points, timestamps, and CSV values.
- `test_cli_bad_or_missing_config` (`test/cli.test.ts:47`) -> Broken JSON or a missing config file makes the CLI exit with code `2`, print the filename to `stderr`, and not create `--out`.

### `test/config.test.ts`
- `test_load_rejects_invalid_config` (`test/config.test.ts:19`) -> `load` throws `ConfigError` for non-positive `speed_kmh` or `interval_s`, out-of-range `lat` or `lon`, unknown waypoints, and fewer than 2 waypoints.
- `test_generate_rejects_unknown_ids` (`test/config.test.ts:32`) -> `generate` throws `ConfigError` for an unknown scenario ID or an unknown vehicle ID.

### `test/faults.test.ts`
- `test_fault_changes_only_expected_points` (`test/faults.test.ts:23`) -> Each fault mode (`duplicate_timestamps`, `out_of_order_timestamps`, `drop_points`) changes only the exact expected points and leaves the input list unmutated.
- `test_out_of_order_leaves_unpaired_point_untouched` (`test/faults.test.ts:32`) -> On a 10-point trace where index 9 has no index 10 partner, `out_of_order_timestamps` leaves all points unchanged.
- `test_cli_fault_flags_are_repeatable_and_byte_stable` (`test/faults.test.ts:37`) -> Multiple `--fault` flags apply in flag order, write byte-stable suffixed files with `"faults"` metadata, and leave normal files untouched.
- `test_cli_vehicle_selects_one_van` (`test/faults.test.ts:65`) -> `--vehicle VAN-2` on `two-vans` exports only `VAN-2` points.

### `test/geo.test.ts`
- `test_haversine_small_step` (`test/geo.test.ts:5`) -> `haversineM` returns `1111.95` m (within `0.05` m) for a `0.01`-degree step north or east from `(0, 0)`.
- `test_interpolate` (`test/geo.test.ts:9`) -> `interpolate([0, 2], [4, 6], 0.25)` returns `[1, 3]`.

### `test/geofence.test.ts`
- `test_sample_events` (`test/geofence.test.ts:24`) -> Sample scenarios (`normal`, `skipped`, `repeated`, `out-of-order`, `return`) emit the exact expected `(type, fence_id, seq)` list, with `initial_inside` only on the first event and `open` only on the last.
- `test_boundary_initial_inside_and_exit` (`test/geofence.test.ts:32`) -> A point at distance equal to `radius_m` starts inside (`initial_inside`), and leaving emits `exit` and clears `open`.
- `test_sparse_trace_exports_only_a_possible_crossing` (`test/geofence.test.ts:46`) -> A sparse trace jumping across a midway fence exports only one `possible_missed_crossing` event with `previous_seq: 0` and `distance_m: 0`.
- `test_state_is_independent_for_interleaved_vehicles` (`test/geofence.test.ts:62`) -> Interleaved `VAN-1` and `VAN-2` points keep separate active fence state so `VAN-2`'s enter stays open after `VAN-1` exits.
- `test_invalid_radius` (`test/geofence.test.ts:74`) -> `validate` rejects `0`, `-1`, `Infinity`, and `true` for both `geofence_radius_m` and explicit `geofences[].radius_m`.
- `test_invalid_fence_center_exits_with_code_two` (`test/geofence.test.ts:82`) -> Out-of-range explicit fence center throws `ConfigError` in `load`, exits with code `2` in `main`, and does not create `--out`.
- `test_events_file_is_byte_identical_on_two_cli_runs` (`test/geofence.test.ts:99`) -> Two CLI runs produce byte-identical LF-only event JSON matching the trace's `config_hash` and point fields.

### `test/scenarios.test.ts`
- `test_stationary_samples_and_fence` (`test/scenarios.test.ts:11`) -> `stationary` emits 6 dwell samples at `B` (7 points total at `B`), delays arrival at `C` by 30 s, and emits only one `enter` and one `exit` for `B`.
- `test_deviation_midpoint_and_fence` (`test/scenarios.test.ts:24`) -> `deviation` starts at `A`, ends at `B`, peaks at ~300 m left offset without negative offset, and ends with an open `enter` at `B`.
- `test_two_vans_have_independent_traces_and_events` (`test/scenarios.test.ts:47`) -> `two-vans` merges both vans in `(timestamp, vehicle_id, seq)` order, matches single-van runs per vehicle, has `VAN-2` arrive earlier than `VAN-1`, and detects enters for both vans at `A`, `B`, and `C`.
- `test_normal_legacy_trace` (`test/scenarios.test.ts:74`) -> `normal` emits 82 strictly increasing points from `2026-01-01T00:00:00Z` `(0, 0)` to `2026-01-01T00:06:40.302Z` `(0.01, 0.02)`.
- `test_invalid_scenario_options` (`test/scenarios.test.ts:95`) -> `validate` rejects negative `dwell_s`, unknown dwell waypoints, empty/duplicate/unknown scenario `vehicles`, out-of-range `deviation.leg`, and infinite `deviation.offset_m`.

### `test/trace.test.ts`
- `test_normal_trace_waypoints_and_time` (`test/trace.test.ts:9`) -> `normal` hits `A -> B -> C -> D` in order with contiguous `seq`, 5 s / ~41.67 m mid-leg steps, and exact `< 5` s waypoint arrivals matching `distance / speed`.
- `test_zero_length_leg_adds_no_point` (`test/trace.test.ts:38`) -> Waypoints `["A", "A", "B"]` match `["A", "B"]` exactly.
- `test_explicit_vehicle_selection` (`test/trace.test.ts:48`) -> Passing `VAN-2` (60 km/h) returns only `VAN-2` points and fewer points than the 30 km/h default.

### `test/parity.test.ts`
- `parity covers all recorded cases` (`test/parity.test.ts:24`) -> Pins `parity/cases.json` at exactly 20 cases so a deleted golden case cannot go unnoticed.
- One test per case (`test/parity.test.ts:28`) -> Runs the CLI in a temp directory, compares the exit code, compares `stderr` exactly or by prefix, and byte-compares every output file against the committed files under `parity/golden`.

## Web toolkit

The web app is a separate Vite project under `web/`; `web/README.md` documents it. It has no automated UI tests yet — the pages were checked by hand in a browser (see the README Status table). Shared map building blocks live at the top of `web/src/` (`web/src/main.tsx` mounts the app, `web/src/BaseMap.tsx` is the shared Leaflet map, `web/src/mapServices.ts` holds the online/offline map services).

### Fleet Simulator — `web/src/features/fleet/`
The QA workhorse: load device traces and geofences, watch the fleet play back on a map, steer devices manually, and compare a backend's geofence events with what actually happened. Main modules, by folder structure: `web/src/features/fleet/store/useSimulationStore.ts` (state), `web/src/features/fleet/modules/simulation/engine.ts` (playback), `web/src/features/fleet/modules/api/apiClient.ts` and `web/src/features/fleet/modules/api/sendQueue.ts` (sending points with a start stagger and a cap on concurrent requests), `web/src/features/fleet/modules/diff/geofenceDiff.ts` (backend event diff), and `web/src/features/fleet/modules/import-export/` (`session.ts` save/load, `parse.ts` input formats, `exportActualPath.ts` and `geofenceCsv.ts` exports, `sample.ts` demo data). The panel components live under `web/src/features/fleet/components/`.

### Scenario Builder — `web/src/features/builder/`
Builds a scenario graphically and exports the same JSON the CLI consumes. Main modules: `web/src/features/builder/store/useBuilderStore.ts` (state), `web/src/features/builder/modules/route-builder/` (`routeBuilder.ts` straight-line routes, `autoRoad.ts` OSRM road routing when online maps are on), `web/src/features/builder/modules/scenario-json-generator/generator.ts` (scenario JSON), `web/src/features/builder/modules/device-generator/deviceGenerator.ts`, `web/src/features/builder/modules/geofence-manager/geofenceManager.ts`, `web/src/features/builder/modules/validation/schema.ts` (output validation), `web/src/features/builder/modules/scenario-engine/presets.ts`, and `web/src/features/builder/modules/import-export/` (`library.ts` browser-local scenario library, `io.ts` project files and per-device ZIPs). `web/src/features/builder/modules/map-ui/placeSearch.ts` supports the online place search.

### Path Visualizer — `web/public/tools/path-visualizer/`
A static tool page (README.md inside the folder). It reads local JSON or CSV traces — including this CLI's output, where CSV uses `vehicle_id,seq,timestamp,lat,lon` — draws one coloured line per vehicle, and shows path statistics and playback. It makes no receiver requests, which makes it useful for eyeballing generated or exported traces without a backend.

### Live Manual Simulator — `web/public/tools/live-manual-simulator/`
A static tool page. It plays back an array of devices with manual drag control, optionally posts one point per request to an endpoint such as the mock receiver, and exports actual paths as JSON, geofence crossings as CSV, and the current map as PNG. Its README.md documents the input shape (`devices` with `coordinates` arrays) and the bearer-token behavior.

### Path Maker — `web/public/tools/path-maker/`
A static tool page. You click or drag points on a map, set a device ID, speed, and interval, and send single points, replay the route, or send a batch to the receiver; each response is shown in a debug console. Its README.md documents the point shape `{deviceId, lat, lon, timestamp, speed}` and the route JSON export.

## Mock receiver

`mock-receiver/server.mjs` is a small Node HTTP server for testing the web tools against a realistic backend. `npm run receiver` (or the `web:dev` command) starts it on `127.0.0.1`, port `8787` or `PORT` (`mock-receiver/server.mjs:100-104`).

- **Endpoints**: `POST /api/gps` accepts one point or an array (`mock-receiver/server.mjs:81-96`); `GET /api/gps/received` returns counts per device and the last 50 points (`mock-receiver/server.mjs:59`); `DELETE /api/gps/received` clears them (`mock-receiver/server.mjs:60-64`); other routes return `404`/`405`.
- **Validation rules** (`validate`, `mock-receiver/server.mjs:26-35`): a string `deviceId` (or `vehicle_id`) that is not blank, finite `lat` within ±90 and `lon` (or `lng`) within ±180, an ISO timestamp with a timezone that names a real calendar date (`validTimestamp`, `mock-receiver/server.mjs:18-24`), and an optional finite numeric `speed`. The response is `{accepted, rejected: [{index, reason}]}`; HTTP `400` when every point is rejected, HTTP `413` above a 4 MiB batch (`mock-receiver/server.mjs:74`).
- **Fault options**: `--fail-rate 0.1` makes ingestion return HTTP `503` before recording (`mock-receiver/server.mjs:67`), and `--latency-ms 200` delays each ingestion (`mock-receiver/server.mjs:66`). Both are validated at startup (`mock-receiver/server.mjs:38-39`).
- **CORS**: only loopback origins are allowed; foreign origins get `403` (`localOrigin`, `mock-receiver/server.mjs:8-16`).
- **Tests**: 5 `node:test` tests in `mock-receiver/server.test.mjs` — acceptance and the latest-50 retention (`mock-receiver/server.test.mjs:20`), rejection of invalid points with indexed reasons (`mock-receiver/server.test.mjs:31`), mixed batches and clearing history (`mock-receiver/server.test.mjs:43`), fail-rate returning `503` without recording (`mock-receiver/server.test.mjs:54`), and preflight plus foreign-origin rejection (`mock-receiver/server.test.mjs:60`). Run them with `npm run test:receiver`.

## Run and debug

All commands below run from the repository root (`D:\github-portfolio\gps-trace-simulator`) with Node.js 24 or newer.

### 1. Install dependencies and run the full check
```sh
npm ci
npm run check
```
`npm run check` chains `typecheck`, the vitest suite, the mock receiver tests, and the web build (`package.json:16`).

### 2. Run all CLI tests
```sh
npm test
```
This runs `vitest run`: the unit tests, the 20 parity cases, and the coverage check.

### 3. Run one test (`-t`) or one file
`-t` matches test names by substring (similar to Playwright's `-g`):
```sh
npm test -- -t test_sparse_trace
npm test -- test/geofence.test.ts
```
Run the mock receiver tests with `npm run test:receiver`.

### 4. Pause and inspect with `--inspect-brk`
Node's inspector is the equivalent of Python's breakpoint() statement. Run the CLI with the inspector, set breakpoints in the editor or Chrome DevTools at the line you care about (for example inside `detectEvents` at `src/geofence.ts:63`), and step from there:
```sh
node --inspect-brk bin/gps-sim.mjs generate samples/scenarios.json --scenario normal --out out/
```
Useful Chrome DevTools steps: resume, step over, step into, and inspect the `points` variable in the Scope pane. Node keeps the process alive until the debugger detaches.

### 5. Reading a Node stack trace
Node prints the error message first, then the call frames. Unlike Python, the **first frame after the message is the function that threw**; the frames below it are the callers. Read top-down from the throwing line. `load` converts parser errors into `ConfigError` with the parser message inline (`src/config.ts:188-193`), so a bad config shows one clear error instead of a nested cause.

### 6. Run the CLI on a sample
```sh
npm run sim -- generate samples/scenarios.json --scenario normal --out out/
```
Try optional flags to inspect other modes:
```sh
npm run sim -- generate samples/scenarios.json --scenario two-vans --vehicle VAN-2 --fault drop_points --out out/
```

### 7. CI
`.github/workflows/tests.yml` runs on every push to `main` and pull request: `npm ci`, type-check, the vitest suite, receiver tests, the web build, and a byte-identical output check that generates `normal` twice and diffs the folders (`.github/workflows/tests.yml:31-35`).

## Change a small feature (exercise)

**Goal**: Add a fourth deterministic fault mode called `freeze_position` that simulates a stuck GPS fix by making every 10th point (0-based indices `9, 19, 29, ...`) copy `lat` and `lon` from the previous point while keeping its own `timestamp` and `seq`.

Follow these TDD steps (do not skip step 1):

1. **Write the failing test first** in `test/faults.test.ts`:
   - Add a new test function that calls `applyFaults(points, ["freeze_position"])` on the `normal` trace.
   - Assert that indices `9, 19, 29, ...` keep their original `timestamp` and `seq`, have `lat`/`lon` equal to `original[i - 1]`, and that all other points and the original list remain unchanged.
   - Add a CLI check (similar to `test_cli_fault_flags_are_repeatable_and_byte_stable` at `test/faults.test.ts:37`) verifying `--fault freeze_position` exits with `0` and writes `normal.freeze_position.json`, `.csv`, and `.events.json`.
2. **Run the test and confirm it fails**: `npm test -- -t freeze_position`. It should fail with `ConfigError: Unknown fault mode 'freeze_position'`.
3. **Register the mode** in `src/faults.ts:5`:
   - Add `"freeze_position"` to the `MODES` constant.
   - `src/cli.ts:75-79` (flag validation) and `src/export.ts:34-36` (export validation) both import `MODES`, so the CLI flag and export checks accept the new mode with zero edits to those two files. The `--fault` help text is built from `MODES` (`src/cli.ts:10-14`), so it updates automatically too.
4. **Implement the transform** in `applyFaults` (`src/faults.ts:16-31`):
   - Add an `else if (mode === "freeze_position")` branch that loops `index` from `9` by `10` and replaces each point with a new object spreading the old point and overriding `lat` and `lon` from `result[index - 1]`, so the input points are never mutated.
   - Call `copyCoordinateKinds(result[index - 1], result[index])` so the int/float marks for the copied coordinates follow the source point (R30).
5. **Re-run all tests** with `npm test` and confirm everything passes, including the 20 parity cases. No golden case uses the new mode, so parity stays green; the usage-string change in step 3 does not affect any recorded `stderr`.
6. **Update documentation** in the README's "Scenarios and faults" section to list `freeze_position` alongside the existing fault modes.

## Interview questions

1. **Why do repeated runs always produce byte-identical files, and what does `seed` do?**
   There is no random number generator anywhere in the code. `writeJson` serializes with `dumpPythonJson`, which sorts keys and enforces LF newlines (`src/python-json.ts:180-207`), CSV enforces LF newlines and 6-decimal formatting (`src/export.ts:56-59`), and both points and events are explicitly sorted (`src/trace.ts:26-28`, `src/geofence.ts:80-81`). `seed` is validated as an integer (`src/config.ts:101`) and written into trace JSON for traceability only (`src/export.ts:51`).

2. **Why are some point timestamps not exact multiples of `interval_s`?**
   In `travel` (`src/trace.ts:81-96`), intermediate samples are placed every `interval_s`, but each non-zero leg finishes on the exact waypoint coordinates at the true arrival time `elapsed + distance / speed`. Later legs continue from that exact arrival time, so fractional seconds carry forward.

3. **How does the tool handle a vehicle that crosses a geofence between two sparse GPS samples?**
   When two consecutive points for the same vehicle are both outside a fence, `detectEvents` calls `closestApproach` (`src/geofence.ts:26-40,71-73`), which projects the straight segment around the fence center and measures the minimum distance. If that distance is within the radius, it emits `possible_missed_crossing` with `previous_seq` instead of faking `enter` and `exit`.

4. **What happens if a vehicle starts inside a fence or finishes the route inside one?**
   If the vehicle's first sample is within the radius, `detectEvents` emits an `enter` with `reason="initial_inside"` (`src/geofence.ts:65-67`). If an `enter` is still in the `active` map after all points are processed, it marks the event `open: true` and never invents an `exit` (`src/geofence.ts:79`).

5. **Why does the repo have its own JSON parser and dumper instead of `JSON.parse` and `JSON.stringify`?**
   The retired Python v1 formatted its output with Python's json module: different separators, key ordering, float rendering (`100.0` keeps `.0`, `-0.0`, exponent ranges), and error messages with line and column. `parsePythonJson` and `dumpPythonJson` reproduce that byte for byte (`src/python-json.ts:92,180`), and `markFloat`/`isFloat` keep the int/float distinction that JavaScript numbers cannot express (`src/python-json.ts:1-16`). Without them the 20 parity cases could not pass.

6. **Why are timestamps `bigint` microseconds instead of JavaScript `Date` milliseconds?**
   The traces need microsecond precision and exact arithmetic; `Date` only has whole milliseconds as floats. `addSeconds` does `bigint` math with `roundHalfEven` for the fractional second (`src/time.ts:73-80`), rejects overflow with a range check (`src/time.ts:6-7,78`), and `timestamp` formats it back to ISO 8601 (`src/time.ts:82-88`).

7. **How do multi-vehicle scenarios keep each vehicle's state and sequence numbers separate?**
   `generate` calls `generateVehicle` once per vehicle (`src/trace.ts:24-27`), so each vehicle builds its own `seq` from `0` (`src/trace.ts:75`), then merges and sorts all points by `(timestamp, vehicle_id, seq)`. During geofence evaluation, `detectEvents` keys active fences by `(vehicle, fence_id)` and keeps `previous` points per vehicle (`src/geofence.ts:44-45,76`).

8. **Why are faults applied after trace generation, and how do you avoid mutating original data?**
   Keeping faults in a separate post-processing step keeps normal trace generation clean and guarantees faults never leak into normal runs. `applyFaults` copies the array (`src/faults.ts:14`) and replaces changed points with new objects via `withTimestamp` (`src/faults.ts:7-11`) instead of editing the input points in place.

9. **How does the CLI prevent half-written output when a config is invalid?**
   `main` runs `load`, `generate`, and `applyFaults` before `writeExports` (`src/cli.ts:134-136`), and `writeExports` validates `scenario_id` and the fault modes before `mkdirSync` (`src/export.ts:31-49`). Any caught error prints to `stderr` and returns `2` with no output folder created (`src/cli.ts:138-150`).

10. **Why does `validate()` return the original `data` object instead of a cleaned copy?**
    `validate` (`src/config.ts:99,179`) preserves the exact decoded JSON structure so `writeExports` can compute a stable SHA-256 `config_hash` over the canonical dump (`src/export.ts:39-40`). That hash is stored in both `.json` and `.events.json` (`src/export.ts:50-55`) so trace and event files can be tied back to the exact config.

11. **Why does the CLI print Python-style errors like `[Errno 2] No such file or directory`?**
    Error `stderr` is part of the parity contract. `ioErrors` (`src/cli.ts:96-108`) maps Node error codes to Python errno text, `pythonPath` (`src/cli.ts:110-117`) renders paths with native separators, and `repr` (`src/python-json.ts:46`) renders IDs the way Python does. The golden cases compare `stderr` exactly, except the JSON parser message, which is compared by prefix because the wording differs between languages.

## Self-check

Try answering these five questions from memory without looking at the code:

1. Walk through the exact order of function calls from `npm run sim -- generate ...` to the three files on disk.
2. Why does `out_of_order_timestamps` leave a 10-point trace completely unchanged, while `duplicate_timestamps` modifies index `9`?
3. If `samples/scenarios.json` defines `geofences: []` alongside `geofence_radius_m: 100`, how many fences are evaluated and why?
4. In `detectEvents`, what are the exact conditions required to emit `enter` (with vs. without `initial_inside`), `exit`, `possible_missed_crossing`, and `open: true`?
5. Why can `dumpPythonJson` tell `100` and `100.0` apart when both are JavaScript `number`s, and which file makes that possible?

## Glossary

- **Trace** — the ordered list of GPS samples the CLI generates; written as `.json` and `.csv`.
- **Point** — one sample: `vehicle_id`, `seq`, `timestamp`, `lat`, `lon`.
- **seq** — a vehicle's zero-based sample number, restarting at `0` per vehicle.
- **interval_s** — the sampling interval in seconds; intermediate samples are spaced by it.
- **Scenario** — one route definition: `id`, `waypoints`, optional `vehicles` and `deviation`.
- **Waypoint** — a named location from `locations`; optionally a dwell stop with `dwell_s`.
- **Deviation** — an optional sideways detour on one leg of the route.
- **Fault** — a deterministic post-processing defect: `duplicate_timestamps`, `out_of_order_timestamps`, or `drop_points`.
- **Fence** — a circular geofence with `id`, `center`, and `radius_m`.
- **enter / exit** — inside-to-active and active-to-outside state-transition events.
- **possible_missed_crossing** — an event emitted when two consecutive outside samples straddle a fence; carries `previous_seq`.
- **initial_inside** — the `enter` reason when the first sample is already inside a fence.
- **open** — `true` on an `enter` that has no matching `exit` by the end of the trace.
- **config_hash** — SHA-256 over the canonical JSON of the config, stored in both output JSON files.
- **Parity case** — one recorded CLI invocation in `parity/cases.json` with its golden files in `parity/golden`.
- **Golden file** — the committed reference output the TypeScript CLI must reproduce byte for byte.
- **Mock receiver** — the local HTTP endpoint the web tools send points to, with controllable failure and latency.
