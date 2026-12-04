import { expect, test } from "vitest";
import { load, validate } from "../src/config.ts";
import { haversineM } from "../src/geo.ts";
import { generate, type Point } from "../src/trace.ts";
import { approx, range, SAMPLE } from "./helpers.ts";

const coordinates = (point: Point): [number, number] => [point.lat, point.lon];

test("test_normal_trace_waypoints_and_time", () => {
  const config = load(SAMPLE);
  const points = generate(config, "normal");
  expect(points).toHaveLength(82);
  expect(points.map(point => point.seq)).toEqual(range(points.length));
  expect(new Set(points.map(point => point.vehicle_id))).toEqual(new Set(["VAN-1"]));
  expect(points[0].timestamp).toBe(BigInt(Date.parse("2026-01-01T00:00:00Z")) * 1000n);
  const positions = points.map(coordinates);
  const waypoints = Object.values(config.locations);
  const isWaypoint = ([lat, lon]: [number, number]) => waypoints.some(w => w[0] === lat && w[1] === lon);
  expect(positions[0]).toEqual(waypoints[0]);
  expect(positions.at(-1)).toEqual(waypoints.at(-1));
  expect(positions.filter(isWaypoint)).toEqual(waypoints);

  for (const [index, current] of points.slice(1).entries()) {
    const previous = points[index];
    const duration = Number(current.timestamp - previous.timestamp) / 1e6;
    const distance = haversineM(coordinates(previous), coordinates(current));
    expect(duration).toBeGreaterThan(0);
    if (isWaypoint(coordinates(current))) {
      expect(duration).toBeLessThan(5);
      approx(duration, distance / (30 / 3.6), 0.00001);
    } else {
      approx(duration, 5);
      approx(distance, 41.67, 0.5);
    }
  }
});

test("test_zero_length_leg_adds_no_point", () => {
  const config = load(SAMPLE);
  config.scenarios = [
    { id: "zero-length", waypoints: ["A", "A", "B"] },
    { id: "one-leg", waypoints: ["A", "B"] },
  ];
  validate(config);
  expect(generate(config, "zero-length")).toEqual(generate(config, "one-leg"));
});

test("test_explicit_vehicle_selection", () => {
  const config = load(SAMPLE);
  config.vehicles.push({ id: "VAN-2", speed_kmh: 60, interval_s: 5 });
  const points = generate(config, "normal", "VAN-2");
  expect(new Set(points.map(point => point.vehicle_id))).toEqual(new Set(["VAN-2"]));
  expect(points.length).toBeLessThan(generate(config, "normal").length);
});
