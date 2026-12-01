"""Command-line entry point for the GPS trace simulator."""

import argparse
import sys
from pathlib import Path

from .config import ConfigError, load
from .export import write_exports
from .faults import MODES, apply_faults
from .trace import generate


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="gps_sim", description="Generate GPS traces")
    commands = parser.add_subparsers(dest="command", required=True)
    command = commands.add_parser("generate", help="Write JSON and CSV traces and a geofence event log")
    command.add_argument("config", type=Path)
    command.add_argument("--scenario", required=True)
    command.add_argument("--vehicle")
    command.add_argument("--fault", action="append", choices=MODES, default=[],
                         help="Apply a fault after generation, in flag order (repeatable)")
    command.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        config = load(args.config)
        points = generate(config, args.scenario, args.vehicle)
        if args.fault:
            points = apply_faults(points, args.fault)
        write_exports(args.out, config, args.scenario, points, faults=args.fault)
    except (ConfigError, OSError) as error:
        print(f"gps_sim: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
