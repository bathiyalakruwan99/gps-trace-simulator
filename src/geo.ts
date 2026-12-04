import type { Coordinates } from "./config.ts";

export const EARTH_RADIUS_M = 6_371_008.8;

export const radians = (degrees: number): number => degrees * (Math.PI / 180);
export const degrees = (radians: number): number => radians * (180 / Math.PI);

// IEEE remainder chooses a nearest quotient, with ties going to an even quotient.
export function remainder(value: number, divisor: number): number {
  const residual = value % divisor;
  if (Math.abs(residual) < divisor / 2) return residual;
  if (Math.abs(residual) === divisor / 2 && Math.abs(value % (2 * divisor)) < divisor) return residual;
  return residual - Math.sign(residual) * divisor;
}

export function haversineM(a: readonly number[], b: readonly number[]): number {
  const [latA, lonA] = a;
  const [latB, lonB] = b;
  if (latA === latB && Math.abs(latA) === 90) return 0;
  const deltaLat = radians(latB - latA);
  const deltaLon = radians(remainder(lonB - lonA, 360));
  let h = Math.sin(deltaLat / 2) ** 2;
  h += Math.cos(radians(latA)) * Math.cos(radians(latB)) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function interpolate(a: readonly number[], b: readonly number[], fraction: number): Coordinates {
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
}
