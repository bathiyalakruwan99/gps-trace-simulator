import { expect, test } from "vitest";
import { haversineM, interpolate } from "../src/geo.ts";
import { approx } from "./helpers.ts";

test.each([{ end: [0.01, 0] }, { end: [0, 0.01] }])("test_haversine_small_step", ({ end }) => {
  approx(haversineM([0, 0], end), 1111.95, 0.05);
});

test("test_interpolate", () => {
  expect(interpolate([0, 2], [4, 6], 0.25)).toEqual([1, 3]);
});
