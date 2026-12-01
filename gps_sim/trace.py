"""Generate traces at fixed step distances along waypoint legs."""

from datetime import datetime, timedelta
from random import Random
from typing import TypedDict

from .config import Config, ConfigError, parse_start_time, select
from .geo import haversine_m, interpolate


class Point(TypedDict):
    vehicle_id: str
    seq: int
    timestamp: datetime
    lat: float
    lon: float


def generate(config: Config, scenario_id: str, vehicle_id: str | None = None) -> list[Point]:
    """Generate a trace, including each leg endpoint at its actual arrival time.

    The final step on a leg can be shorter than the regular interval, so sample
    times need not fall on multiples of that interval from the trip start.
    """
    scenario = select(config["scenarios"], scenario_id, "scenario")
    vehicles = config["vehicles"]
    vehicle = vehicles[0] if vehicle_id is None else select(vehicles, vehicle_id, "vehicle")
    waypoints = [config["locations"][name] for name in scenario["waypoints"]]
    start_time = parse_start_time(config["start_time"])
    speed = vehicle["speed_kmh"] / 3.6
    interval = vehicle["interval_s"]
    step_distance = speed * interval
    if step_distance == 0:
        raise ConfigError("speed_kmh and interval_s give a step distance too small to represent")

    # Jitter defaults to zero. Reserve a local generator without drawing from it.
    _rng = Random(config["seed"])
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

    append(start_time, *waypoints[0])
    elapsed = 0.0
    for a, b in zip(waypoints, waypoints[1:]):
        distance = haversine_m(a, b)
        if distance == 0:
            continue
        try:
            arrival_elapsed = elapsed + distance / speed
            arrival = start_time + timedelta(seconds=arrival_elapsed)
            step = 1
            while step * step_distance < distance:
                timestamp = start_time + timedelta(seconds=elapsed + step * interval)
                if timestamp >= arrival:
                    break  # The endpoint takes this timestamp at datetime precision.
                append(timestamp, *interpolate(a, b, step * step_distance / distance))
                step += 1
        except OverflowError as error:
            raise ConfigError("Route duration exceeds the supported timestamp range") from error
        append(arrival, *b)
        elapsed = arrival_elapsed
    return points
