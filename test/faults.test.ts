import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { main } from "../src/cli.ts";
import { load } from "../src/config.ts";
import { applyFaults } from "../src/faults.ts";
import { generate } from "../src/trace.ts";
import { range, SAMPLE, tempDir } from "./helpers.ts";

const indices = range(82);
const cases: { mode: string; positions: number[]; timestampSources: Record<number, number> }[] = [
  {
    mode: "duplicate_timestamps", positions: indices,
    timestampSources: Object.fromEntries(indices.filter(i => i % 10 === 9).map(i => [i, i - 1])),
  },
  {
    mode: "out_of_order_timestamps", positions: indices,
    timestampSources: { 9: 10, 10: 9, 29: 30, 30: 29, 49: 50, 50: 49, 69: 70, 70: 69 },
  },
  { mode: "drop_points", positions: indices.filter(i => (i + 1) % 5), timestampSources: {} },
];

test.each(cases)("test_fault_changes_only_expected_points", ({ mode, positions, timestampSources }) => {
  const normal = generate(load(SAMPLE), "normal");
  const original = normal.map(point => ({ ...point }));
  const actual = applyFaults(normal, [mode]);
  const expected = positions.map(i => ({ ...original[i], timestamp: original[timestampSources[i] ?? i].timestamp }));
  expect(actual).toEqual(expected);
  expect(normal).toEqual(original);
});

test("test_out_of_order_leaves_unpaired_point_untouched", () => {
  const points = generate(load(SAMPLE), "normal").slice(0, 10);
  expect(applyFaults(points, ["out_of_order_timestamps"])).toEqual(points);
});

test("test_cli_fault_flags_are_repeatable_and_byte_stable", () => {
  const tmp = tempDir();
  const args = ["generate", SAMPLE, "--scenario", "normal", "--out", tmp];
  expect(main(args)).toBe(0);
  const readFiles = (names: string[]) => Object.fromEntries(names.map(name => [name, readFileSync(join(tmp, name))]));
  const normal = readFiles(readdirSync(tmp));
  expect(JSON.parse(normal["normal.json"].toString("utf8"))).not.toHaveProperty("faults");

  const modes = ["drop_points", "duplicate_timestamps"];
  const faultArgs = [...args, "--fault", modes[0], "--fault", modes[1]];
  expect(main(faultArgs)).toBe(0);
  const basename = "normal.drop_points.duplicate_timestamps";
  const names = ["json", "csv", "events.json"].map(extension => basename + "." + extension);
  const faultBytes = names.map(name => readFileSync(join(tmp, name)));
  expect(main(faultArgs)).toBe(0);
  expect(names.map(name => readFileSync(join(tmp, name)))).toEqual(faultBytes);
  expect(new Set(readdirSync(tmp))).toEqual(new Set([...Object.keys(normal), ...names]));
  expect(readFiles(Object.keys(normal))).toEqual(normal);
  expect(JSON.parse(faultBytes[2].toString("utf8")).faults).toEqual(modes);

  const payload = JSON.parse(faultBytes[0].toString("utf8"));
  expect(payload.faults).toEqual(modes);
  const points = payload.points;
  expect(points).toHaveLength(66);
  expect(points[9].seq).toBe(11);
  expect(points[9].timestamp).toBe(points[8].timestamp);
});

test("test_cli_vehicle_selects_one_van", () => {
  const tmp = tempDir();
  expect(main(["generate", SAMPLE, "--scenario", "two-vans", "--vehicle", "VAN-2", "--out", tmp])).toBe(0);
  const payload = JSON.parse(readFileSync(join(tmp, "two-vans.json"), "utf8"));
  expect(new Set(payload.points.map((point: { vehicle_id: string }) => point.vehicle_id))).toEqual(new Set(["VAN-2"]));
});
