# Interview guide

## 1. What problem does the project solve?

GPS-consuming systems need test data with known positions, timestamps and geofence events. The CLI turns waypoint
scenarios into repeatable traces and expected events, while Fleet Simulator plays device traces on a map and can
send the points to a local receiver or a configured endpoint.

[Sample scenarios](samples/scenarios.json) &middot; [CLI entry point](src/cli.ts#L127) &middot;
[Web toolkit and receiver walkthrough](web/README.md)

## 2. Why is the CLI deterministic, and how does it sample a route?

Byte-identical output makes regressions visible in a file diff. The CLI uses haversine distances and linear
interpolation in latitude and longitude. Each leg ends with a sample at the destination's computed arrival time,
even when that time falls between regular sampling intervals.

[Trace generation](src/trace.ts#L53) &middot; [Geometry](src/geo.ts) &middot;
[CI repeatability check](.github/workflows/tests.yml#L31)

## 3. What is the hardest geofence edge case?

Two successive samples can both be outside a fence even when the segment between them crosses it. The CLI checks
the segment's closest approach and emits `possible_missed_crossing` with that distance and the earlier sequence
number. A sparse-trace test checks that the export contains just that warning for the crossing.

[Geofence detection](src/geofence.ts#L26) &middot; [Sparse-trace test](test/geofence.test.ts#L46)

## 4. How can you exercise a backend's failure handling?

The CLI can duplicate timestamps, put them out of order, or drop points, applying multiple faults in flag order.
The mock receiver can inject HTTP failures and latency. The Fleet Simulator send queue caps in-flight requests
and retries HTTP 429 and server errors with exponential backoff.

[CLI fault modes](src/faults.ts) &middot; [Mock receiver](mock-receiver/server.mjs#L37) &middot;
[Send queue](web/src/features/fleet/modules/api/sendQueue.ts)

## 5. How did you verify the TypeScript port against Python v1?

The Python CLI recorded exit codes, stderr and output files for 20 scenarios and error cases before the port.
The parity tests run the TypeScript CLI against those fixtures and compare exit codes, stderr, file names and
file contents byte for byte where applicable. The invalid-JSON case checks a stderr prefix because parser wording
differs between languages.

[Golden file generator](parity/generate_golden.py) &middot; [Case list](parity/cases.json) &middot;
[Parity assertions](test/parity.test.ts#L28) &middot;
[Example golden events](parity/golden/normal/out/normal.events.json)

## 6. What do the checks cover today?

The verified suite has 78 Vitest tests, including 20 parity cases, and 5 separate mock receiver tests. CI also runs
the root type check, builds the web app and diffs the outputs of two identical CLI runs.

[Test scripts](package.json#L7) &middot; [Geofence tests](test/geofence.test.ts) &middot;
[Receiver tests](mock-receiver/server.test.mjs) &middot; [CI workflow](.github/workflows/tests.yml)

## 7. What are the current limitations?

Linear interpolation approximates the route between waypoints, and sparse sampling can miss short geofence
crossings. Online tiles, road routing and place search require internet access. The web UI has manual browser
coverage so far, and the fleet map can jump zoom level after a run (seen twice, under investigation).

[Trace generation](src/trace.ts#L53) &middot; [Sparse-trace test](test/geofence.test.ts#L46) &middot;
[Offline and online map behavior](web/README.md#pages) &middot; [Documented limitations](README.md#limitations)

## 8. How do you run the CLI and demo the fleet locally?

With Node.js 24 or later, run `npm ci` from the root, then generate the normal sample with
`npm run sim -- generate samples/scenarios.json --scenario normal --out out/`. Run `npm run web:install` and
`npm run web:dev` to start the web app and mock receiver. In Fleet Simulator, clear **Local mode only**, load the
sample and start playback, then check the counts at `http://localhost:8787/api/gps/received`.

[Quick start](README.md#quick-start) &middot; [Root scripts](package.json#L7) &middot;
[Sample playback steps](web/README.md#send-a-sample-to-the-receiver)

## 9. What would you do next?

I would automate the sample fleet run in a browser and assert that the receiver records five points per van. I would
also reproduce the post-run zoom jump with a repeatable sequence and use that sequence for a browser regression test.

[Recorded sample run](README.md#screenshots) &middot;
[Built-in sample](web/src/features/fleet/modules/import-export/sample.ts) &middot;
[Fleet map code](web/src/features/fleet/components/MapCanvas.tsx) &middot; [CI workflow](.github/workflows/tests.yml)
