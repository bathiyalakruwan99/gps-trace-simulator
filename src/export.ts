import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ConfigError, type Config } from "./config.ts";
import { MODES } from "./faults.ts";
import { detectEvents, fencesFor } from "./geofence.ts";
import { fixed, round } from "./numeric.ts";
import { dumpPythonJson, markFloat, repr } from "./python-json.ts";
import { timestamp } from "./time.ts";
import { copyCoordinateKinds, type Point } from "./trace.ts";

export const CSV_COLUMNS = ["vehicle_id", "seq", "timestamp", "lat", "lon"] as const;

function pointRow<T extends Point>(point: T) {
  const row = { ...point, timestamp: timestamp(point.timestamp), lat: round(point.lat, 6), lon: round(point.lon, 6) };
  copyCoordinateKinds(point, row);
  return row;
}

function writeJson(path: string, payload: object): void {
  writeFileSync(path, dumpPythonJson(payload, 2) + "\n", "utf8");
}

function csvField(value: string): string {
  return /[",\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

export function writeExports(
  outDir: string, config: Config, scenarioId: string, points: readonly Point[], faults: readonly string[] = [],
): void {
  if (/[/\\:\0]/.test(scenarioId)) {
    throw new ConfigError("Scenario id " + repr(scenarioId) + " cannot be used as a filename");
  }
  for (const mode of faults) {
    if (!(MODES as readonly string[]).includes(mode)) throw new ConfigError("Unknown fault mode " + repr(mode));
  }
  const basename = [scenarioId, ...faults].join(".");
  const metadata = faults.length ? { faults } : {};
  const canonical = dumpPythonJson(config);
  const configHash = createHash("sha256").update(canonical, "utf8").digest("hex");
  const rows = points.map(pointRow);
  const fences = fencesFor(config);
  const events = detectEvents(points, fences).map(event => {
    const row = pointRow(event);
    markFloat(row, "distance_m");
    return row;
  });

  mkdirSync(outDir, { recursive: true });
  writeJson(join(outDir, basename + ".json"), {
    ...metadata, config_hash: configHash, seed: config.seed, scenario: scenarioId, points: rows,
  });
  writeJson(join(outDir, basename + ".events.json"), {
    ...metadata, config_hash: configHash, scenario: scenarioId, fences, events,
  });
  const csv = [CSV_COLUMNS.join(","), ...rows.map(row => [
    csvField(row.vehicle_id), row.seq, row.timestamp, fixed(row.lat, 6), fixed(row.lon, 6),
  ].join(","))];
  writeFileSync(join(outDir, basename + ".csv"), csv.join("\n") + "\n", "utf8");
}
