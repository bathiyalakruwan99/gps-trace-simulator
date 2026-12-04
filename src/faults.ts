import { ConfigError } from "./config.ts";
import { repr } from "./python-json.ts";
import { copyCoordinateKinds, type Point } from "./trace.ts";

export const MODES = ["duplicate_timestamps", "out_of_order_timestamps", "drop_points"] as const;

function withTimestamp(point: Point, timestamp: Point["timestamp"]): Point {
  const copy = { ...point, timestamp };
  copyCoordinateKinds(point, copy);
  return copy;
}

export function applyFaults(points: readonly Point[], modes: readonly string[]): Point[] {
  let result = [...points];
  for (const mode of modes) {
    if (mode === "duplicate_timestamps") {
      for (let index = 9; index < result.length; index += 10) {
        result[index] = withTimestamp(result[index], result[index - 1].timestamp);
      }
    } else if (mode === "out_of_order_timestamps") {
      for (let index = 9; index < result.length - 1; index += 20) {
        const [first, second] = result.slice(index, index + 2);
        result[index] = withTimestamp(first, second.timestamp);
        result[index + 1] = withTimestamp(second, first.timestamp);
      }
    } else if (mode === "drop_points") {
      result = result.filter((_, index) => (index + 1) % 5 !== 0);
    } else {
      throw new ConfigError("Unknown fault mode " + repr(mode));
    }
  }
  return result;
}
