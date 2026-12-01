# Learning guide: gps-trace-simulator

> How this guide was made: drafted with AI assistance from the code as of 2026-12-01, then checked by script (every `file:line` exists and is in range; every function and test named exists). If code and guide disagree, the code wins. Run the commands yourself while reading.

Software that consumes GPS data needs predictable test input with known ground truth, while recorded device logs are noisy and irregular. `gps-trace-simulator` reads a JSON scenario file and produces deterministic GPS traces and circular-geofence event logs as JSON and CSV files. The tool uses no randomness, so the same config always produces byte-identical files that you can verify and diff in automated tests.

## How it works

Data flows through six steps from CLI input to output files:

1. **Parse CLI arguments** — `main` (`gps_sim/__main__.py:13`) reads `generate <config> --scenario <id> [--vehicle <id>] [--fault <mode> ...] --out <dir>`.
2. **Load and validate config** — `load` (`gps_sim/config.py:178`) reads the JSON file and calls `validate` (`gps_sim/config.py:108`), which checks `start_time` via `parse_start_time` (`gps_sim/config.py:59`), coordinates, geofences, vehicles, and scenarios.
3. **Generate GPS points** — `generate` (`gps_sim/trace.py:19`) picks the scenario and vehicle(s) with `select` (`gps_sim/config.py:191`) and calls `_generate_vehicle` (`gps_sim/trace.py:54`). Inside it, `travel` (`gps_sim/trace.py:83`) walks legs using `haversine_m` (`gps_sim/geo.py:9`) and `interpolate` (`gps_sim/geo.py:22`), `_shifted_midpoint` (`gps_sim/trace.py:34`) handles detours, and `dwell_at` (`gps_sim/trace.py:103`) adds stationary samples. Multi-vehicle points are sorted by `(timestamp, vehicle_id, seq)`.
4. **Inject optional faults** — if `--fault` was passed, `apply_faults` (`gps_sim/faults.py:11`) copies the point list and applies each fault mode in flag order.
5. **Detect geofence events** — `write_exports` (`gps_sim/export.py:40`) builds fences with `fences_for` (`gps_sim/geofence.py:38`) and runs `detect_events` (`gps_sim/geofence.py:68`), which uses `haversine_m` (`gps_sim/geo.py:9`) for inside checks and `_closest_approach` (`gps_sim/geofence.py:49`) for missed crossings.
6. **Write output files and exit** — `write_exports` (`gps_sim/export.py:40`) formats points via `_point_row` (`gps_sim/export.py:24`) and `_timestamp` (`gps_sim/export.py:18`), writes JSON via `_write_json` (`gps_sim/export.py:34`), and writes CSV directly. `main` returns `0` on success, or prints to `stderr` and returns `2` on `ConfigError` or `OSError` (`gps_sim/__main__.py:30-33`).

Real command from `README.md:29`:

```powershell
python -m gps_sim generate samples/scenarios.json --scenario normal --out out/
```

What it prints: nothing to `stdout` or `stderr` on success (exit code `0`). It writes three files: `out/normal.json`, `out/normal.csv`, and `out/normal.events.json`. The first three lines of `out/normal.csv` are:

```csv
vehicle_id,seq,timestamp,lat,lon
VAN-1,0,2026-01-01T00:00:00Z,0.000000,0.000000
VAN-1,1,2026-01-01T00:00:05Z,0.000000,0.000375
```

If the config or ID is invalid (for example `--scenario missing`), it prints `gps_sim: Unknown scenario 'missing'` to `stderr` and exits with code `2`.

## Python you need for this repo

Only constructs actually used in this codebase are listed below.

| Python construct | Meaning | TypeScript equivalent | Used at |
|---|---|---|---|
| `dict` | Mutable key-value map (`{k: v}`), accessed with `d[k]` or `d.get(k, default)`. | `Record<K, V>` or plain object `{}` | `gps_sim/geofence.py:71` |
| `list` / `tuple` | `list` is a mutable array (`[...]`); `tuple` is an immutable fixed sequence (`(...)`). | `T[]` (`list`) and `readonly [A, B]` (`tuple`) | `gps_sim/faults.py:8`, `gps_sim/geo.py:24` |
| `set` | Unordered collection of unique items for fast membership checks (`x in ids`). | `Set<T>` | `gps_sim/config.py:97` |
| `TypedDict` and `NotRequired` | Static schema for a `dict` with required and optional keys; still a plain `dict` at runtime. | `interface` with optional `?` fields | `gps_sim/config.py:35-39` |
| `Literal[...]` | Type restricted to exact constant values. | String literal union (`"enter" \| "exit"`) | `gps_sim/geofence.py:31` |
| `TypeVar` | Generic type parameter constrained to specific types (`Vehicle`, `Scenario`). | Generic `<T extends Vehicle \| Scenario>` | `gps_sim/config.py:188` |
| Union `\|` and `None` | A value may be one of several types or nullish (`list[str] \| None = None`). | `string[] \| null = null` | `gps_sim/__main__.py:13` |
| `Sequence[T]` | Read-only type accepting any indexable sequence (`list`, `tuple`). | `readonly T[]` | `gps_sim/geo.py:9` |
| `cast(Type, value)` | Tells static type checkers to treat `value` as `Type` with no runtime effect. | `value as Config` | `gps_sim/config.py:175` |
| Subclassing exceptions + `raise ... from error` | Custom error class (`class ConfigError(ValueError)`) and chained error cause. | `class ConfigError extends Error` + `throw new ConfigError(..., { cause: error })` | `gps_sim/config.py:15`, `gps_sim/config.py:184` |
| `with` statement | Context manager that closes a file automatically even if an error is raised. | `try { ... } finally { file.close(); }` | `gps_sim/config.py:181` |
| `Path` and `/` operator | Object-oriented filesystem path; `/` joins segments cleanly across OSes. | `path.join(outDir, name)` | `gps_sim/export.py:58` |
| Comprehensions & generator expressions | Inline expressions that map/filter into a `list`/`set` (`[...]`, `{...}`) or lazy iterator (`(...)`). | `.map(...)` / `.filter(...)` | `gps_sim/export.py:54`, `gps_sim/trace.py:28` |
| Unpacking `*` and `**` | `*b` spreads sequence items into args; `{**a, "k": v}` clones and overrides a dict. | Spread syntax `fn(...b)` and `{ ...a, k: v }` | `gps_sim/trace.py:100`, `gps_sim/faults.py:17` |
| Slicing `[start:stop:step]` | Extracts or deletes sub-ranges; negative indices count from the end (`events[-1:]`). | `.slice(start, stop)` (no native step-delete) | `gps_sim/faults.py:24` |
| Keyword-only params (`*`) | Parameters after `*` must be passed by name (`*, faults=()`). | Destructured options `{ faults = [] } = {}` | `gps_sim/export.py:42` |
| Nested functions + `nonlocal` | Inner helper function that can reassign a variable in the outer function's scope. | Inner function mutating an outer `let` variable | `gps_sim/trace.py:83-85` |
| `lambda` | Inline single-expression anonymous function, used as sort key. | Arrow function `(e) => ...` | `gps_sim/geofence.py:101` |
| `zip` and `enumerate` | `zip` pairs items from two sequences; `enumerate` adds a 0-based index. | `arr.map((v, i) => ...)` or indexed `for` loop | `gps_sim/trace.py:123` |
| Chained comparisons | Checks both bounds in one expression (`-90 <= lat <= 90`). | `lat >= -90 && lat <= 90` | `gps_sim/config.py:83` |
| `type(x) is not int` | Exact type check, needed because `bool` subclasses `int` (`isinstance(True, int)` is `True`). | `typeof x !== "number"` | `gps_sim/config.py:71` |
| Leading underscore `_name` | Convention marking a helper function as private to its module. | Non-exported `function name()` | `gps_sim/config.py:70` |
| f-strings with format specs | String interpolation (`:.6f` = 6 decimals; `!r` = quoted debug string). | `` `${lat.toFixed(6)}` `` / `JSON.stringify(id)` | `gps_sim/export.py:78`, `gps_sim/config.py:103` |
| Relative imports (`from .mod import ...`) | Imports symbols from sibling files in the same package. | `import { load } from "./config"` | `gps_sim/__main__.py:7` |
| `if __name__ == "__main__":` | Guard so CLI code runs only when executed directly, not when imported by tests. | `require.main === module` / `package.json` `bin` | `gps_sim/__main__.py:36` |
| Pytest fixtures & decorators | `@pytest.mark.parametrize`, `tmp_path`, `pytest.raises`, `pytest.approx`. | Data-driven loops, `testInfo.outputPath()`, `toThrow()`, `toBeCloseTo()` | `tests/test_config.py:12`, `tests/test_geo.py:8` |

## File by file

### `gps_sim/__init__.py`
Marks `gps_sim` as a Python package (`gps_sim/__init__.py:1`). Contains no functions or classes.

### `gps_sim/__main__.py`
CLI entry point for `python -m gps_sim`. Parses command-line flags, runs the generation pipeline, and maps errors to exit code `2`.

| Function | What it does | Called by |
|---|---|---|
| `main` (`gps_sim/__main__.py:13`) | Parses `generate` CLI flags, runs `load`, `generate`, optional `apply_faults`, and `write_exports`, and returns `0` or `2` on `ConfigError`/`OSError`. | `__main__` block (`gps_sim/__main__.py:37`), `tests/test_faults.py`, `tests/test_geofence.py`, subprocess tests in `tests/test_cli.py` and `tests/test_geofence.py` |

### `gps_sim/config.py`
Defines `ConfigError` (`gps_sim/config.py:15`) and `TypedDict` schemas (`Vehicle`, `DwellWaypoint`, `Deviation`, `Scenario`, `Fence`, `Config` at `gps_sim/config.py:19-56`, none with custom methods). Loads and validates JSON configs and looks up entries by ID.

| Function | What it does | Called by |
|---|---|---|
| `parse_start_time` (`gps_sim/config.py:59`) | Parses an ISO 8601 string with a required timezone into a UTC `datetime`; raises `ConfigError` on invalid input. | `validate` (`gps_sim/config.py:114`), `_generate_vehicle` (`gps_sim/trace.py:61`) |
| `_finite_number` (`gps_sim/config.py:70`) | Returns `True` only for exact `int` or `float` values that are finite and do not overflow float conversion. | `_validate_coordinates` (`gps_sim/config.py:83,85`), `_validate_positive` (`gps_sim/config.py:90`), `validate` (`gps_sim/config.py:138,151,173`) |
| `_validate_coordinates` (`gps_sim/config.py:79`) | Verifies `[lat, lon]` is a 2-item list with finite `lat` in `[-90, 90]` and `lon` in `[-180, 180]`. | `validate` (`gps_sim/config.py:119,130`) |
| `_validate_positive` (`gps_sim/config.py:89`) | Verifies a value is a finite number strictly greater than `0`. | `validate` (`gps_sim/config.py:122,131`) |
| `_entries` (`gps_sim/config.py:94`) | Verifies a value is a non-empty list of dicts with unique, non-empty string `"id"` fields. | `validate` (`gps_sim/config.py:128,133,141`) |
| `validate` (`gps_sim/config.py:108`) | Validates all sections of a decoded JSON config and returns the original dict unchanged for hashing. | `load` (`gps_sim/config.py:185`), tests (`tests/test_geofence.py`, `tests/test_scenarios.py`, `tests/test_trace.py`) |
| `load` (`gps_sim/config.py:178`) | Reads UTF-8 JSON from disk, converts JSON `ValueError` into `ConfigError`, and calls `validate`. | `main` (`gps_sim/__main__.py:25`), tests (`tests/test_config.py`, `tests/test_faults.py`, `tests/test_geofence.py`, `tests/test_scenarios.py`, `tests/test_trace.py`) |
| `select` (`gps_sim/config.py:191`) | Returns the first `Vehicle` or `Scenario` whose `"id"` matches `entry_id`, or raises `ConfigError`. | `generate` (`gps_sim/trace.py:21,24,29`) |

### `gps_sim/geo.py`
Geographic math helpers using `EARTH_RADIUS_M = 6_371_008.8` (`gps_sim/geo.py:6`).

| Function | What it does | Called by |
|---|---|---|
| `haversine_m` (`gps_sim/geo.py:9`) | Calculates great-circle distance in metres between two `[lat, lon]` pairs, handling matching poles and clamping `h` to `1.0`. | `travel` (`gps_sim/trace.py:86`), `detect_events` (`gps_sim/geofence.py:79`), tests (`tests/test_geo.py`, `tests/test_geofence.py`, `tests/test_trace.py`) |
| `interpolate` (`gps_sim/geo.py:22`) | Linearly interpolates latitude and longitude independently by `fraction` between `a` and `b`. | `travel` (`gps_sim/trace.py:97`), `tests/test_geo.py` |

### `gps_sim/trace.py`
Defines the `Point` `TypedDict` (`gps_sim/trace.py:11`) and generates fixed-interval traces along waypoint routes with dwell, deviation, and multi-vehicle support.

| Function | What it does | Called by |
|---|---|---|
| `generate` (`gps_sim/trace.py:19`) | Selects the scenario and vehicle(s), runs `_generate_vehicle`, and merges multi-vehicle points in `(timestamp, vehicle_id, seq)` order. | `main` (`gps_sim/__main__.py:26`), tests (`tests/test_config.py`, `tests/test_faults.py`, `tests/test_geofence.py`, `tests/test_scenarios.py`, `tests/test_trace.py`) |
| `_shifted_midpoint` (`gps_sim/trace.py:34`) | Computes a midpoint shifted `offset_m` metres along the leg's left normal in a local equirectangular projection. | `_generate_vehicle` (`gps_sim/trace.py:125`) |
| `_generate_vehicle` (`gps_sim/trace.py:54`) | Generates all `Point` records for one vehicle across waypoints, dwells, and optional deviation; wraps `OverflowError` as `ConfigError`. | `generate` (`gps_sim/trace.py:24,26,29`) |
| `append` *(nested in `_generate_vehicle`)* (`gps_sim/trace.py:70`) | Enforces strictly increasing timestamps and appends a `Point` with `seq = len(points)`. | `travel` (`gps_sim/trace.py:98,100`), `dwell_at` (`gps_sim/trace.py:115`), `_generate_vehicle` (`gps_sim/trace.py:120`) |
| `travel` *(nested in `_generate_vehicle`)* (`gps_sim/trace.py:83`) | Emits intermediate points every `interval_s` along a non-zero leg and finishes with an exact arrival point at `b`. | `_generate_vehicle` (`gps_sim/trace.py:126,127,129`) |
| `dwell_at` *(nested in `_generate_vehicle`)* (`gps_sim/trace.py:103`) | Emits stationary samples every `interval_s` at `position` for `duration` seconds and advances `elapsed`. | `_generate_vehicle` (`gps_sim/trace.py:122,130`) |

### `gps_sim/faults.py`
Defines `MODES` (`gps_sim/faults.py:8`) and injects deterministic data defects after trace generation.

| Function | What it does | Called by |
|---|---|---|
| `apply_faults` (`gps_sim/faults.py:11`) | Copies `points` and applies requested fault modes (`duplicate_timestamps`, `out_of_order_timestamps`, `drop_points`) in order; raises `ConfigError` on unknown mode. | `main` (`gps_sim/__main__.py:28`), `tests/test_faults.py` |

### `gps_sim/geofence.py`
Defines the `Event` `TypedDict` subclassing `Point` (`gps_sim/geofence.py:29`), resolves circular geofences, and detects enter, exit, and missed-crossing events.

| Function | What it does | Called by |
|---|---|---|
| `fences_for` (`gps_sim/geofence.py:38`) | Returns explicit `geofences` sorted by ID, or builds one circle per location sorted by name with `geofence_radius_m` (default `100` m). | `write_exports` (`gps_sim/export.py:55`), tests (`tests/test_geofence.py`, `tests/test_scenarios.py`) |
| `_closest_approach` (`gps_sim/geofence.py:49`) | Projects segment `a -> b` around `center` in local equirectangular coordinates and returns the minimum distance in metres. | `detect_events` (`gps_sim/geofence.py:91`) |
| `detect_events` (`gps_sim/geofence.py:68`) | Evaluates every point against every fence per vehicle, emits `enter`/`exit`/`possible_missed_crossing`, marks active enters `open=True`, and sorts events. | `write_exports` (`gps_sim/export.py:56`), tests (`tests/test_geofence.py`, `tests/test_scenarios.py`) |

### `gps_sim/export.py`
Defines `CSV_COLUMNS` (`gps_sim/export.py:15`) and writes byte-stable `.json`, `.events.json`, and `.csv` output files.

| Function | What it does | Called by |
|---|---|---|
| `_timestamp` (`gps_sim/export.py:18`) | Formats a `datetime` as UTC ISO 8601 ending in `Z`, using milliseconds if `microsecond != 0` else whole seconds. | `_point_row` (`gps_sim/export.py:28`) |
| `_point_row` (`gps_sim/export.py:24`) | Converts a `Point` into a serializable dict with formatted `timestamp` and `lat`/`lon` rounded to 6 decimals. | `write_exports` (`gps_sim/export.py:54,56`) |
| `_write_json` (`gps_sim/export.py:34`) | Writes UTF-8 LF-terminated JSON with `sort_keys=True`, `indent=2`, and a trailing newline. | `write_exports` (`gps_sim/export.py:58,65`) |
| `write_exports` (`gps_sim/export.py:40`) | Validates `scenario_id` filename safety and `faults`, computes SHA-256 `config_hash`, detects events, creates `out_dir`, and writes `.json`, `.events.json`, and `.csv`. | `main` (`gps_sim/__main__.py:29`) |

### Supporting project files
- `pyproject.toml:1-14` — Package metadata (`requires-python = ">=3.11"`, zero runtime dependencies) and pytest config (`testpaths = ["tests"]`, `pythonpath = ["."]`, `addopts = "-p no:cacheprovider"`).
- `requirements.txt:1` — Pins the test runner `pytest==9.2.0`.
- `samples/scenarios.json:1-20` — Sample config with 4 locations (`A`–`D`), 2 vehicles (`VAN-1`, `VAN-2`), and 8 scenarios (`normal`, `skipped`, `repeated`, `out-of-order`, `return`, `stationary`, `deviation`, `two-vans`).

## Business rules

- **R1 — Valid JSON object root**: `load` wraps malformed JSON as `ConfigError` (`gps_sim/config.py:183-184`), and `validate` requires a JSON object root (`gps_sim/config.py:110-111`). Proved by `test_cli_bad_or_missing_config` (non-dict root has no dedicated test).
- **R2 — `seed` must be an exact `int` and is traceability-only**: `type(data.get("seed")) is not int` raises `ConfigError` (`gps_sim/config.py:112-113`); `seed` is copied to trace JSON (`gps_sim/export.py:61`) without adding randomness. Export proved by `test_cli_exports_repeatable_bytes` (invalid `seed` has no dedicated test).
- **R3 — `start_time` must be ISO 8601 with a timezone**: `parse_start_time` requires `tzinfo is not None` and converts to UTC (`gps_sim/config.py:59-67`). UTC parsing proved by `test_normal_trace_waypoints_and_time` (invalid `start_time` has no dedicated test).
- **R4 — Coordinates must be finite `[lat, lon]` within bounds**: Every location and explicit geofence center must be a 2-element list with finite `lat` in `[-90, 90]` and `lon` in `[-180, 180]` (`gps_sim/config.py:79-86,119,130`). Proved by `test_load_rejects_invalid_config` and `test_invalid_fence_center_exits_with_code_two`.
- **R5 — Geofence radii must be positive finite numbers (booleans rejected)**: Shared `geofence_radius_m` and explicit `radius_m` use `_validate_positive` (`gps_sim/config.py:70-76,89-91,122,131`). Proved by `test_invalid_radius`.
- **R6 — Explicit `geofences` validation and override**: `geofences` must be a list; if non-empty, each entry needs a unique non-empty string `id`, valid `center`, and positive `radius_m`; an empty list disables all fences (`gps_sim/config.py:123-131`, `gps_sim/geofence.py:40-41`). Proved by `test_invalid_radius`, `test_invalid_fence_center_exits_with_code_two`, and `test_sparse_trace_exports_only_a_possible_crossing` (empty `[]` and duplicate fence IDs have no dedicated test).
- **R7 — Vehicles and scenarios must be non-empty lists with unique non-empty string IDs**: `_entries` enforces non-empty list, string `id`, non-empty `id`, and uniqueness (`gps_sim/config.py:94-105,133,141`). Valid path exercised across tests; invalid empty/duplicate IDs have no dedicated test.
- **R8 — Vehicle `speed_kmh` and `interval_s` must be positive finite numbers**: Checked in `validate` (`gps_sim/config.py:135-139`). Proved by `test_load_rejects_invalid_config`.
- **R9 — Scenario waypoints require at least 2 known locations and non-negative finite `dwell_s`**: Checked in `validate` (`gps_sim/config.py:143-154`). Proved by `test_load_rejects_invalid_config` and `test_invalid_scenario_options`.
- **R10 — Optional scenario `vehicles` must be a non-empty list of unique, defined vehicle IDs**: Checked in `validate` (`gps_sim/config.py:155-165`). Proved by `test_invalid_scenario_options`.
- **R11 — Optional scenario `deviation` needs valid zero-based integer `leg` and finite `offset_m`**: `0 <= leg < len(waypoints) - 1` with `type(leg) is int` and finite `offset_m` (`gps_sim/config.py:166-174`). Proved by `test_invalid_scenario_options`.
- **R12 — Unknown scenario or vehicle IDs raise `ConfigError`**: `select` raises `ConfigError` when no entry matches (`gps_sim/config.py:191-195`). Proved by `test_generate_rejects_unknown_ids`.
- **R13 — Distance uses haversine (`6_371_008.8` m Earth radius); mid-leg positions use linear lat/lon interpolation**: `gps_sim/geo.py:6,9-28`. Proved by `test_haversine_small_step` and `test_interpolate`.
- **R14 — Vehicle selection precedence**: Explicit `vehicle_id` (`--vehicle`) overrides scenario config; if omitted and scenario has no `"vehicles"`, `config["vehicles"][0]` runs; otherwise all vehicles in `scenario["vehicles"]` run (`gps_sim/trace.py:23-31`). Proved by `test_explicit_vehicle_selection`, `test_cli_vehicle_selects_one_van`, `test_normal_trace_waypoints_and_time`, and `test_two_vans_have_independent_traces_and_events`.
- **R15 — Fixed-interval sampling with exact waypoint arrival**: Speed is `speed_kmh / 3.6` m/s (`gps_sim/trace.py:62`); intermediate points are spaced by `interval_s`, and every non-zero leg ends on the waypoint at its true arrival timestamp (`gps_sim/trace.py:86-101`). Proved by `test_normal_trace_waypoints_and_time` and `test_normal_legacy_trace`.
- **R16 — Zero-length legs add no point**: If `haversine_m(a, b) == 0`, `travel` returns early (`gps_sim/trace.py:86-88`). Proved by `test_zero_length_leg_adds_no_point`.
- **R17 — Dwell emits stationary samples every `interval_s` and shifts later arrivals**: `dwell_at` emits points up to `duration` (allowing 1 ULP via `nextafter(duration, inf)`) and advances `elapsed` by `duration` (`gps_sim/trace.py:103-117`). Proved by `test_stationary_samples_and_fence`.
- **R18 — Deviation detours via a left-normal shifted midpoint**: When `leg == deviation["leg"]`, `_shifted_midpoint` offsets the leg midpoint left by `offset_m` and splits the leg into two segments (`gps_sim/trace.py:34-51,124-127`). Zero-length/polar legs or out-of-range coordinates raise `ConfigError` (`gps_sim/trace.py:43-44,49-50`). Detour geometry proved by `test_deviation_midpoint_and_fence` (error branches have no dedicated test).
- **R19 — Numeric guards and strictly increasing timestamps**: Zero `step_distance`, non-increasing timestamps at microsecond precision, and `timedelta` `OverflowError` all raise `ConfigError` (`gps_sim/trace.py:65-66,71-72,109,131-132`). Strict increase proved by `test_normal_legacy_trace` and `test_two_vans_have_independent_traces_and_events` (overflow/underflow error branches have no dedicated test).
- **R20 — Multi-vehicle sorting and per-vehicle sequence numbers**: Each vehicle has its own `0..N-1` `seq` (`gps_sim/trace.py:75`), and combined output is sorted by `(timestamp, vehicle_id, seq)` (`gps_sim/trace.py:27-31`). Proved by `test_two_vans_have_independent_traces_and_events`.
- **R21 — Deterministic fault rules applied in order without mutating input**: `apply_faults` (`gps_sim/faults.py:11-27`) copies the list and applies:
  - `duplicate_timestamps`: indices `9, 19, 29, ...` copy timestamp from `index - 1`.
  - `out_of_order_timestamps`: swaps timestamps of pairs `(9, 10), (29, 30), ...`; leaves an unpaired last point untouched.
  - `drop_points`: deletes every 5th point (`del result[4::5]`).
  - Unknown mode raises `ConfigError`.
  Proved by `test_fault_changes_only_expected_points`, `test_out_of_order_leaves_unpaired_point_untouched`, and `test_cli_fault_flags_are_repeatable_and_byte_stable`.
- **R22 — Default circular geofence radius is `100` m**: When `geofences` is absent, one fence is created per location using `geofence_radius_m` or `100` m (`gps_sim/geofence.py:42-46`). Proved by `test_sample_events`.
- **R23 — Inclusive geofence boundary (`<=`) and 1-decimal distance**: Inside check is `distance <= fence["radius_m"]` (`gps_sim/geofence.py:80`); `distance_m` is rounded with `round(..., 1)` (`gps_sim/geofence.py:82,89,95`). Proved by `test_boundary_initial_inside_and_exit`.
- **R24 — State-transition geofence events, `initial_inside`, and `open`**: First sample inside emits `enter` with `reason="initial_inside"` (`gps_sim/geofence.py:81-84`); later events emit only on inside/outside transitions per `(vehicle_id, fence_id)` (`gps_sim/geofence.py:78-89`); active enters at trace end get `open=True` with no invented exit (`gps_sim/geofence.py:99-100`). Proved by `test_sample_events`, `test_boundary_initial_inside_and_exit`, `test_state_is_independent_for_interleaved_vehicles`, `test_stationary_samples_and_fence`, and `test_two_vans_have_independent_traces_and_events`.
- **R25 — Missed crossing detection between consecutive outside points**: If both `prior` and `point` are outside a fence but `_closest_approach(prior, point, center) <= radius_m`, emit `possible_missed_crossing` carrying the second point's fields, `previous_seq=prior["seq"]`, and rounded closest distance (`gps_sim/geofence.py:90-96`). Proved by `test_sparse_trace_exports_only_a_possible_crossing`.
- **R26 — Deterministic event ordering**: `detect_events` sorts events by `(timestamp, seq, fence_id, type)` (`gps_sim/geofence.py:101`). Proved by `test_sample_events` and `test_events_file_is_byte_identical_on_two_cli_runs`.
- **R27 — Filename safety, fault suffixes, and conditional `faults` metadata**: `scenario_id` cannot contain `/`, `\`, `:`, or `\0` (`gps_sim/export.py:45-46`); fault modes must be in `MODES` (`gps_sim/export.py:47-49`); output basename is `scenario_id` plus `.<mode>` suffixes, and `"faults"` is written to JSON only when faults are used (`gps_sim/export.py:50-51,58-71`). Proved by `test_cli_fault_flags_are_repeatable_and_byte_stable` (illegal characters in `scenario_id` have no dedicated test).
- **R28 — Byte-identical output formatting and `config_hash`**: JSON uses `sort_keys=True`, `indent=2`, trailing `\n`, and LF newlines (`gps_sim/export.py:34-37`); CSV uses LF newlines and 6-decimal lat/lon (`gps_sim/export.py:72-79`); timestamps are UTC `Z` with seconds or milliseconds (`gps_sim/export.py:18-21`); `config_hash` is SHA-256 of compact sorted JSON (`gps_sim/export.py:52-53`). Proved by `test_cli_exports_repeatable_bytes` and `test_events_file_is_byte_identical_on_two_cli_runs`.
- **R29 — CLI exit code `2` and no output directory on error**: `main` catches `(ConfigError, OSError)`, writes `gps_sim: <error>` to `stderr`, and returns `2` before `out_dir.mkdir(...)` runs (`gps_sim/__main__.py:24-33`, `gps_sim/export.py:57`). Proved by `test_cli_bad_or_missing_config` and `test_invalid_fence_center_exits_with_code_two`.

## Tests

### `tests/test_cli.py`
- `test_cli_exports_repeatable_bytes` (`tests/test_cli.py:22`) -> Two CLI runs on `normal` produce byte-identical LF-only JSON and CSV files matching `config_hash`, `seed`, 82 points, timestamps, and CSV values.
- `test_cli_bad_or_missing_config` (`tests/test_cli.py:57`) -> Broken JSON or a missing config file makes the CLI exit with code `2`, print the filename to `stderr`, and not create `--out`.

### `tests/test_config.py`
- `test_load_rejects_invalid_config` (`tests/test_config.py:27`) -> `load` raises `ConfigError` for non-positive `speed_kmh` or `interval_s`, out-of-range `lat` or `lon`, unknown waypoints, and fewer than 2 waypoints.
- `test_generate_rejects_unknown_ids` (`tests/test_config.py:45`) -> `generate` raises `ConfigError` for an unknown scenario ID or an unknown vehicle ID.

### `tests/test_faults.py`
- `test_fault_changes_only_expected_points` (`tests/test_faults.py:21`) -> Each fault mode (`duplicate_timestamps`, `out_of_order_timestamps`, `drop_points`) changes only the exact expected points and leaves the input list unmutated.
- `test_out_of_order_leaves_unpaired_point_untouched` (`tests/test_faults.py:35`) -> On a 10-point trace where index 9 has no index 10 partner, `out_of_order_timestamps` leaves all points unchanged.
- `test_cli_fault_flags_are_repeatable_and_byte_stable` (`tests/test_faults.py:40`) -> Multiple `--fault` flags apply in flag order, write byte-stable suffixed files with `"faults"` metadata, and leave normal files untouched.
- `test_cli_vehicle_selects_one_van` (`tests/test_faults.py:66`) -> `--vehicle VAN-2` on `two-vans` exports only `VAN-2` points.

### `tests/test_geo.py`
- `test_haversine_small_step` (`tests/test_geo.py:7`) -> `haversine_m` returns `1111.95` m (within `0.05` m) for a `0.01`-degree step north or east from `(0, 0)`.
- `test_interpolate` (`tests/test_geo.py:11`) -> `interpolate((0, 2), (4, 6), 0.25)` returns `(1, 3)`.

### `tests/test_geofence.py`
- `test_sample_events` (`tests/test_geofence.py:33`) -> Sample scenarios (`normal`, `skipped`, `repeated`, `out-of-order`, `return`) emit the exact expected `(type, fence_id, seq)` list, with `initial_inside` only on the first event and `open=True` only on the last.
- `test_boundary_initial_inside_and_exit` (`tests/test_geofence.py:41`) -> A point at distance equal to `radius_m` starts inside (`initial_inside`), and leaving emits `exit` and clears `open`.
- `test_sparse_trace_exports_only_a_possible_crossing` (`tests/test_geofence.py:56`) -> A sparse trace jumping across a midway fence exports only one `possible_missed_crossing` event with `previous_seq=0` and `distance_m=0.0`.
- `test_state_is_independent_for_interleaved_vehicles` (`tests/test_geofence.py:72`) -> Interleaved `VAN-1` and `VAN-2` points keep separate active fence state so `VAN-1` exiting leaves `VAN-2` open.
- `test_invalid_radius` (`tests/test_geofence.py:84`) -> `validate` rejects `0`, `-1`, `inf`, and `True` for both `geofence_radius_m` and explicit `geofences[].radius_m`.
- `test_invalid_fence_center_exits_with_code_two` (`tests/test_geofence.py:95`) -> Out-of-range explicit fence center raises `ConfigError` in `load`, exits with code `2` in `main`, and does not create `--out`.
- `test_events_file_is_byte_identical_on_two_cli_runs` (`tests/test_geofence.py:107`) -> Two CLI runs produce byte-identical LF-only `normal.events.json` matching `normal.json`'s `config_hash` and point fields.

### `tests/test_scenarios.py`
- `test_stationary_samples_and_fence` (`tests/test_scenarios.py:18`) -> `stationary` emits 6 dwell samples at `B` (7 points total at `B`), delays arrival at `C` by 30 s, and emits only one `enter` and one `exit` for `B`.
- `test_deviation_midpoint_and_fence` (`tests/test_scenarios.py:36`) -> `deviation` starts at `A`, ends at `B`, peaks at ~300 m left offset without negative offset, and ends with an open `enter` at `B`.
- `test_two_vans_have_independent_traces_and_events` (`tests/test_scenarios.py:59`) -> `two-vans` merges both vans in `(timestamp, vehicle_id, seq)` order, matches single-van runs per vehicle, has `VAN-2` arrive earlier than `VAN-1`, and detects enters for both vans at `A`, `B`, and `C`.
- `test_normal_legacy_trace` (`tests/test_scenarios.py:82`) -> `normal` emits 82 strictly increasing points from `2026-01-01T00:00:00Z` `(0, 0)` to `2026-01-01T00:06:40.302287Z` `(0.01, 0.02)`.
- `test_invalid_scenario_options` (`tests/test_scenarios.py:104`) -> `validate` rejects negative `dwell_s`, unknown dwell waypoint, empty/duplicate/unknown scenario `vehicles`, out-of-range `deviation.leg`, and infinite `deviation.offset_m`.

### `tests/test_trace.py`
- `test_normal_trace_waypoints_and_time` (`tests/test_trace.py:16`) -> `normal` hits `A -> B -> C -> D` in order with contiguous `seq`, 5 s / ~41.67 m mid-leg steps, and exact `< 5` s waypoint arrivals matching `distance / speed`.
- `test_zero_length_leg_adds_no_point` (`tests/test_trace.py:41`) -> Waypoints `["A", "A", "B"]` match `["A", "B"]` exactly.
- `test_explicit_vehicle_selection` (`tests/test_trace.py:51`) -> Passing `"VAN-2"` (60 km/h) returns only `VAN-2` points and fewer points than the 30 km/h default.

## Run and debug

All commands below assume Windows PowerShell inside the repo root (`D:\github-portfolio\gps-trace-simulator`) with Python 3.11 or newer.

### 1. Create the virtual environment and install pytest
```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```
Using `.venv\Scripts\python` works without needing script activation policies.

### 2. Run all tests
```powershell
.venv\Scripts\python -m pytest -q --basetemp .pytest-tmp
```
`--basetemp .pytest-tmp` avoids Windows permission locks on the shared system temp folder (`README.md:32`). `pyproject.toml:11-14` already sets `pythonpath = ["."]` and disables `.pytest_cache`.

### 3. Run one test (`-k`)
`-k` matches test function names by substring (similar to Playwright's `-g`):
```powershell
.venv\Scripts\python -m pytest -k test_sparse_trace --basetemp .pytest-tmp
```

### 4. Stop at first failure (`-x`)
```powershell
.venv\Scripts\python -m pytest -x --basetemp .pytest-tmp
```

### 5. Pause and inspect with `breakpoint()`
Python's `breakpoint()` is the equivalent of JavaScript's `debugger;` statement. Put `breakpoint()` on any line (for example inside `detect_events` at `gps_sim/geofence.py:80`) and run pytest with `-s` so pytest does not capture keyboard input:
```powershell
.venv\Scripts\python -m pytest -s -k test_boundary_initial_inside_and_exit --basetemp .pytest-tmp
```
Useful `pdb` commands at the `(Pdb)` prompt:
- `n` — step over (next line)
- `s` — step into a function call
- `p distance` — print the value of `distance`
- `l` — list source lines around the current line
- `c` — continue running
- `q` — quit the debugger

Remove `breakpoint()` when you finish debugging.

### 6. Reading a Python traceback
Python tracebacks print **oldest call at the top and the failing line at the bottom** — the reverse of TypeScript/Node.js stack traces. Read them bottom-up:
1. Start at the very last line for the error type and message (for example `gps_sim.config.ConfigError: Unknown scenario 'missing'`).
2. Look one block above it for the exact `File "...", line N, in <function>` that raised the error.
3. Walk upward to see which caller passed the bad data.
4. If you see `The above exception was the direct cause of the following exception:`, that came from `raise ConfigError(...) from error` (as in `gps_sim/config.py:184` and `gps_sim/trace.py:132`). Read both blocks to see the low-level cause and the domain error.

### 7. Run the CLI on a sample
```powershell
.venv\Scripts\python -m gps_sim generate samples/scenarios.json --scenario normal --out out/
```
Try optional flags to inspect other modes:
```powershell
.venv\Scripts\python -m gps_sim generate samples/scenarios.json --scenario two-vans --vehicle VAN-2 --fault drop_points --out out/
```

## Change a small feature (exercise)

**Goal**: Add a fourth deterministic fault mode called `freeze_position` that simulates a stuck GPS fix by making every 10th point (0-based indices `9, 19, 29, ...`) copy `lat` and `lon` from the previous point while keeping its own `timestamp` and `seq`.

Follow these TDD steps (do not skip step 1):

1. **Write the failing test first** in `tests/test_faults.py`:
   - Add a new test function (or extend `test_fault_changes_only_expected_points` at `tests/test_faults.py:21`) that calls `apply_faults(normal, ["freeze_position"])`.
   - Assert that indices `9, 19, 29, ...` keep their original `timestamp` and `seq`, have `lat`/`lon` equal to `original[i - 1]`, and that all other points and the original list remain unchanged.
   - Add a CLI check (similar to `test_cli_fault_flags_are_repeatable_and_byte_stable` at `tests/test_faults.py:40`) verifying `--fault freeze_position` exits with `0` and writes `normal.freeze_position.json`, `.csv`, and `.events.json`.
2. **Run the test and confirm it fails** with `.venv\Scripts\python -m pytest -k freeze_position --basetemp .pytest-tmp`. It should fail with `ConfigError: Unknown fault mode 'freeze_position'`.
3. **Register the mode** in `gps_sim/faults.py`:
   - Add `"freeze_position"` to the `MODES` tuple (`gps_sim/faults.py:8`).
   - Because `gps_sim/__main__.py:9,20` (`choices=MODES`) and `gps_sim/export.py:11,48` (`if mode not in MODES:`) both import `MODES`, the CLI flag validation and export validation automatically accept the new mode with zero edits to those two files.
4. **Implement the transform** in `apply_faults` (`gps_sim/faults.py:14-26`):
   - Add an `elif mode == "freeze_position":` branch that loops over `range(9, len(result), 10)` and replaces each point with a new dict copying `lat` and `lon` from `result[index - 1]` (using dict unpacking `{**result[index], ...}` so the input dicts are never mutated).
5. **Re-run all tests** with `.venv\Scripts\python -m pytest -q --basetemp .pytest-tmp` and confirm all tests pass.
6. **Update documentation** in `README.md` (`README.md:80`) to list `freeze_position` alongside the existing fault modes.

## Interview questions

1. **Why do repeated runs always produce byte-identical files, and what does `seed` do?**
   There is no random number generator anywhere in the code. `_write_json` sorts keys and enforces LF newlines (`gps_sim/export.py:34-37`), CSV enforces LF newlines and 6-decimal formatting (`gps_sim/export.py:72-79`), and both points and events are explicitly sorted (`gps_sim/trace.py:27-31`, `gps_sim/geofence.py:101`). `seed` is validated as an integer (`gps_sim/config.py:112-113`) and written into trace JSON for traceability only (`gps_sim/export.py:61`).

2. **Why are some point timestamps not exact multiples of `interval_s`?**
   In `travel` (`gps_sim/trace.py:89-101`), intermediate samples are placed every `interval_s`, but each non-zero leg finishes on the exact waypoint coordinates at the true arrival time `elapsed + distance / speed`. Later legs continue from that exact `arrival_elapsed`, so fractional seconds carry forward.

3. **How does the tool handle a vehicle that crosses a geofence between two sparse GPS samples?**
   When two consecutive points for the same vehicle are both outside a fence, `detect_events` calls `_closest_approach` (`gps_sim/geofence.py:49-65,90-96`), which projects the straight segment around the fence center and measures minimum distance. If that distance is `<= radius_m`, it emits `possible_missed_crossing` with `previous_seq` instead of faking `enter` and `exit`.

4. **What happens if a vehicle starts inside a fence or finishes the route inside one?**
   If the vehicle's first sample (`prior is None`) is within `radius_m`, `detect_events` emits an `enter` with `reason="initial_inside"` (`gps_sim/geofence.py:81-86`). If an `enter` is still in the `active` dict after all points are processed, it marks `event["open"] = True` and never invents an `exit` (`gps_sim/geofence.py:99-100`).

5. **Why does `config.py` check `type(value) not in (int, float)` instead of `isinstance(value, (int, float))`?**
   In Python, `bool` is a subclass of `int`, so `isinstance(True, int)` is `True`. Using exact `type(...)` checks in `_finite_number` (`gps_sim/config.py:71`), `seed` (`gps_sim/config.py:112`), and `deviation.leg` (`gps_sim/config.py:171`) rejects JSON booleans like `true`, which `test_invalid_radius` explicitly verifies (`tests/test_geofence.py:83`).

6. **How do multi-vehicle scenarios keep each vehicle's state and sequence numbers separate?**
   `generate` calls `_generate_vehicle` once per vehicle (`gps_sim/trace.py:27-31`), so each vehicle builds its own `seq` from `0` (`gps_sim/trace.py:75`), then merges and sorts all points by `(timestamp, vehicle_id, seq)`. During geofence evaluation, `detect_events` keys active fences by `(vehicle, fence_id)` and prior points by `vehicle` (`gps_sim/geofence.py:71-78`).

7. **Why are faults applied after trace generation, and how do you avoid mutating original data?**
   Keeping faults in a separate post-processing step (`gps_sim/__main__.py:26-29`) keeps normal trace generation clean and guarantees faults never leak into normal runs. `apply_faults` copies the list (`points.copy()`, `gps_sim/faults.py:13`) and builds new dicts with `{**point, ...}` (`gps_sim/faults.py:17,21-22`) instead of editing point dicts in place.

8. **How does the `deviation` feature build a detour?**
   When the current leg index matches `deviation["leg"]` (`gps_sim/trace.py:124-127`), `_shifted_midpoint` (`gps_sim/trace.py:34-51`) projects the leg into local east/north metres, offsets the midpoint along the left normal by `offset_m`, and wraps longitude. `_generate_vehicle` then calls `travel(a, midpoint)` and `travel(midpoint, b)`.

9. **How does the CLI prevent half-written output when a config is invalid?**
   `main` runs `load`, `generate`, and `apply_faults` before calling `write_exports` (`gps_sim/__main__.py:24-29`), and `write_exports` validates `scenario_id` and `faults` before calling `out_dir.mkdir(...)` (`gps_sim/export.py:45-57`). Any `ConfigError` or `OSError` prints to `stderr` and returns `2` with no output folder created (`gps_sim/__main__.py:30-32`, `tests/test_cli.py:63-65`).

10. **Why does `validate()` return the original `data` dict instead of a cleaned copy?**
    `validate` (`gps_sim/config.py:108-109,175`) preserves the exact decoded JSON structure so `write_exports` can compute a stable SHA-256 `config_hash` over the canonical sorted JSON (`gps_sim/export.py:52-53`). That hash is stored in both `.json` and `.events.json` (`gps_sim/export.py:60,67`) so trace and event files can be tied back to the exact config.

## Self-check

Try answering these five questions from memory without looking at the code:

1. Walk through the exact order of function calls from `python -m gps_sim generate ...` to the three files on disk.
2. Why does `out_of_order_timestamps` leave a 10-point trace completely unchanged, while `duplicate_timestamps` modifies index `9`?
3. If `samples/scenarios.json` defines `geofences: []` alongside `geofence_radius_m: 100`, how many fences are evaluated and why?
4. In `detect_events`, what are the exact conditions required to emit `enter` (with vs. without `initial_inside`), `exit`, `possible_missed_crossing`, and `open: true`?
5. Why would replacing `type(value) not in (int, float)` with `isinstance(value, (int, float))` in `gps_sim/config.py` break an existing test, and which test would fail?
