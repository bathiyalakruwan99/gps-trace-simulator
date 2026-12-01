from datetime import UTC, datetime, timedelta
from math import cos, hypot, radians

import pytest

from gps_sim.config import ConfigError, load, validate
from gps_sim.geo import EARTH_RADIUS_M
from gps_sim.geofence import detect_events, fences_for
from gps_sim.trace import Point, generate

SAMPLE = "samples/scenarios.json"


def coordinates(point: Point) -> tuple[float, float]:
    return point["lat"], point["lon"]


def test_stationary_samples_and_fence() -> None:
    config = load(SAMPLE)
    points = generate(config, "stationary")
    arrival_at_c = next(
        point for point in generate(config, "normal")
        if coordinates(point) == tuple(config["locations"]["C"])
    )
    assert len(points) == arrival_at_c["seq"] + 1 + 6
    at_b = [point for point in points if coordinates(point) == tuple(config["locations"]["B"])]
    assert len(at_b) == 7  # Arrival plus six dwell samples.
    assert [point["timestamp"] - at_b[0]["timestamp"] for point in at_b] == [
        timedelta(seconds=5 * step) for step in range(7)
    ]
    assert points[-1]["timestamp"] == arrival_at_c["timestamp"] + timedelta(seconds=30)
    events = detect_events(points, fences_for(config))
    assert [event["type"] for event in events if event["fence_id"] == "B"] == ["enter", "exit"]


def test_deviation_midpoint_and_fence() -> None:
    config = load(SAMPLE)
    points = generate(config, "deviation")
    a, b = (config["locations"][name] for name in ("A", "B"))
    assert coordinates(points[0]) == tuple(a)
    assert coordinates(points[-1]) == tuple(b)

    lon_scale = EARTH_RADIUS_M * cos(radians((a[0] + b[0]) / 2))
    dx = radians(b[1] - a[1]) * lon_scale
    dy = radians(b[0] - a[0]) * EARTH_RADIUS_M
    signed_offsets = []
    for point in points:
        x = radians(point["lon"] - a[1]) * lon_scale
        y = radians(point["lat"] - a[0]) * EARTH_RADIUS_M
        signed_offsets.append((dx * y - dy * x) / hypot(dx, dy))
    assert max(signed_offsets) == pytest.approx(300, abs=5)
    assert min(signed_offsets) == pytest.approx(0, abs=1e-6)
    events = detect_events(points, fences_for(config))
    assert [(event["type"], event.get("open")) for event in events if event["fence_id"] == "B"] == [
        ("enter", True),
    ]


def test_two_vans_have_independent_traces_and_events() -> None:
    config = load(SAMPLE)
    points = generate(config, "two-vans")
    assert {point["vehicle_id"] for point in points} == {"VAN-1", "VAN-2"}
    ordering = [(p["timestamp"], p["vehicle_id"], p["seq"]) for p in points]
    assert ordering == sorted(ordering)

    arrivals = {}
    for vehicle in ("VAN-1", "VAN-2"):
        trace = [point for point in points if point["vehicle_id"] == vehicle]
        assert trace == generate(config, "two-vans", vehicle)
        assert [point["seq"] for point in trace] == list(range(len(trace)))
        assert all(a["timestamp"] < b["timestamp"] for a, b in zip(trace, trace[1:]))
        assert coordinates(trace[-1]) == tuple(config["locations"]["C"])
        arrivals[vehicle] = trace[-1]["timestamp"]
    assert arrivals["VAN-2"] < arrivals["VAN-1"]

    events = detect_events(points, fences_for(config))
    for name in ("A", "B", "C"):
        enters = [e["vehicle_id"] for e in events if e["type"] == "enter" and e["fence_id"] == name]
        assert sorted(enters) == ["VAN-1", "VAN-2"]


def test_normal_legacy_trace() -> None:
    points = generate(load(SAMPLE), "normal")
    assert len(points) == 82
    assert points[0] == Point(
        vehicle_id="VAN-1", seq=0, timestamp=datetime(2026, 1, 1, tzinfo=UTC), lat=0, lon=0,
    )
    assert points[-1] == Point(
        vehicle_id="VAN-1", seq=81, timestamp=datetime(2026, 1, 1, 0, 6, 40, 302287, tzinfo=UTC),
        lat=0.01, lon=0.02,
    )
    assert all(a["timestamp"] < b["timestamp"] for a, b in zip(points, points[1:]))


@pytest.mark.parametrize(("field", "value", "message"), [
    ("waypoints", ["A", {"at": "B", "dwell_s": -1}], "dwell_s"),
    ("waypoints", ["A", {"at": "missing", "dwell_s": 5}], "unknown waypoint"),
    ("vehicles", [], "nonempty list"),
    ("vehicles", ["VAN-1", "VAN-1"], "duplicate vehicle"),
    ("vehicles", ["missing"], "unknown vehicle"),
    ("deviation", {"leg": 3, "offset_m": 300}, "leg index"),
    ("deviation", {"leg": 0, "offset_m": float("inf")}, "offset_m"),
])
def test_invalid_scenario_options(field: str, value: object, message: str) -> None:
    config = load(SAMPLE)
    config["scenarios"][0][field] = value
    with pytest.raises(ConfigError, match=message):
        validate(config)
