import { ConfigError, parseStartTime, select, type Config, type Coordinates, type Scenario, type Vehicle } from "./config.ts";
import { degrees, EARTH_RADIUS_M, haversineM, interpolate, radians, remainder } from "./geo.ts";
import { nextUp } from "./numeric.ts";
import { compareStrings, isFloat, markFloat } from "./python-json.ts";
import { addSeconds, type Timestamp } from "./time.ts";

export interface Point {
  vehicle_id: string;
  seq: number;
  timestamp: Timestamp;
  lat: number;
  lon: number;
}

export function copyCoordinateKinds(source: Pick<Point, "lat" | "lon">, target: Pick<Point, "lat" | "lon">): void {
  for (const key of ["lat", "lon"] as const) {
    if (isFloat(source, key, source[key])) markFloat(target, key);
  }
}

export function generate(config: Config, scenarioId: string, vehicleId?: string | null): Point[] {
  const scenario = select(config.scenarios, scenarioId, "scenario");
  const vehicles = config.vehicles;
  if (vehicleId != null) return generateVehicle(config, scenario, select(vehicles, vehicleId, "vehicle"));
  if (!scenario.vehicles) return generateVehicle(config, scenario, vehicles[0]);
  return scenario.vehicles
    .flatMap(id => generateVehicle(config, scenario, select(vehicles, id, "vehicle")))
    .sort((a, b) => Number(a.timestamp - b.timestamp) || compareStrings(a.vehicle_id, b.vehicle_id) || a.seq - b.seq);
}

function shiftedMidpoint(a: Coordinates, b: Coordinates, offsetM: number): Coordinates {
  let lat = (a[0] + b[0]) / 2;
  const deltaLon = remainder(b[1] - a[1], 360);
  let lon = a[1] + deltaLon / 2;
  const lonScale = EARTH_RADIUS_M * Math.cos(radians(lat));
  const east = radians(deltaLon) * lonScale;
  const north = radians(b[0] - a[0]) * EARTH_RADIUS_M;
  const length = Math.hypot(east, north);
  if (!length || Math.abs(lat) === 90) throw new ConfigError("Cannot deviate a zero-length leg");
  const leftNorth = east / length;
  lat += degrees(offsetM * leftNorth / EARTH_RADIUS_M);
  const leftEast = -north / length;
  lon += degrees(offsetM * leftEast / lonScale);
  if (lat < -90 || lat > 90 || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new ConfigError("Deviation midpoint is outside the supported coordinate range");
  }
  const midpoint: Coordinates = [lat, remainder(lon, 360)];
  markFloat(midpoint, 0);
  markFloat(midpoint, 1);
  return midpoint;
}

function generateVehicle(config: Config, scenario: Scenario, vehicle: Vehicle): Point[] {
  const waypoints = scenario.waypoints.map(waypoint => typeof waypoint === "string"
    ? [config.locations[waypoint], 0] as const
    : [config.locations[waypoint.at], Number(waypoint.dwell_s)] as const);
  const deviation = scenario.deviation;
  const startTime = parseStartTime(config.start_time);
  const speed = Number(vehicle.speed_kmh) / 3.6;
  const interval = Number(vehicle.interval_s);
  const stepDistance = speed * interval;
  if (stepDistance === 0) {
    throw new ConfigError("speed_kmh and interval_s give a step distance too small to represent");
  }

  const points: Point[] = [];
  let elapsed = 0;

  function append(timestamp: Timestamp, position: Coordinates, interpolated = false): void {
    const previous = points.at(-1);
    if (previous && timestamp <= previous.timestamp) {
      throw new ConfigError("Sample times are too close to represent at microsecond precision");
    }
    const [lat, lon] = position;
    const point = { vehicle_id: vehicle.id, seq: points.length, timestamp, lat, lon };
    if (interpolated || isFloat(position, "0", lat)) markFloat(point, "lat");
    if (interpolated || isFloat(position, "1", lon)) markFloat(point, "lon");
    points.push(point);
  }

  function travel(a: Coordinates, b: Coordinates, wrapLongitude = false): void {
    const distance = haversineM(a, b);
    if (!distance) return;
    const arrivalElapsed = elapsed + distance / speed;
    const arrival = addSeconds(startTime, arrivalElapsed);
    const interpolationEnd = wrapLongitude ? [b[0], a[1] + remainder(b[1] - a[1], 360)] : b;
    for (let step = 1; step * stepDistance < distance; step++) {
      const timestamp = addSeconds(startTime, elapsed + step * interval);
      if (timestamp >= arrival) break;
      const position = interpolate(a, interpolationEnd, step * stepDistance / distance);
      if (wrapLongitude) position[1] = remainder(position[1], 360);
      append(timestamp, position, true);
    }
    append(arrival, b);
    elapsed = arrivalElapsed;
  }

  function dwellAt(position: Coordinates, duration: number): void {
    if (!duration) return;
    const departure = elapsed + duration;
    addSeconds(startTime, departure);
    const dwellLimitSeconds = nextUp(duration);
    for (let step = 1; step * interval <= dwellLimitSeconds; step++) {
      const sampleElapsed = elapsed + Math.min(step * interval, duration);
      append(addSeconds(startTime, sampleElapsed), position);
    }
    elapsed = departure;
  }

  const [first, duration] = waypoints[0];
  append(startTime, first);
  try {
    dwellAt(first, duration);
    for (let leg = 0; leg < waypoints.length - 1; leg++) {
      const [a] = waypoints[leg];
      const [b, duration] = waypoints[leg + 1];
      if (deviation && leg === deviation.leg) {
        const midpoint = shiftedMidpoint(a, b, Number(deviation.offset_m));
        travel(a, midpoint, true);
        travel(midpoint, b, true);
      } else {
        travel(a, b);
      }
      dwellAt(b, duration);
    }
  } catch (error) {
    if (error instanceof RangeError) throw new ConfigError("Route duration exceeds the supported timestamp range");
    throw error;
  }
  return points;
}
