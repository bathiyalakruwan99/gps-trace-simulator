import json
from pathlib import Path

import pytest

from gps_sim.__main__ import main
from gps_sim.config import load
from gps_sim.faults import apply_faults
from gps_sim.trace import generate

SAMPLE = "samples/scenarios.json"


@pytest.mark.parametrize(("mode", "positions", "timestamp_sources"), [
    ("duplicate_timestamps", range(82), {i: i - 1 for i in range(9, 82, 10)}),
    ("out_of_order_timestamps", range(82), {
        9: 10, 10: 9, 29: 30, 30: 29, 49: 50, 50: 49, 69: 70, 70: 69,
    }),
    ("drop_points", [i for i in range(82) if (i + 1) % 5], {}),
])
def test_fault_changes_only_expected_points(
    mode: str, positions: list[int] | range, timestamp_sources: dict[int, int],
) -> None:
    normal = generate(load(SAMPLE), "normal")
    original = [point.copy() for point in normal]
    actual = apply_faults(normal, [mode])
    expected = [
        {**original[i], "timestamp": original[timestamp_sources.get(i, i)]["timestamp"]}
        for i in positions
    ]
    assert actual == expected
    assert normal == original


def test_out_of_order_leaves_unpaired_point_untouched() -> None:
    points = generate(load(SAMPLE), "normal")[:10]
    assert apply_faults(points, ["out_of_order_timestamps"]) == points


def test_cli_fault_flags_are_repeatable_and_byte_stable(tmp_path: Path) -> None:
    args = ["generate", SAMPLE, "--scenario", "normal", "--out", str(tmp_path)]
    assert main(args) == 0
    normal = {path.name: path.read_bytes() for path in tmp_path.iterdir()}
    assert "faults" not in json.loads(normal["normal.json"])

    modes = ["drop_points", "duplicate_timestamps"]
    fault_args = args + ["--fault", modes[0], "--fault", modes[1]]
    assert main(fault_args) == 0
    basename = "normal.drop_points.duplicate_timestamps"
    paths = [tmp_path / f"{basename}.{extension}" for extension in ("json", "csv", "events.json")]
    fault_bytes = [path.read_bytes() for path in paths]
    assert main(fault_args) == 0
    assert [path.read_bytes() for path in paths] == fault_bytes
    assert {path.name for path in tmp_path.iterdir()} == set(normal) | {path.name for path in paths}
    assert {name: (tmp_path / name).read_bytes() for name in normal} == normal
    assert json.loads(fault_bytes[2])["faults"] == modes

    payload = json.loads(fault_bytes[0])
    assert payload["faults"] == modes
    points = payload["points"]
    assert len(points) == 66
    assert points[9]["seq"] == 11
    assert points[9]["timestamp"] == points[8]["timestamp"]


def test_cli_vehicle_selects_one_van(tmp_path: Path) -> None:
    assert main(["generate", SAMPLE, "--scenario", "two-vans", "--vehicle", "VAN-2",
                 "--out", str(tmp_path)]) == 0
    payload = json.loads((tmp_path / "two-vans.json").read_bytes())
    assert {point["vehicle_id"] for point in payload["points"]} == {"VAN-2"}
