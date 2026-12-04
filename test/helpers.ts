import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect } from "vitest";

export const SAMPLE = "samples/scenarios.json";
export const range = (length: number): number[] => Array.from({ length }, (_, index) => index);
const tempDirs: string[] = [];

export function tempDir(): string {
  const path = mkdtempSync(join(tmpdir(), "gps-sim-"));
  tempDirs.push(path);
  return path;
}

afterEach(() => {
  for (const path of tempDirs.splice(0)) rmSync(path, { recursive: true, force: true });
});

export function runCli(args: string[]) {
  const result = spawnSync(process.execPath, ["bin/gps-sim.mjs", ...args], { encoding: "utf8" });
  if (result.error) throw result.error;
  return result;
}

export function approx(actual: number, expected: number, abs?: number): void {
  // pytest uses a relative tolerance of 1e-6 only when abs is omitted.
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(abs ?? Math.max(1e-12, Math.abs(expected) * 1e-6));
}
