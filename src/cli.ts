import { sep } from "node:path";
import { ConfigError, load } from "./config.ts";
import { writeExports } from "./export.ts";
import { applyFaults, MODES } from "./faults.ts";
import { repr } from "./python-json.ts";
import { generate } from "./trace.ts";

const usage = "usage: gps_sim [-h] {generate} ...";
const generateUsage = [
  "usage: gps_sim generate [-h] --scenario SCENARIO [--vehicle VEHICLE]",
  "                        [--fault {" + MODES.join(",") + "}]",
  "                        --out OUT",
  "                        config",
].join("\n");
const help = [
  usage, "", "Generate GPS traces", "", "positional arguments:", "  {generate}",
  "    generate  Write JSON and CSV traces and a geofence event log", "",
  "options:", "  -h, --help  show this help message and exit",
].join("\n");
const generateHelp = [
  generateUsage, "", "positional arguments:", "  config", "", "options:",
  "  -h, --help            show this help message and exit", "  --scenario SCENARIO",
  "  --vehicle VEHICLE", "  --fault {" + MODES.join(",") + "}",
  "                        Apply a fault after generation, in flag order",
  "                        (repeatable)", "  --out OUT",
].join("\n");
const options = ["--scenario", "--vehicle", "--fault", "--out", "--help"];

class ArgumentError extends Error {
  constructor(message: string, readonly commandUsage: string) { super(message); }
}

function parseArgs(args: readonly string[]) {
  const [command, ...rest] = args;
  if (command === "-h" || command === "--help") return { help };
  if (!command) throw new ArgumentError("the following arguments are required: command", usage);
  if (command !== "generate") {
    throw new ArgumentError("argument command: invalid choice: " + repr(command) + " (choose from 'generate')", usage);
  }

  const values = new Map<string, string>();
  const faults: string[] = [];
  const extras: string[] = [];
  let config: string | undefined;
  let positionalOnly = false;
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index];
    if (!positionalOnly && arg === "--") {
      positionalOnly = true;
    } else if (positionalOnly || !arg.startsWith("-") || arg === "-" || /^-(?:\d+|\d*\.\d+)$/.test(arg)) {
      if (config === undefined) config = arg;
      else extras.push(arg);
    } else {
      const equals = arg.indexOf("=");
      const flag = equals < 0 ? arg : arg.slice(0, equals);
      const matches = options.filter(option => flag.startsWith("--") && option.startsWith(flag));
      if (matches.length > 1) {
        throw new ArgumentError("ambiguous option: " + arg + " could match " + matches.join(", "), generateUsage);
      }
      const option = flag === "-h" ? "--help" : matches[0];
      if (!option) {
        extras.push(arg);
        continue;
      }
      const attached = equals < 0 ? undefined : arg.slice(equals + 1);
      if (option === "--help") {
        if (attached === undefined) return { help: generateHelp };
        throw new ArgumentError("argument -h/--help: ignored explicit argument " + repr(attached), generateUsage);
      }
      const value = attached ?? rest[++index];
      if (value === undefined || (attached === undefined && value.startsWith("-") &&
          value !== "-" && !/^-(?:\d+|\d*\.\d+)$/.test(value))) {
        throw new ArgumentError("argument " + option + ": expected one argument", generateUsage);
      }
      if (option === "--fault") {
        if (!(MODES as readonly string[]).includes(value)) {
          throw new ArgumentError("argument --fault: invalid choice: " + repr(value) +
            " (choose from " + MODES.map(mode => repr(mode)).join(", ") + ")", generateUsage);
        }
        faults.push(value);
      } else {
        values.set(option, value);
      }
    }
  }
  const missing = [...(config === undefined ? ["config"] : []),
    ...["--scenario", "--out"].filter(option => !values.has(option))];
  if (missing.length) {
    throw new ArgumentError("the following arguments are required: " + missing.join(", "), generateUsage);
  }
  if (extras.length) throw new ArgumentError("unrecognized arguments: " + extras.join(" "), usage);
  return { config: config!, scenario: values.get("--scenario")!, vehicle: values.get("--vehicle"),
    out: values.get("--out")!, faults };
}

const ioErrors: Record<string, readonly [number, string]> = {
  ENOENT: [2, "No such file or directory"],
  EACCES: [13, "Permission denied"],
  EPERM: [13, "Permission denied"],
  EEXIST: [17, "File exists"],
  ENOTDIR: [20, "Not a directory"],
  EISDIR: [21, "Is a directory"],
  EINVAL: [22, "Invalid argument"],
  EMFILE: [24, "Too many open files"],
  ENOSPC: [28, "No space left on device"],
  EROFS: [30, "Read-only file system"],
  ENAMETOOLONG: [36, "File name too long"],
};

function pythonPath(path: string): string {
  if (sep === "\\") path = path.replaceAll("/", "\\");
  const parts = path.split(sep).filter(part => part && part !== ".");
  const root = path.startsWith(sep.repeat(2)) && (sep === "\\" || !path.startsWith("///"))
    ? sep.repeat(2) : path.startsWith(sep) ? sep : "";
  const normalized = root + parts.join(sep);
  return sep === "\\" && /^[A-Za-z]:[\\/]+$/.test(path) ? path.slice(0, 3) : normalized || ".";
}

function ioMessage(error: NodeJS.ErrnoException & { path?: string }): string {
  let code = error.code!;
  if (sep === "\\" && code === "EISDIR" && error.syscall === "open") code = "EACCES";
  const details = ioErrors[code];
  if (!details || !error.path) return error.message;
  return "[Errno " + details[0] + "] " + details[1] + ": " + repr(pythonPath(error.path));
}

export function main(argv: readonly string[] = process.argv.slice(2)): number {
  try {
    const args = parseArgs(argv);
    if (args.help !== undefined) {
      process.stdout.write(args.help + "\n");
      return 0;
    }
    const config = load(pythonPath(args.config));
    const points = generate(config, args.scenario, args.vehicle);
    writeExports(pythonPath(args.out), config, args.scenario, applyFaults(points, args.faults), args.faults);
    return 0;
  } catch (error) {
    if (error instanceof ArgumentError) {
      process.stderr.write(error.commandUsage + "\ngps_sim: error: " + error.message + "\n");
    } else if (error instanceof ConfigError) {
      process.stderr.write("gps_sim: " + error.message + "\n");
    } else if (error instanceof Error && "code" in error && typeof error.code === "string" &&
        ("errno" in error || error.code === "ERR_INVALID_ARG_VALUE")) {
      process.stderr.write("gps_sim: " + ioMessage(error as NodeJS.ErrnoException) + "\n");
    } else {
      throw error;
    }
    return 2;
  }
}

if (import.meta.main) process.exitCode = main();
