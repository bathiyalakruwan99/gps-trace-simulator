import { roundHalfEven } from "./numeric.ts";

export type Timestamp = bigint; // Microseconds since the Unix epoch.

const second = 1_000_000n;
const minTimestamp = -62_135_596_800n * second;
const maxTimestamp = 253_402_300_800n * second - 1n;

function midnight(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function parseDate(value: string): [Date, number] | undefined {
  const calendar = /^(\d{4})(?:(\d{2})(\d{2})|-(\d{2})-(\d{2}))/.exec(value);
  if (calendar) {
    const year = Number(calendar[1]);
    const month = Number(calendar[2] ?? calendar[4]);
    const day = Number(calendar[3] ?? calendar[5]);
    const date = midnight(year, month, day);
    if (year && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return [date, calendar[0].length];
    }
    return;
  }
  const week = /^(\d{4})(?:-W(\d{2})(?:-(\d))?|W(\d{2})(\d)?)/.exec(value);
  if (week) {
    const year = Number(week[1]);
    const number = Number(week[2] ?? week[4]);
    const day = Number(week[3] ?? week[5] ?? "1");
    const monday = midnight(year, 1, 4);
    monday.setUTCDate(4 - (monday.getUTCDay() + 6) % 7 + 7 * (number - 1));
    const thursday = new Date(monday.getTime() + 3 * 86_400_000);
    if (year && number >= 1 && number <= 53 && day >= 1 && day <= 7 &&
        thursday.getUTCFullYear() === year) {
      monday.setUTCDate(monday.getUTCDate() + day - 1);
      if (monday.getUTCFullYear() <= 9999) return [monday, week[0].length];
    }
  }
}

function parseClock(value: string): [number, number, number, number] | undefined {
  const clock = /^(\d{2})(?:(:?)(\d{2})(?:\2(\d{2}))?)?(?:[.,](\d+))?$/.exec(value);
  if (!clock) return;
  return [Number(clock[1]), Number(clock[3] ?? 0), Number(clock[4] ?? 0),
    Number((clock[5] ?? "").slice(0, 6).padEnd(6, "0"))];
}

export function parseIsoTimestamp(value: string): Timestamp | undefined {
  const parsed = parseDate(value);
  if (!parsed) return;
  const [date, dateLength] = parsed;
  const clockAndOffset = [...value.slice(dateLength)].slice(1).join("");
  const time = /^[\s\S]+?(?=Z$|[+-])/.exec(clockAndOffset)?.[0];
  if (!time) return;
  const tail = clockAndOffset.slice(time.length);
  const clock = parseClock(time);
  const offset = tail === "Z" ? [0, 0, 0, 0] : parseClock(tail.slice(1));
  if (!clock || !offset) return;
  const [hour, minute, sec, micros] = clock;
  if (hour > 23 || minute > 59 || sec > 59) return;
  const offsetSeconds = offset[0] * 3600 + offset[1] * 60 + offset[2];
  if (offsetSeconds >= 86_400) return;
  const sign = tail[0] === "-" ? -1n : 1n;
  // Python treats an offset with zero whole seconds as UTC.
  const offsetMicros = offsetSeconds ? BigInt(offsetSeconds) * second + BigInt(offset[3]) : 0n;
  const timestamp = BigInt(date.getTime()) * 1000n +
    BigInt(hour * 3600 + minute * 60 + sec) * second + BigInt(micros) - sign * offsetMicros;
  if (timestamp >= minTimestamp && timestamp <= maxTimestamp) return timestamp;
}

export function addSeconds(start: Timestamp, elapsed: number): Timestamp {
  if (!Number.isFinite(elapsed)) throw new RangeError("Timestamp overflow");
  const whole = Math.trunc(elapsed);
  const micros = roundHalfEven((elapsed - whole) * 1_000_000);
  const timestamp = start + BigInt(whole) * second + BigInt(micros);
  if (timestamp < minTimestamp || timestamp > maxTimestamp) throw new RangeError("Timestamp overflow");
  return timestamp;
}

export function timestamp(value: Timestamp): string {
  const micros = (value % second + second) % second;
  const whole = (value - micros) / second;
  const iso = new Date(Number(whole) * 1000).toISOString();
  const fraction = micros ? "." + (micros / 1000n).toString().padStart(3, "0") : "";
  return iso.slice(0, 19) + fraction + "Z";
}
