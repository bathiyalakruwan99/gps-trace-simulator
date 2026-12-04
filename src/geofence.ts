import type { Config, Fence } from "./config.ts";
import { EARTH_RADIUS_M, haversineM, radians, remainder } from "./geo.ts";
import { round } from "./numeric.ts";
import { compareStrings, isFloat, markFloat } from "./python-json.ts";
import { copyCoordinateKinds, type Point } from "./trace.ts";

export interface Event extends Point {
  fence_id: string;
  type: "enter" | "exit" | "possible_missed_crossing";
  distance_m: number;
  reason?: "initial_inside";
  previous_seq?: number;
  open?: boolean;
}

export function fencesFor(config: Config): Fence[] {
  if (config.geofences) return [...config.geofences].sort((a, b) => compareStrings(a.id, b.id));
  const radius = config.geofence_radius_m ?? 100;
  return Object.keys(config.locations).sort(compareStrings).map(id => {
    const fence = { id, center: config.locations[id], radius_m: radius };
    if (isFloat(config, "geofence_radius_m", radius)) markFloat(fence, "radius_m");
    return fence;
  });
}

function closestApproach(a: Point, b: Point, [lat, lon]: readonly number[]): number {
  const deltaLon = remainder(b.lon - a.lon, 360);
  // Place both endpoints on the longitude branch centred on the fence.
  const midLon = remainder(a.lon - lon + deltaLon / 2, 360);
  const lonScale = EARTH_RADIUS_M * Math.cos(radians(lat));
  const x = lonScale * radians(midLon - deltaLon / 2);
  const y = EARTH_RADIUS_M * radians(a.lat - lat);
  const dx = lonScale * radians(deltaLon);
  const dy = EARTH_RADIUS_M * radians(b.lat - a.lat);
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(x, y);
  const unclampedFraction = -(x * dx + y * dy) / lengthSquared;
  const fraction = Math.max(0, Math.min(1, unclampedFraction));
  return Math.hypot(x + fraction * dx, y + fraction * dy);
}

export function detectEvents(points: readonly Point[], fences: readonly Fence[]): Event[] {
  const events: Event[] = [];
  const active = new Map<string, Event>();
  const previous = new Map<string, Point>();

  for (const point of points) {
    const vehicle = point.vehicle_id;
    const prior = previous.get(vehicle);
    for (const fence of fences) {
      const fenceId = fence.id;
      const key = JSON.stringify([vehicle, fenceId]);
      const distance = haversineM(fence.center, [point.lat, point.lon]);

      function emit(type: Event["type"], distance: number): Event {
        const event: Event = { ...point, fence_id: fenceId, type, distance_m: round(distance, 1) };
        copyCoordinateKinds(point, event);
        markFloat(event, "distance_m");
        events.push(event);
        return event;
      }

      if (distance <= fence.radius_m) {
        if (!active.has(key)) {
          const event = emit("enter", distance);
          if (!prior) event.reason = "initial_inside";
          active.set(key, event);
        }
      } else if (active.delete(key)) {
        emit("exit", distance);
      } else if (prior) {
        const closest = closestApproach(prior, point, fence.center);
        if (closest <= fence.radius_m) emit("possible_missed_crossing", closest).previous_seq = prior.seq;
      }
    }
    previous.set(vehicle, point);
  }

  for (const event of active.values()) event.open = true;
  return events.sort((a, b) => Number(a.timestamp - b.timestamp) || a.seq - b.seq ||
    compareStrings(a.fence_id, b.fence_id) || compareStrings(a.type, b.type));
}
