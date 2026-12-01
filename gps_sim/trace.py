"""Generate traces at fixed step distances along waypoint legs."""

from datetime import datetime, timedelta
from math import cos, degrees, hypot, inf, nextafter, radians, remainder
from typing import TypedDict

from .config import Config, ConfigError, Scenario, Vehicle, parse_start_time, select
from .geo import EARTH_RADIUS_M, haversine_m, interpolate


class Point(TypedDict):
    vehicle_id: str
    seq: int
    timestamp: datetime
    lat: float
    lon: float


def generate(config: Config, scenario_id: str, vehicle_id: str | None = None) -> list[Point]:
    """Generate the selected vehicles' traces in timestamp, vehicle and sequence order."""
    scenario = select(config["scenarios"], scenario_id, "scenario")
    vehicles = config["vehicles"]
    if vehicle_id is not None:
        return _generate_vehicle(config, scenario, select(vehicles, vehicle_id, "vehicle"))
    if "vehicles" not in scenario:
        return _generate_vehicle(config, scenario, vehicles[0])
    return sorted(
        (point for entry_id in scenario["vehicles"]
         for point in _generate_vehicle(config, scenario, select(vehicles, entry_id, "vehicle"))),
        key=lambda point: (point["timestamp"], point["vehicle_id"], point["seq"]),
    )


def _shifted_midpoint(a: list[float], b: list[float], offset_m: float) -> tuple[float, float]:
    """Offset a leg midpoint along its left normal in a local equirectangular projection."""
    lat = (a[0] + b[0]) / 2
    delta_lon = remainder(b[1] - a[1], 360)
    lon = a[1] + delta_lon / 2
    lon_scale = EARTH_RADIUS_M * cos(radians(lat))
    east = radians(delta_lon) * lon_scale
    north = radians(b[0] - a[0]) * EARTH_RADIUS_M
    length = hypot(east, north)
    if length == 0 or abs(lat) == 90:
        raise ConfigError("Cannot deviate a zero-length leg")
    left_north = east / length
    lat += degrees(offset_m * left_north / EARTH_RADIUS_M)
    left_east = -north / length
    lon += degrees(offset_m * left_east / lon_scale)
    if not -90 <= lat <= 90 or not -inf < lon < inf:
        raise ConfigError("Deviation midpoint is outside the supported coordinate range")
    return lat, remainder(lon, 360)


def _generate_vehicle(config: Config, scenario: Scenario, vehicle: Vehicle) -> list[Point]:
    waypoints = [
        (config["locations"][waypoint], 0) if isinstance(waypoint, str)
        else (config["locations"][waypoint["at"]], waypoint["dwell_s"])
        for waypoint in scenario["waypoints"]
    ]
    deviation = scenario.get("deviation")
    start_time = parse_start_time(config["start_time"])
    speed = vehicle["speed_kmh"] / 3.6
    interval = vehicle["interval_s"]
    step_distance = speed * interval
    if step_distance == 0:
        raise ConfigError("speed_kmh and interval_s give a step distance too small to represent")

    points: list[Point] = []

    def append(timestamp: datetime, lat: float, lon: float) -> None:
        if points and timestamp <= points[-1]["timestamp"]:
            raise ConfigError("Sample times are too close to represent at microsecond precision")
        points.append({
            "vehicle_id": vehicle["id"],
            "seq": len(points),
            "timestamp": timestamp,
            "lat": lat,
            "lon": lon,
        })

    elapsed = 0.0

    def travel(a: list[float] | tuple[float, float], b: list[float] | tuple[float, float],
               *, wrap_longitude: bool = False) -> None:
        nonlocal elapsed
        distance = haversine_m(a, b)
        if distance == 0:
            return
        arrival_elapsed = elapsed + distance / speed
        arrival = start_time + timedelta(seconds=arrival_elapsed)
        interpolation_end = (b[0], a[1] + remainder(b[1] - a[1], 360)) if wrap_longitude else b
        step = 1
        while step * step_distance < distance:
            timestamp = start_time + timedelta(seconds=elapsed + step * interval)
            if timestamp >= arrival:
                break  # The endpoint takes this timestamp at datetime precision.
            lat, lon = interpolate(a, interpolation_end, step * step_distance / distance)
            append(timestamp, lat, remainder(lon, 360) if wrap_longitude else lon)
            step += 1
        append(arrival, *b)
        elapsed = arrival_elapsed

    def dwell_at(position: list[float], duration: float) -> None:
        nonlocal elapsed
        if not duration:
            return
        departure = elapsed + duration
        # Raise OverflowError before emitting any dwell samples if departure is out of range.
        _ = start_time + timedelta(seconds=departure)
        # Allow a step that rounds to one representable float above the duration.
        dwell_limit_seconds = nextafter(duration, inf)
        step = 1
        while step * interval <= dwell_limit_seconds:
            sample_elapsed = elapsed + min(step * interval, duration)
            append(start_time + timedelta(seconds=sample_elapsed), *position)
            step += 1
        elapsed = departure

    first, duration = waypoints[0]
    append(start_time, *first)
    try:
        dwell_at(first, duration)
        for leg, ((a, _), (b, duration)) in enumerate(zip(waypoints, waypoints[1:])):
            if deviation is not None and leg == deviation["leg"]:
                midpoint = _shifted_midpoint(a, b, deviation["offset_m"])
                travel(a, midpoint, wrap_longitude=True)
                travel(midpoint, b, wrap_longitude=True)
            else:
                travel(a, b)
            dwell_at(b, duration)
    except OverflowError as error:
        raise ConfigError("Route duration exceeds the supported timestamp range") from error
    return points
