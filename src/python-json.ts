// JSON numbers retain the Python int/float distinction at their original slots.
const floatSlots = new WeakMap<object, Map<string, number>>();

export function markFloat<T extends object>(object: T, key: keyof T): void {
  let slots = floatSlots.get(object);
  if (!slots) {
    slots = new Map();
    floatSlots.set(object, slots);
  }
  slots.set(String(key), object[key] as number);
}

export function isFloat(object: object, key: string, value: unknown): boolean {
  return typeof value === "number" &&
    (!Number.isInteger(value) || Object.is(value, floatSlots.get(object)?.get(key)));
}

export function compareStrings(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const difference = left[i].codePointAt(0)! - right[i].codePointAt(0)!;
    if (difference) return difference;
  }
  return left.length - right.length;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const hex = (value: number, width: number) => value.toString(16).padStart(width, "0");

function floatRepr(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (!Number.isFinite(value)) return value < 0 ? "-Infinity" : "Infinity";
  if (Object.is(value, -0)) return "-0.0";
  const [mantissa, exponent] = value.toExponential().split("e");
  const power = Number(exponent);
  if (power < -4 || power >= 16) {
    return mantissa + "e" + (power < 0 ? "-" : "+") + String(Math.abs(power)).padStart(2, "0");
  }
  return Number.isInteger(value) ? value.toString() + ".0" : value.toString();
}

export function repr(value: unknown, float = false): string {
  if (typeof value === "string") {
    const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
    const escaped = [...value].map(character => {
      if (character === quote || character === "\\") return "\\" + character;
      if (character === "\t") return "\\t";
      if (character === "\n") return "\\n";
      if (character === "\r") return "\\r";
      if (character !== " " && /[\p{C}\p{Z}]/u.test(character)) {
        const code = character.codePointAt(0)!;
        if (code < 256) return "\\x" + hex(code, 2);
        if (code < 65536) return "\\u" + hex(code, 4);
        return "\\U" + hex(code, 8);
      }
      return character;
    });
    return quote + escaped.join("") + quote;
  }
  if (value == null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "nan";
    if (!Number.isFinite(value)) return value < 0 ? "-inf" : "inf";
    if (float || !Number.isInteger(value) || Object.is(value, -0)) return floatRepr(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item, index) => repr(item, isFloat(value, String(index), item))).join(", ") + "]";
  }
  if (isObject(value)) {
    return "{" + entries(value).map(([key, item]) =>
      repr(key) + ": " + repr(item, isFloat(value, key, item))).join(", ") + "}";
  }
  return String(value);
}

// Ordinary JS objects enumerate integer-like keys first, while Python dicts keep
// insertion order. Preserve that order for validation and error representations.
const keyOrder = new WeakMap<object, Set<string>>();

export function entries(object: Record<string, unknown>): [string, unknown][] {
  const keys = keyOrder.get(object);
  if (!keys) return Object.entries(object);
  return [...new Set([...keys, ...Object.keys(object)])]
    .filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]);
}

export function parsePythonJson(source: string): unknown {
  const token = /[\t\n\r ]*("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"|[{}\[\]:,]|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|NaN|-?Infinity)/y;
  let index = 0;
  function fail(message: string, position: number): never {
    const preceding = source.slice(0, position).split("\n");
    throw new SyntaxError(message + ": line " + preceding.length + " column " +
      ([...preceding.at(-1)!].length + 1) + " (char " + [...source.slice(0, position)].length + ")");
  }
  function peek(): string | undefined {
    token.lastIndex = index;
    return token.exec(source)?.[1];
  }
  function position(): number {
    return index + (source.slice(index).match(/^[\t\n\r ]*/)?.[0].length ?? 0);
  }
  function take(): string {
    const next = peek()!;
    index = token.lastIndex;
    return next;
  }
  function expect(expected: string, message: string): void {
    if (peek() !== expected) fail(message, position());
    take();
  }
  function read(): [value: unknown, float?: true] {
    let next = peek();
    if (next === undefined) return fail("Expecting value", position());
    if (next === "{") {
      take();
      const object: Record<string, unknown> = Object.create(null);
      const keys = new Set<string>();
      keyOrder.set(object, keys);
      if (peek() !== "}") {
        while (true) {
          next = peek();
          if (!next?.startsWith('"')) fail("Expecting property name enclosed in double quotes", position());
          const name: string = JSON.parse(take());
          keys.add(name);
          expect(":", "Expecting ':' delimiter");
          const [value, float] = read();
          object[name] = value;
          floatSlots.get(object)?.delete(name);
          if (float) markFloat(object, name);
          if (peek() !== ",") break;
          take();
        }
      }
      expect("}", "Expecting ',' delimiter");
      return [object];
    }
    if (next === "[") {
      take();
      const array: unknown[] = [];
      if (peek() !== "]") {
        while (true) {
          const slot = array.length;
          const [value, float] = read();
          array.push(value);
          if (float) markFloat(array, slot);
          if (peek() !== ",") break;
          take();
        }
      }
      expect("]", "Expecting ',' delimiter");
      return [array];
    }
    if (next === "}" || next === "]" || next === ":" || next === ",") {
      return fail("Expecting value", position());
    }
    take();
    if (next.startsWith('"') || next === "true" || next === "false" || next === "null") {
      return [JSON.parse(next)];
    }
    if (/[.eE]/.test(next) || next === "NaN" || next.endsWith("Infinity")) return [Number(next), true];
    const integer = BigInt(next);
    return [Number.isSafeInteger(Number(integer)) ? Number(integer) : integer];
  }
  if (source.startsWith("\uFEFF")) fail("Unexpected UTF-8 BOM (decode using utf-8-sig)", 0);
  const [value] = read();
  if (position() < source.length) fail("Extra data", position());
  return value;
}

function quoteJson(value: string): string {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, character =>
    "\\u" + hex(character.charCodeAt(0), 4));
}

export function dumpPythonJson(value: unknown, indent = 0): string {
  function write(item: unknown, depth: number, float = false): string {
    if (typeof item === "number") {
      return float || !Number.isInteger(item) || Object.is(item, -0) ? floatRepr(item) : String(item);
    }
    if (typeof item === "bigint") return String(item);
    if (typeof item === "string") return quoteJson(item);
    if (item === null || typeof item === "boolean") return String(item);
    if (Array.isArray(item)) {
      return join("[", "]", item.map((element, index) =>
        write(element, depth + 1, isFloat(item, String(index), element))), depth);
    }
    if (isObject(item)) {
      return join("{", "}", Object.keys(item).sort(compareStrings).map(key => {
        const element = item[key];
        return quoteJson(key) + (indent ? ": " : ":") +
          write(element, depth + 1, isFloat(item, key, element));
      }), depth);
    }
    throw new TypeError("Unsupported JSON value");
  }
  function join(open: string, close: string, items: string[], depth: number): string {
    if (!items.length || !indent) return open + items.join(",") + close;
    const padding = "\n" + " ".repeat(indent * (depth + 1));
    return open + padding + items.join("," + padding) + "\n" + " ".repeat(indent * depth) + close;
  }
  return write(value, 0);
}
