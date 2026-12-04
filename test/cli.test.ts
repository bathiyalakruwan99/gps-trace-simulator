import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runCli, SAMPLE, tempDir } from "./helpers.ts";

function runGenerate(config: string, out: string) {
  return runCli(["generate", config, "--scenario", "normal", "--out", out]);
}

test("test_cli_exports_repeatable_bytes", () => {
  const out = join(tempDir(), "out");
  const paths = ["normal.json", "normal.csv"].map(name => join(out, name));
  const first = runGenerate(SAMPLE, out);
  expect(first.status, first.stderr).toBe(0);
  const original = paths.map(path => readFileSync(path));
  const second = runGenerate(SAMPLE, out);
  expect(second.status, second.stderr).toBe(0);
  expect(paths.map(path => readFileSync(path))).toEqual(original);
  expect(original.every(content => !content.includes("\r"))).toBe(true);

  const config = JSON.parse(readFileSync(SAMPLE, "utf8"));
  const canonical = JSON.stringify(config, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  const payload = JSON.parse(original[0].toString("utf8"));
  expect(payload.config_hash).toBe(createHash("sha256").update(canonical).digest("hex"));
  expect(payload.seed).toBe(42);
  expect(payload.scenario).toBe("normal");
  const points = payload.points;
  expect(points).toHaveLength(82);
  expect(points[0].timestamp).toBe("2026-01-01T00:00:00Z");
  expect(points.at(-1).timestamp).toBe("2026-01-01T00:06:40.302Z");
  expect(points[1].lon).toBe(0.000375);
  const [header, ...csvRows] = original[1].toString("utf8").replace(/\n$/, "").split("\n");
  expect(header.split(",")).toEqual(["vehicle_id", "seq", "timestamp", "lat", "lon"]);
  expect(csvRows).toHaveLength(points.length);
  for (const [index, row] of csvRows.entries()) {
    const point = points[index];
    expect(row.split(",")).toEqual([
      point.vehicle_id, String(point.seq), point.timestamp, point.lat.toFixed(6), point.lon.toFixed(6),
    ]);
  }
});

test.each([{ contents: "{" }, { contents: null }])("test_cli_bad_or_missing_config", ({ contents }) => {
  const tmp = tempDir();
  const config = join(tmp, "bad.json");
  if (contents !== null) writeFileSync(config, contents);
  const out = join(tmp, "out");
  const result = runGenerate(config, out);
  expect(result.status).toBe(2);
  expect(result.stderr).toContain("bad.json");
  expect(existsSync(out)).toBe(false);
});
