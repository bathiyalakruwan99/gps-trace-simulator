"""Write stable trace and geofence event exports."""

import csv
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

from .config import Config, ConfigError
from .geofence import detect_events, fences_for
from .trace import Point

CSV_COLUMNS = ("vehicle_id", "seq", "timestamp", "lat", "lon")


def _timestamp(value: datetime) -> str:
    utc = value.astimezone(UTC)
    timespec = "milliseconds" if utc.microsecond else "seconds"
    return utc.isoformat(timespec=timespec).removesuffix("+00:00") + "Z"


def _point_row(point: Point) -> dict[str, str | int | float]:
    return {
        "vehicle_id": point["vehicle_id"],
        "seq": point["seq"],
        "timestamp": _timestamp(point["timestamp"]),
        "lat": round(point["lat"], 6),
        "lon": round(point["lon"], 6),
    }


def _write_json(path: Path, payload: dict[str, object]) -> None:
    with path.open("w", encoding="utf-8", newline="\n") as output:
        json.dump(payload, output, sort_keys=True, indent=2)
        output.write("\n")


def write_exports(out_dir: Path, config: Config, scenario_id: str, points: list[Point]) -> None:
    """Write the JSON and CSV traces and the <scenario>.events.json log."""
    if any(character in scenario_id for character in "/\\:\0"):
        raise ConfigError(f"Scenario id {scenario_id!r} cannot be used as a filename")
    canonical = json.dumps(config, sort_keys=True, separators=(",", ":"))
    config_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    rows = [_point_row(point) for point in points]
    fences = fences_for(config)
    events = [{**event, **_point_row(event)} for event in detect_events(points, fences)]
    out_dir.mkdir(parents=True, exist_ok=True)
    _write_json(out_dir / f"{scenario_id}.json", {
        "config_hash": config_hash,
        "seed": config["seed"],
        "scenario": scenario_id,
        "points": rows,
    })
    _write_json(out_dir / f"{scenario_id}.events.json", {
        "config_hash": config_hash,
        "scenario": scenario_id,
        "fences": fences,
        "events": events,
    })
    with (out_dir / f"{scenario_id}.csv").open("w", encoding="utf-8", newline="\n") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(CSV_COLUMNS)
        for row in rows:
            writer.writerow((
                row["vehicle_id"], row["seq"], row["timestamp"],
                f"{row['lat']:.6f}", f"{row['lon']:.6f}",
            ))
