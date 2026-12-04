import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ConfigError, load } from "../src/config.ts";
import { generate } from "../src/trace.ts";
import { SAMPLE, tempDir } from "./helpers.ts";

test.each([
  { keys: ["vehicles", 0, "speed_kmh"], value: 0, message: "speed_kmh" },
  { keys: ["vehicles", 0, "speed_kmh"], value: -1, message: "speed_kmh" },
  { keys: ["vehicles", 0, "interval_s"], value: 0, message: "interval_s" },
  { keys: ["vehicles", 0, "interval_s"], value: -1, message: "interval_s" },
  { keys: ["locations", "A", 0], value: 91, message: "lat" },
  { keys: ["locations", "A", 0], value: -91, message: "lat" },
  { keys: ["locations", "A", 1], value: 181, message: "lon" },
  { keys: ["locations", "A", 1], value: -181, message: "lon" },
  { keys: ["scenarios", 0, "waypoints"], value: ["A", "missing"], message: "unknown waypoint" },
  { keys: ["scenarios", 0, "waypoints"], value: ["A"], message: "at least 2 waypoints" },
])("test_load_rejects_invalid_config", ({ keys, value, message }) => {
  const data = JSON.parse(readFileSync(SAMPLE, "utf8"));
  const target = keys.slice(0, -1).reduce((object, key) => object[key], data);
  target[keys.at(-1)!] = value;
  const configFile = join(tempDir(), "invalid.json");
  writeFileSync(configFile, JSON.stringify(data));
  expect(() => load(configFile)).toThrow(ConfigError);
  expect(() => load(configFile)).toThrow(new RegExp(message));
});

test.each([
  { scenario: "missing", vehicle: null, message: "Unknown scenario" },
  { scenario: "normal", vehicle: "missing", message: "Unknown vehicle" },
])("test_generate_rejects_unknown_ids", ({ scenario, vehicle, message }) => {
  const config = load(SAMPLE);
  expect(() => generate(config, scenario, vehicle)).toThrow(ConfigError);
  expect(() => generate(config, scenario, vehicle)).toThrow(new RegExp(message));
});
