import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { main } from "../src/cli.ts";
import { ConfigError, load, validate } from "../src/config.ts";
import { haversineM } from "../src/geo.ts";
import { detectEvents, fencesFor } from "../src/geofence.ts";
import { dumpPythonJson } from "../src/python-json.ts";
import { generate } from "../src/trace.ts";
import { runCli, SAMPLE, tempDir } from "./helpers.ts";

test.each([
  { scenario: "normal", expected: [["enter", "A", 0], ["exit", "A", 3], ["enter", "B", 25],
    ["exit", "B", 30], ["enter", "C", 52], ["exit", "C", 57], ["enter", "D", 79]] },
  { scenario: "skipped", expected: [["enter", "A", 0], ["exit", "A", 3], ["enter", "C", 36],
    ["exit", "C", 41], ["enter", "D", 63]] },
  { scenario: "repeated", expected: [["enter", "A", 0], ["exit", "A", 3], ["enter", "B", 25],
    ["exit", "B", 30], ["enter", "C", 52], ["exit", "C", 57],
    ["enter", "B", 79], ["exit", "B", 84], ["enter", "D", 117]] },
  { scenario: "out-of-order", expected: [["enter", "A", 0], ["exit", "A", 3], ["enter", "C", 36],
    ["exit", "C", 41], ["enter", "B", 63], ["exit", "B", 68], ["enter", "D", 101]] },
  { scenario: "return", expected: [["enter", "A", 0], ["exit", "A", 3], ["enter", "B", 25],
    ["exit", "B", 30], ["enter", "C", 52], ["exit", "C", 57], ["enter", "A", 90]] },
])("test_sample_events", ({ scenario, expected }) => {
  const config = load(SAMPLE);
  const events = detectEvents(generate(config, scenario), fencesFor(config));
  expect(events.map(event => [event.type, event.fence_id, event.seq])).toEqual(expected);
  expect(events.filter(event => event.reason === "initial_inside")).toEqual(events.slice(0, 1));
  expect(events.filter(event => event.open === true)).toEqual(events.slice(-1));
});

test("test_boundary_initial_inside_and_exit", () => {
  const config = validate({
    seed: 1, start_time: "2026-01-01T00:00:00Z",
    locations: { edge: [0, 0.001], outside: [0, 0.002] },
    vehicles: [{ id: "van", speed_kmh: 30, interval_s: 60 }],
    scenarios: [{ id: "edge", waypoints: ["edge", "outside"] }],
    geofences: [{ id: "circle", center: [0, 0], radius_m: haversineM([0, 0], [0, 0.001]) }],
  });
  const [enter, exit] = detectEvents(generate(config, "edge"), fencesFor(config));
  expect([enter.type, enter.seq, enter.reason, enter.distance_m]).toEqual(["enter", 0, "initial_inside", 111.2]);
  expect([exit.type, exit.seq, exit.distance_m]).toEqual(["exit", 1, 222.4]);
  expect(enter.open).toBeFalsy();
});

test("test_sparse_trace_exports_only_a_possible_crossing", () => {
  const config = load(SAMPLE);
  config.vehicles[0].interval_s = 300;
  config.geofences = [{ id: "midway", center: [0, 0.005], radius_m: 100 }];
  const tmp = tempDir();
  const source = join(tmp, "sparse.json");
  writeFileSync(source, dumpPythonJson(config));
  expect(main(["generate", source, "--scenario", "normal", "--out", tmp])).toBe(0);
  const payload = JSON.parse(readFileSync(join(tmp, "normal.events.json"), "utf8"));
  const trace = JSON.parse(readFileSync(join(tmp, "normal.json"), "utf8"));
  expect(payload.fences).toEqual(config.geofences);
  expect(payload.events).toEqual([{
    ...trace.points[1], fence_id: "midway", type: "possible_missed_crossing", previous_seq: 0, distance_m: 0,
  }]);
});

test("test_state_is_independent_for_interleaved_vehicles", () => {
  const config = load(SAMPLE);
  const points = generate(config, "normal");
  const secondStart = { ...points[0], vehicle_id: "VAN-2" };
  const events = detectEvents([points[0], secondStart, ...points.slice(1, 4)], fencesFor(config));
  expect(events.map(event => [event.vehicle_id, event.type, event.open])).toEqual([
    ["VAN-1", "enter", undefined], ["VAN-2", "enter", true], ["VAN-1", "exit", undefined],
  ]);
});

const badRadii = [0, -1, Infinity, true].flatMap(radius => [false, true].map(explicit => ({ radius, explicit })));

test.each(badRadii)("test_invalid_radius", ({ radius, explicit }) => {
  const data: Record<string, unknown> = { ...load(SAMPLE) };
  if (explicit) data.geofences = [{ id: "bad", center: [0, 0], radius_m: radius }];
  else data.geofence_radius_m = radius;
  expect(() => validate(data)).toThrow(ConfigError);
  expect(() => validate(data)).toThrow(/radius_m/);
});

test.each([{ center: [91, 0] }, { center: [0, -181] }])("test_invalid_fence_center_exits_with_code_two", ({ center }) => {
  const config = { ...load(SAMPLE), geofences: [{ id: "bad", center, radius_m: 100 }] };
  const tmp = tempDir();
  const source = join(tmp, "invalid.json");
  writeFileSync(source, dumpPythonJson(config));
  expect(() => load(source)).toThrow(ConfigError);
  expect(() => load(source)).toThrow(/center/);
  const out = join(tmp, "out");
  const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  try {
    expect(main(["generate", source, "--scenario", "normal", "--out", out])).toBe(2);
  } finally {
    stderr.mockRestore();
  }
  expect(existsSync(out)).toBe(false);
});

test("test_events_file_is_byte_identical_on_two_cli_runs", () => {
  const tmp = tempDir();
  const command = ["generate", SAMPLE, "--scenario", "normal", "--out", tmp];
  const path = join(tmp, "normal.events.json");
  const first = runCli(command);
  expect(first.status, first.stderr).toBe(0);
  const original = readFileSync(path);
  const second = runCli(command);
  expect(second.status, second.stderr).toBe(0);
  expect(readFileSync(path)).toEqual(original);
  expect(original.includes("\r")).toBe(false);
  expect(original.at(-1)).toBe(10);

  const payload = JSON.parse(original.toString("utf8"));
  const trace = JSON.parse(readFileSync(join(tmp, "normal.json"), "utf8"));
  expect(payload.scenario).toBe("normal");
  expect(payload.config_hash).toBe(trace.config_hash);
  for (const event of payload.events) {
    const point = trace.points[event.seq];
    expect(Object.fromEntries(Object.keys(point).map(key => [key, event[key]]))).toEqual(point);
  }
});
