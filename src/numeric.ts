const bits = new DataView(new ArrayBuffer(8));

export function roundHalfEven(value: number): number {
  const lower = Math.floor(value);
  const fraction = value - lower;
  return fraction > 0.5 || (fraction === 0.5 && lower % 2 !== 0) ? lower + 1 : lower;
}

export function nextUp(value: number): number {
  if (value === Infinity) return value;
  if (value === 0) return Number.MIN_VALUE;
  bits.setFloat64(0, value);
  bits.setBigUint64(0, bits.getBigUint64(0) + (value > 0 ? 1n : -1n));
  return bits.getFloat64(0);
}

// Scale the exact binary value before rounding to avoid rounding a rounded product.
export function fixed(value: number, places: number): string {
  bits.setFloat64(0, Math.abs(value));
  const binary = bits.getBigUint64(0);
  const exponent = Number(binary >> 52n);
  const significand = (binary & ((1n << 52n) - 1n)) + (exponent ? 1n << 52n : 0n);
  const shift = Math.max(1, exponent) - 1075;
  const scaled = significand * 10n ** BigInt(places);
  let integer = scaled << BigInt(shift);
  if (shift < 0) {
    const denominator = 1n << BigInt(-shift);
    const doubledRemainder = 2n * (scaled % denominator);
    if (doubledRemainder > denominator ||
        (doubledRemainder === denominator && integer % 2n !== 0n)) integer++;
  }
  const digits = integer.toString().padStart(places + 1, "0");
  const sign = value < 0 || Object.is(value, -0) ? "-" : "";
  return sign + (places ? digits.slice(0, -places) + "." + digits.slice(-places) : digits);
}

export function round(value: number, places: number): number {
  return Number.isFinite(value) ? Number(fixed(value, places)) : value;
}
