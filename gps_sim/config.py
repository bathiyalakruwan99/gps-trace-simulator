"""Read and validate simulator configuration.

Geofence centres use [lat, lon] within the same bounds as locations. Shared
and explicit radii must be positive finite numbers. An explicit fence list
requires unique, nonempty IDs and may be empty to disable all fences.
"""

import json
from datetime import UTC, datetime
from math import isfinite
from pathlib import Path
from typing import NotRequired, TypedDict, TypeVar, cast


class ConfigError(ValueError):
    """The configuration or a requested ID is invalid."""


class Vehicle(TypedDict):
    id: str
    speed_kmh: float
    interval_s: float


class DwellWaypoint(TypedDict):
    at: str
    dwell_s: float


class Deviation(TypedDict):
    leg: int
    offset_m: float


class Scenario(TypedDict):
    id: str
    waypoints: list[str | DwellWaypoint]
    vehicles: NotRequired[list[str]]
    deviation: NotRequired[Deviation]


class Fence(TypedDict):
    id: str
    center: list[float]
    radius_m: float


class Config(TypedDict):
    seed: int
    start_time: str
    locations: dict[str, list[float]]
    vehicles: list[Vehicle]
    scenarios: list[Scenario]
    geofence_radius_m: NotRequired[float]
    geofences: NotRequired[list[Fence]]
    jitter_m: NotRequired[float]


def parse_start_time(value: object) -> datetime:
    if isinstance(value, str):
        try:
            timestamp = datetime.fromisoformat(value)
            if timestamp.tzinfo is not None:
                return timestamp.astimezone(UTC)
        except (ValueError, OverflowError):
            pass
    raise ConfigError("start_time must be an ISO 8601 timestamp with a time zone")


def _finite_number(value: object) -> bool:
    if type(value) not in (int, float):
        return False
    try:
        return isfinite(value)
    except OverflowError:
        return False


def _validate_coordinates(coordinates: object, label: str) -> None:
    if not isinstance(coordinates, list) or len(coordinates) != 2:
        raise ConfigError(f"{label} must be a [lat, lon] pair")
    lat, lon = coordinates
    if not _finite_number(lat) or not -90 <= lat <= 90:
        raise ConfigError(f"{label} lat must be in [-90, 90]")
    if not _finite_number(lon) or not -180 <= lon <= 180:
        raise ConfigError(f"{label} lon must be in [-180, 180]")


def _validate_positive(value: object, label: str) -> None:
    if not _finite_number(value) or cast(float, value) <= 0:
        raise ConfigError(f"{label} must be positive and finite")


def _entries(value: object, kind: str) -> list[dict[str, object]]:
    if not isinstance(value, list) or not value:
        raise ConfigError(f"Expected at least one {kind}")
    ids = set()
    for entry in value:
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str):
            raise ConfigError(f"Each {kind} must have a string id")
        entry_id = entry["id"]
        if not entry_id or entry_id in ids:
            raise ConfigError(f"Invalid or duplicate {kind} id {entry_id!r}")
        ids.add(entry_id)
    return value


def validate(data: object) -> Config:
    """Validate the decoded config and preserve its contents for hashing."""
    if not isinstance(data, dict):
        raise ConfigError("Configuration must be a JSON object")
    if type(data.get("seed")) is not int:
        raise ConfigError("seed must be an integer")
    parse_start_time(data.get("start_time"))
    locations = data.get("locations")
    if not isinstance(locations, dict):
        raise ConfigError("locations must be an object of [lat, lon] pairs")
    for name, coordinates in locations.items():
        _validate_coordinates(coordinates, f"Location {name!r}")

    if "geofence_radius_m" in data:
        _validate_positive(data["geofence_radius_m"], "geofence_radius_m")
    if "geofences" in data:
        fences = data["geofences"]
        if not isinstance(fences, list):
            raise ConfigError("geofences must be a list")
        if fences:
            for fence in _entries(fences, "geofence"):
                label = f"Geofence {fence['id']!r}"
                _validate_coordinates(fence.get("center"), f"{label} center")
                _validate_positive(fence.get("radius_m"), f"{label} radius_m")

    vehicles = _entries(data.get("vehicles"), "vehicle")
    vehicle_ids = {vehicle["id"] for vehicle in vehicles}
    for vehicle in vehicles:
        for field in ("speed_kmh", "interval_s"):
            value = vehicle.get(field)
            if not _finite_number(value) or cast(float, value) <= 0:
                raise ConfigError(f"Vehicle {vehicle['id']!r} {field} must be positive")

    for scenario in _entries(data.get("scenarios"), "scenario"):
        label = f"Scenario {scenario['id']!r}"
        waypoints = scenario.get("waypoints")
        if not isinstance(waypoints, list) or len(waypoints) < 2:
            raise ConfigError(f"{label} needs at least 2 waypoints")
        for waypoint in waypoints:
            name = waypoint
            if isinstance(waypoint, dict):
                name = waypoint.get("at")
                dwell = waypoint.get("dwell_s")
                if not _finite_number(dwell) or dwell < 0:
                    raise ConfigError(f"{label} dwell_s must be nonnegative and finite")
            if not isinstance(name, str) or name not in locations:
                raise ConfigError(f"{label}: unknown waypoint {name!r}")
        if "vehicles" in scenario:
            selected = scenario["vehicles"]
            if not isinstance(selected, list) or not selected:
                raise ConfigError(f"{label} vehicles must be a nonempty list")
            seen = set()
            for vehicle_id in selected:
                if not isinstance(vehicle_id, str) or vehicle_id not in vehicle_ids:
                    raise ConfigError(f"{label}: unknown vehicle {vehicle_id!r}")
                if vehicle_id in seen:
                    raise ConfigError(f"{label}: duplicate vehicle {vehicle_id!r}")
                seen.add(vehicle_id)
        if "deviation" in scenario:
            deviation = scenario["deviation"]
            if not isinstance(deviation, dict):
                raise ConfigError(f"{label} deviation must be an object")
            leg = deviation.get("leg")
            if type(leg) is not int or not 0 <= leg < len(waypoints) - 1:
                raise ConfigError(f"{label} deviation leg must be a valid zero-based leg index")
            if not _finite_number(deviation.get("offset_m")):
                raise ConfigError(f"{label} deviation offset_m must be finite")
    return cast(Config, data)


def load(path: str | Path) -> Config:
    """Load a JSON config from disk."""
    try:
        with Path(path).open(encoding="utf-8") as source:
            data = json.load(source)
    except ValueError as error:
        raise ConfigError(f"Invalid JSON in {path}: {error}") from error
    return validate(data)


Entry = TypeVar("Entry", Vehicle, Scenario)


def select(entries: list[Entry], entry_id: str, kind: str) -> Entry:
    for entry in entries:
        if entry["id"] == entry_id:
            return entry
    raise ConfigError(f"Unknown {kind} {entry_id!r}")
