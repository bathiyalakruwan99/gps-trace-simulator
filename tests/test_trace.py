from datetime import UTC, datetime

import pytest

from gps_sim.config import load, validate
from gps_sim.geo import haversine_m
from gps_sim.trace import Point, generate

SAMPLE = "samples/scenarios.json"


def coordinates(point: Point) -> tuple[float, float]:
    return point["lat"], point["lon"]


def test_normal_trace_waypoints_and_time() -> None:
    config = load(SAMPLE)
    points = generate(config, "normal")
    assert len(points) == 82
    assert [point["seq"] for point in points] == list(range(len(points)))
    assert {point["vehicle_id"] for point in points} == {"VAN-1"}
    assert points[0]["timestamp"] == datetime(2026, 1, 1, tzinfo=UTC)
    positions = [coordinates(point) for point in points]
    waypoints = [tuple(position) for position in config["locations"].values()]
    assert positions[0] == waypoints[0]
    assert positions[-1] == waypoints[-1]
    assert [position for position in positions if position in waypoints] == waypoints

    for previous, current in zip(points, points[1:]):
        duration = (current["timestamp"] - previous["timestamp"]).total_seconds()
        distance = haversine_m(coordinates(previous), coordinates(current))
        assert duration > 0
        if coordinates(current) in waypoints:
            assert duration < 5
            assert duration == pytest.approx(distance / (30 / 3.6), abs=0.00001)
        else:
            assert duration == pytest.approx(5)
            assert distance == pytest.approx(41.67, abs=0.5)


def test_zero_length_leg_adds_no_point() -> None:
    config = load(SAMPLE)
    config["scenarios"] = [
        {"id": "zero-length", "waypoints": ["A", "A", "B"]},
        {"id": "one-leg", "waypoints": ["A", "B"]},
    ]
    validate(config)
    assert generate(config, "zero-length") == generate(config, "one-leg")


def test_explicit_vehicle_selection() -> None:
    config = load(SAMPLE)
    config["vehicles"].append({"id": "VAN-2", "speed_kmh": 60, "interval_s": 5})
    points = generate(config, "normal", "VAN-2")
    assert {point["vehicle_id"] for point in points} == {"VAN-2"}
    assert len(points) < len(generate(config, "normal"))
