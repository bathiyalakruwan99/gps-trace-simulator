import { expect, test } from "vitest";
import { ConfigError, load, validate } from "../src/config.ts";
import { EARTH_RADIUS_M, radians } from "../src/geo.ts";
import { detectEvents, fencesFor } from "../src/geofence.ts";
import { generate, type Point } from "../src/trace.ts";
import { approx, range, SAMPLE } from "./helpers.ts";

const coordinates = (point: Point) => [point.lat, point.lon];
const samePosition = (point: Point, [lat, lon]: number[]) => point.lat === lat && point.lon === lon;

test("test_stationary_samples_and_fence", () => {
  const config = load(SAMPLE);
  const points = generate(config, "stationary");
  const arrivalAtC = generate(config, "normal").find(point => samePosition(point, config.locations.C))!;
  expect(points).toHaveLength(arrivalAtC.seq + 1 + 6);
  const atB = points.filter(point => samePosition(point, config.locations.B));
  expect(atB).toHaveLength(7);
  expect(atB.map(point => point.timestamp - atB[0].timestamp)).toEqual(range(7).map(step => 5_000_000n * BigInt(step)));
  expect(points.at(-1)!.timestamp).toBe(arrivalAtC.timestamp + 30_000_000n);
  const events = detectEvents(points, fencesFor(config));
  expect(events.filter(event => event.fence_id === "B").map(event => event.type)).toEqual(["enter", "exit"]);
});

test("test_deviation_midpoint_and_fence", () => {
  const config = load(SAMPLE);
  const points = generate(config, "deviation");
  const { A: a, B: b } = config.locations;
  expect(coordinates(points[0])).toEqual(a);
  expect(coordinates(points.at(-1)!)).toEqual(b);

  const lonScale = EARTH_RADIUS_M * Math.cos(radians((a[0] + b[0]) / 2));
  const dx = radians(b[1] - a[1]) * lonScale;
  const dy = radians(b[0] - a[0]) * EARTH_RADIUS_M;
  const signedOffsets = points.map(point => {
    const x = radians(point.lon - a[1]) * lonScale;
    const y = radians(point.lat - a[0]) * EARTH_RADIUS_M;
    return (dx * y - dy * x) / Math.hypot(dx, dy);
  });
  approx(Math.max(...signedOffsets), 300, 5);
  approx(Math.min(...signedOffsets), 0, 1e-6);
  const events = detectEvents(points, fencesFor(config));
  expect(events.filter(event => event.fence_id === "B").map(event => [event.type, event.open])).toEqual([
    ["enter", true],
  ]);
});

test("test_two_vans_have_independent_traces_and_events", () => {
  const config = load(SAMPLE);
  const points = generate(config, "two-vans");
  expect(new Set(points.map(point => point.vehicle_id))).toEqual(new Set(["VAN-1", "VAN-2"]));
  const ordering = points.map(point => [point.timestamp, point.vehicle_id, point.seq] as const);
  expect(ordering).toEqual([...ordering].sort(([timeA, idA, seqA], [timeB, idB, seqB]) =>
    Number(timeA - timeB) || idA.localeCompare(idB) || seqA - seqB));

  const arrivals: Record<string, bigint> = {};
  for (const vehicle of ["VAN-1", "VAN-2"]) {
    const trace = points.filter(point => point.vehicle_id === vehicle);
    expect(trace).toEqual(generate(config, "two-vans", vehicle));
    expect(trace.map(point => point.seq)).toEqual(range(trace.length));
    expect(trace.slice(1).every((point, i) => trace[i].timestamp < point.timestamp)).toBe(true);
    expect(coordinates(trace.at(-1)!)).toEqual(config.locations.C);
    arrivals[vehicle] = trace.at(-1)!.timestamp;
  }
  expect(arrivals["VAN-2"]).toBeLessThan(arrivals["VAN-1"]);

  const events = detectEvents(points, fencesFor(config));
  for (const name of ["A", "B", "C"]) {
    const enters = events.filter(event => event.type === "enter" && event.fence_id === name)
      .map(event => event.vehicle_id);
    expect(enters.sort()).toEqual(["VAN-1", "VAN-2"]);
  }
});

test("test_normal_legacy_trace", () => {
  const points = generate(load(SAMPLE), "normal");
  expect(points).toHaveLength(82);
  expect(points[0]).toEqual({
    vehicle_id: "VAN-1", seq: 0, timestamp: BigInt(Date.parse("2026-01-01T00:00:00Z")) * 1000n, lat: 0, lon: 0,
  });
  expect(points.at(-1)).toEqual({
    vehicle_id: "VAN-1", seq: 81, timestamp: BigInt(Date.parse("2026-01-01T00:06:40.302Z")) * 1000n + 287n,
    lat: 0.01, lon: 0.02,
  });
  expect(points.slice(1).every((point, i) => points[i].timestamp < point.timestamp)).toBe(true);
});

test.each([
  { field: "waypoints", value: ["A", { at: "B", dwell_s: -1 }], message: "dwell_s" },
  { field: "waypoints", value: ["A", { at: "missing", dwell_s: 5 }], message: "unknown waypoint" },
  { field: "vehicles", value: [], message: "nonempty list" },
  { field: "vehicles", value: ["VAN-1", "VAN-1"], message: "duplicate vehicle" },
  { field: "vehicles", value: ["missing"], message: "unknown vehicle" },
  { field: "deviation", value: { leg: 3, offset_m: 300 }, message: "leg index" },
  { field: "deviation", value: { leg: 0, offset_m: Infinity }, message: "offset_m" },
])("test_invalid_scenario_options", ({ field, value, message }) => {
  const config = load(SAMPLE);
  const scenario: Record<string, unknown> = { ...config.scenarios[0], [field]: value };
  const invalid = { ...config, scenarios: [scenario, ...config.scenarios.slice(1)] };
  expect(() => validate(invalid)).toThrow(ConfigError);
  expect(() => validate(invalid)).toThrow(new RegExp(message));
});
