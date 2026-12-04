import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runCli, tempDir } from "./helpers.ts";

// Every case in parity/cases.json was recorded from the retired Python CLI by
// parity/generate_golden.py. The TypeScript CLI must reproduce the exit code,
// stderr and every output file byte for byte from the committed golden files.

type ParityCase = { id: string; args: string[] } &
  ({ stderr_match: "exact" } | { stderr_match: "prefix"; stderr_prefix: string });
interface Result {
  exit_code: number;
  stderr: string;
}

const { cases } = JSON.parse(readFileSync("parity/cases.json", "utf8")) as { cases: ParityCase[] };
const golden = (id: string) => join("parity", "golden", id);

function outputEntries(path: string): string[] {
  return existsSync(path) ? readdirSync(path, { recursive: true, encoding: "utf8" }).sort() : [];
}

test("parity covers all recorded cases", () => {
  expect(cases).toHaveLength(20);
});

test.each(cases)("$id", entry => {
  const out = join(tempDir(), "out");
  const fixture = golden(entry.id);
  const expected = JSON.parse(readFileSync(join(fixture, "result.json"), "utf8")) as Result;
  const actual = runCli([...entry.args, "--out", out]);

  expect(actual.status, actual.stderr).toBe(expected.exit_code);
  if (entry.stderr_match === "prefix") {
    expect(actual.stderr.startsWith(entry.stderr_prefix), actual.stderr).toBe(true);
  } else {
    expect(actual.stderr).toBe(expected.stderr);
  }

  const expectedOut = join(fixture, "out");
  const files = outputEntries(expectedOut);
  if (expected.exit_code === 0) {
    expect(existsSync(expectedOut), `missing golden output directory ${expectedOut}`).toBe(true);
    expect(files).toHaveLength(3);
  }
  expect(outputEntries(out)).toStrictEqual(files);
  for (const name of files) {
    const actualBytes = readFileSync(join(out, name));
    const expectedBytes = readFileSync(join(expectedOut, name));
    expect(actualBytes.equals(expectedBytes), name).toBe(true);
  }
});
