import { readFileSync } from "node:fs";
import { entries, isFloat, isObject, parsePythonJson, repr } from "./python-json.ts";
import { parseIsoTimestamp, type Timestamp } from "./time.ts";

export class ConfigError extends Error {}

export type Coordinates = [number, number];
type Numeric = number | bigint;

export interface Vehicle {
  id: string;
  speed_kmh: Numeric;
  interval_s: Numeric;
}

export interface DwellWaypoint {
  at: string;
  dwell_s: Numeric;
}

export interface Deviation {
  leg: number;
  offset_m: Numeric;
}

export interface Scenario {
  id: string;
  waypoints: (string | DwellWaypoint)[];
  vehicles?: string[];
  deviation?: Deviation;
}

export interface Fence {
  id: string;
  center: Coordinates;
  radius_m: Numeric;
}

export interface Config {
  seed: Numeric;
  start_time: string;
  locations: Record<string, Coordinates>;
  vehicles: Vehicle[];
  scenarios: Scenario[];
  geofence_radius_m?: Numeric;
  geofences?: Fence[];
  jitter_m?: Numeric;
}

export function parseStartTime(value: unknown): Timestamp {
  const parsed = typeof value === "string" ? parseIsoTimestamp(value) : undefined;
  if (parsed !== undefined) return parsed;
  throw new ConfigError("start_time must be an ISO 8601 timestamp with a time zone");
}

function finiteNumber(value: unknown): value is Numeric {
  return (typeof value === "number" || typeof value === "bigint") && Number.isFinite(Number(value));
}

function integer(object: object, key: string, value: unknown): value is Numeric {
  return typeof value === "bigint" ||
    (typeof value === "number" && Number.isInteger(value) && !isFloat(object, key, value));
}

function validateCoordinates(coordinates: unknown, label: string): void {
  if (!Array.isArray(coordinates) || coordinates.length !== 2) {
    throw new ConfigError(label + " must be a [lat, lon] pair");
  }
  const [lat, lon] = coordinates;
  if (!finiteNumber(lat) || lat < -90 || lat > 90) {
    throw new ConfigError(label + " lat must be in [-90, 90]");
  }
  if (!finiteNumber(lon) || lon < -180 || lon > 180) {
    throw new ConfigError(label + " lon must be in [-180, 180]");
  }
}

function validatePositive(value: unknown, label: string): void {
  if (!finiteNumber(value) || value <= 0) {
    throw new ConfigError(label + " must be positive and finite");
  }
}

function validateEntries(value: unknown, kind: string): (Record<string, unknown> & { id: string })[] {
  if (!Array.isArray(value) || !value.length) throw new ConfigError("Expected at least one " + kind);
  const ids = new Set<string>();
  for (const entry of value) {
    if (!isObject(entry) || typeof entry.id !== "string") {
      throw new ConfigError("Each " + kind + " must have a string id");
    }
    if (!entry.id || ids.has(entry.id)) {
      throw new ConfigError("Invalid or duplicate " + kind + " id " + repr(entry.id));
    }
    ids.add(entry.id);
  }
  return value;
}

export function validate(data: unknown): Config {
  if (!isObject(data)) throw new ConfigError("Configuration must be a JSON object");
  if (!integer(data, "seed", data.seed)) throw new ConfigError("seed must be an integer");
  parseStartTime(data.start_time);

  const locations = data.locations;
  if (!isObject(locations)) throw new ConfigError("locations must be an object of [lat, lon] pairs");
  for (const [name, coordinates] of entries(locations)) {
    validateCoordinates(coordinates, "Location " + repr(name));
  }

  if (Object.hasOwn(data, "geofence_radius_m")) validatePositive(data.geofence_radius_m, "geofence_radius_m");
  if (Object.hasOwn(data, "geofences")) {
    const fences = data.geofences;
    if (!Array.isArray(fences)) throw new ConfigError("geofences must be a list");
    if (fences.length) {
      for (const fence of validateEntries(fences, "geofence")) {
        const label = "Geofence " + repr(fence.id);
        validateCoordinates(fence.center, label + " center");
        validatePositive(fence.radius_m, label + " radius_m");
      }
    }
  }

  const vehicles = validateEntries(data.vehicles, "vehicle");
  const vehicleIds = new Set(vehicles.map(vehicle => vehicle.id));
  for (const vehicle of vehicles) {
    for (const field of ["speed_kmh", "interval_s"]) {
      const value = vehicle[field];
      if (!finiteNumber(value) || value <= 0) {
        throw new ConfigError("Vehicle " + repr(vehicle.id) + " " + field + " must be positive");
      }
    }
  }

  for (const scenario of validateEntries(data.scenarios, "scenario")) {
    const label = "Scenario " + repr(scenario.id);
    const waypoints = scenario.waypoints;
    if (!Array.isArray(waypoints) || waypoints.length < 2) {
      throw new ConfigError(label + " needs at least 2 waypoints");
    }
    for (const [index, waypoint] of waypoints.entries()) {
      let name = waypoint;
      let float = isFloat(waypoints, String(index), waypoint);
      if (isObject(waypoint)) {
        name = waypoint.at;
        float = isFloat(waypoint, "at", name);
        const dwell = waypoint.dwell_s;
        if (!finiteNumber(dwell) || dwell < 0) {
          throw new ConfigError(label + " dwell_s must be nonnegative and finite");
        }
      }
      if (typeof name !== "string" || !Object.hasOwn(locations, name)) {
        throw new ConfigError(label + ": unknown waypoint " + repr(name, float));
      }
    }
    if (Object.hasOwn(scenario, "vehicles")) {
      const selected = scenario.vehicles;
      if (!Array.isArray(selected) || !selected.length) {
        throw new ConfigError(label + " vehicles must be a nonempty list");
      }
      const seen = new Set<string>();
      for (const [index, id] of selected.entries()) {
        if (typeof id !== "string" || !vehicleIds.has(id)) {
          throw new ConfigError(label + ": unknown vehicle " + repr(id, isFloat(selected, String(index), id)));
        }
        if (seen.has(id)) throw new ConfigError(label + ": duplicate vehicle " + repr(id));
        seen.add(id);
      }
    }
    if (Object.hasOwn(scenario, "deviation")) {
      const deviation = scenario.deviation;
      if (!isObject(deviation)) throw new ConfigError(label + " deviation must be an object");
      const leg = deviation.leg;
      if (!integer(deviation, "leg", leg) || leg < 0 || leg >= waypoints.length - 1) {
        throw new ConfigError(label + " deviation leg must be a valid zero-based leg index");
      }
      if (!finiteNumber(deviation.offset_m)) throw new ConfigError(label + " deviation offset_m must be finite");
    }
  }
  return data as unknown as Config;
}

export function load(path: string): Config {
  const bytes = readFileSync(path);
  const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let data: unknown;
  try {
    data = parsePythonJson(source.decode(bytes).replace(/\r\n?/g, "\n"));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError) {
      throw new ConfigError("Invalid JSON in " + path + ": " + error.message);
    }
    throw error;
  }
  return validate(data);
}

export function select<T extends { id: string }>(items: readonly T[], id: string, kind: string): T {
  for (const item of items) {
    if (item.id === id) return item;
  }
  throw new ConfigError("Unknown " + kind + " " + repr(id));
}
