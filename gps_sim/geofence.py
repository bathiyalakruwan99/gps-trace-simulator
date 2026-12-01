"""Evaluate circular geofences against sampled GPS points.

By default each location has a fence with the configured shared radius (100 m
when omitted). An explicit geofences list replaces those defaults. A sample
is inside when its haversine distance is at or below the fence radius.

An inside first sample emits an enter with reason "initial_inside". Later
enters and exits require a change of state for that vehicle and fence. An enter
that remains active at the end carries open=True, and no exit is generated.

For consecutive outside samples, a straight segment that reaches the radius
in a local equirectangular projection around the fence centre produces only a
possible_missed_crossing. Its distance is the projected closest approach and
its sample fields describe the second point, with previous_seq holding the
first point's sequence number.

Events are ordered by time, sequence number, fence ID, and event type.
"""

from collections.abc import Sequence
from math import cos, hypot, radians, remainder
from typing import Literal, NotRequired

from .config import Config, Fence
from .geo import EARTH_RADIUS_M, haversine_m
from .trace import Point


class Event(Point):
    fence_id: str
    type: Literal["enter", "exit", "possible_missed_crossing"]
    distance_m: float
    reason: NotRequired[Literal["initial_inside"]]
    previous_seq: NotRequired[int]
    open: NotRequired[bool]


def fences_for(config: Config) -> list[Fence]:
    """Resolve the fence definitions in ID order."""
    if "geofences" in config:
        return sorted(config["geofences"], key=lambda fence: fence["id"])
    radius = config.get("geofence_radius_m", 100)
    return [
        Fence(id=name, center=center, radius_m=radius)
        for name, center in sorted(config["locations"].items())
    ]


def _closest_approach(a: Point, b: Point, center: list[float]) -> float:
    lat, lon = center
    delta_lon = remainder(b["lon"] - a["lon"], 360)
    # Place both endpoints on the longitude branch centred on the fence.
    mid_lon = remainder(a["lon"] - lon + delta_lon / 2, 360)
    lon_scale = EARTH_RADIUS_M * cos(radians(lat))
    x = lon_scale * radians(mid_lon - delta_lon / 2)
    y = EARTH_RADIUS_M * radians(a["lat"] - lat)
    dx = lon_scale * radians(delta_lon)
    dy = EARTH_RADIUS_M * radians(b["lat"] - a["lat"])
    length_squared = dx * dx + dy * dy
    if length_squared == 0:
        return hypot(x, y)
    dot_product = x * dx + y * dy
    unclamped_fraction = -dot_product / length_squared
    clamped_fraction = max(0.0, min(1.0, unclamped_fraction))
    return hypot(x + clamped_fraction * dx, y + clamped_fraction * dy)


def detect_events(points: Sequence[Point], fences: Sequence[Fence]) -> list[Event]:
    """Detect events from samples supplied in trace order for each vehicle."""
    events: list[Event] = []
    active: dict[tuple[str, str], Event] = {}
    previous: dict[str, Point] = {}
    for point in points:
        vehicle = point["vehicle_id"]
        prior = previous.get(vehicle)
        for fence in fences:
            fence_id = fence["id"]
            key = (vehicle, fence_id)
            distance = haversine_m(fence["center"], (point["lat"], point["lon"]))
            if distance <= fence["radius_m"]:
                if key not in active:
                    event = Event(**point, fence_id=fence_id, type="enter", distance_m=round(distance, 1))
                    if prior is None:
                        event["reason"] = "initial_inside"
                    active[key] = event
                    events.append(event)
            elif key in active:
                del active[key]
                events.append(Event(**point, fence_id=fence_id, type="exit", distance_m=round(distance, 1)))
            elif prior is not None:
                closest = _closest_approach(prior, point, fence["center"])
                if closest <= fence["radius_m"]:
                    events.append(Event(
                        **point, fence_id=fence_id, type="possible_missed_crossing",
                        distance_m=round(closest, 1), previous_seq=prior["seq"],
                    ))
        previous[vehicle] = point

    for event in active.values():
        event["open"] = True
    return sorted(events, key=lambda event: (event["timestamp"], event["seq"], event["fence_id"], event["type"]))
