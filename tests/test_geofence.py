import json
import subprocess
import sys
from pathlib import Path

import pytest

from gps_sim.__main__ import main
from gps_sim.config import ConfigError, load, validate
from gps_sim.geo import haversine_m
from gps_sim.geofence import detect_events, fences_for
from gps_sim.trace import Point, generate

SAMPLE = Path("samples/scenarios.json")


@pytest.mark.parametrize(
    ("scenario", "expected"),
    [
        ("normal", [("enter", "A", 0), ("exit", "A", 3), ("enter", "B", 25),
                    ("exit", "B", 30), ("enter", "C", 52), ("exit", "C", 57), ("enter", "D", 79)]),
        ("skipped", [("enter", "A", 0), ("exit", "A", 3), ("enter", "C", 36),
                     ("exit", "C", 41), ("enter", "D", 63)]),
        ("repeated", [("enter", "A", 0), ("exit", "A", 3), ("enter", "B", 25),
                      ("exit", "B", 30), ("enter", "C", 52), ("exit", "C", 57),
                      ("enter", "B", 79), ("exit", "B", 84), ("enter", "D", 117)]),
        ("out-of-order", [("enter", "A", 0), ("exit", "A", 3), ("enter", "C", 36),
                          ("exit", "C", 41), ("enter", "B", 63), ("exit", "B", 68), ("enter", "D", 101)]),
        ("return", [("enter", "A", 0), ("exit", "A", 3), ("enter", "B", 25),
                    ("exit", "B", 30), ("enter", "C", 52), ("exit", "C", 57), ("enter", "A", 90)]),
    ],
)
def test_sample_events(scenario: str, expected: list[tuple[str, str, int]]) -> None:
    config = load(SAMPLE)
    events = detect_events(generate(config, scenario), fences_for(config))
    assert [(event["type"], event["fence_id"], event["seq"]) for event in events] == expected
    assert [event for event in events if event.get("reason") == "initial_inside"] == events[:1]
    assert [event for event in events if event.get("open") is True] == events[-1:]


def test_boundary_initial_inside_and_exit() -> None:
    config = validate({
        "seed": 1,
        "start_time": "2026-01-01T00:00:00Z",
        "locations": {"edge": [0, 0.001], "outside": [0, 0.002]},
        "vehicles": [{"id": "van", "speed_kmh": 30, "interval_s": 60}],
        "scenarios": [{"id": "edge", "waypoints": ["edge", "outside"]}],
        "geofences": [{"id": "circle", "center": [0, 0], "radius_m": haversine_m([0, 0], [0, 0.001])}],
    })
    enter, exit_event = detect_events(generate(config, "edge"), fences_for(config))
    assert (enter["type"], enter["seq"], enter["reason"], enter["distance_m"]) == ("enter", 0, "initial_inside", 111.2)
    assert (exit_event["type"], exit_event["seq"], exit_event["distance_m"]) == ("exit", 1, 222.4)
    assert not enter.get("open")


def test_sparse_trace_exports_only_a_possible_crossing(tmp_path: Path) -> None:
    config = load(SAMPLE)
    config["vehicles"][0]["interval_s"] = 300
    config["geofences"] = [{"id": "midway", "center": [0, 0.005], "radius_m": 100}]
    source = tmp_path / "sparse.json"
    source.write_text(json.dumps(config), encoding="utf-8")
    assert main(["generate", str(source), "--scenario", "normal", "--out", str(tmp_path)]) == 0
    payload = json.loads((tmp_path / "normal.events.json").read_bytes())
    trace = json.loads((tmp_path / "normal.json").read_bytes())
    assert payload["fences"] == config["geofences"]
    assert payload["events"] == [{
        **trace["points"][1], "fence_id": "midway", "type": "possible_missed_crossing",
        "previous_seq": 0, "distance_m": 0.0,
    }]


def test_state_is_independent_for_interleaved_vehicles() -> None:
    config = load(SAMPLE)
    points = generate(config, "normal")
    second_start = Point(**{**points[0], "vehicle_id": "VAN-2"})
    events = detect_events([points[0], second_start, *points[1:4]], fences_for(config))
    assert [(event["vehicle_id"], event["type"], event.get("open")) for event in events] == [
        ("VAN-1", "enter", None), ("VAN-2", "enter", True), ("VAN-1", "exit", None),
    ]


@pytest.mark.parametrize("explicit", [False, True])
@pytest.mark.parametrize("radius", [0, -1, float("inf"), True])
def test_invalid_radius(radius: float, explicit: bool) -> None:
    data = load(SAMPLE)
    if explicit:
        data["geofences"] = [{"id": "bad", "center": [0, 0], "radius_m": radius}]
    else:
        data["geofence_radius_m"] = radius
    with pytest.raises(ConfigError, match="radius_m"):
        validate(data)


@pytest.mark.parametrize("center", [[91, 0], [0, -181]])
def test_invalid_fence_center_exits_with_code_two(tmp_path: Path, center: list[float]) -> None:
    config = load(SAMPLE)
    config["geofences"] = [{"id": "bad", "center": center, "radius_m": 100}]
    source = tmp_path / "invalid.json"
    source.write_text(json.dumps(config), encoding="utf-8")
    with pytest.raises(ConfigError, match="center"):
        load(source)
    out = tmp_path / "out"
    assert main(["generate", str(source), "--scenario", "normal", "--out", str(out)]) == 2
    assert not out.exists()


def test_events_file_is_byte_identical_on_two_cli_runs(tmp_path: Path) -> None:
    command = [sys.executable, "-B", "-m", "gps_sim", "generate", str(SAMPLE),
               "--scenario", "normal", "--out", str(tmp_path)]
    path = tmp_path / "normal.events.json"
    subprocess.run(command, check=True)
    original = path.read_bytes()
    subprocess.run(command, check=True)
    assert path.read_bytes() == original
    assert b"\r" not in original and original.endswith(b"\n")

    payload = json.loads(original)
    trace = json.loads((tmp_path / "normal.json").read_bytes())
    assert payload["scenario"] == "normal"
    assert payload["config_hash"] == trace["config_hash"]
    for event in payload["events"]:
        point = trace["points"][event["seq"]]
        assert {key: event[key] for key in point} == point
