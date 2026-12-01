import json
from pathlib import Path

import pytest

from gps_sim.config import ConfigError, load
from gps_sim.trace import generate

SAMPLE = Path("samples/scenarios.json")


@pytest.mark.parametrize(
    ("keys", "value", "message"),
    [
        (("vehicles", 0, "speed_kmh"), 0, "speed_kmh"),
        (("vehicles", 0, "speed_kmh"), -1, "speed_kmh"),
        (("vehicles", 0, "interval_s"), 0, "interval_s"),
        (("vehicles", 0, "interval_s"), -1, "interval_s"),
        (("locations", "A", 0), 91, "lat"),
        (("locations", "A", 0), -91, "lat"),
        (("locations", "A", 1), 181, "lon"),
        (("locations", "A", 1), -181, "lon"),
        (("scenarios", 0, "waypoints"), ["A", "missing"], "unknown waypoint"),
        (("scenarios", 0, "waypoints"), ["A"], "at least 2 waypoints"),
    ],
)
def test_load_rejects_invalid_config(
    tmp_path: Path, keys: tuple[str | int, ...], value: object, message: str
) -> None:
    data = json.loads(SAMPLE.read_text(encoding="utf-8"))
    target = data
    for key in keys[:-1]:
        target = target[key]
    target[keys[-1]] = value
    config_file = tmp_path / "invalid.json"
    config_file.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ConfigError, match=message):
        load(config_file)


@pytest.mark.parametrize(
    ("scenario", "vehicle", "message"),
    [("missing", None, "Unknown scenario"), ("normal", "missing", "Unknown vehicle")],
)
def test_generate_rejects_unknown_ids(scenario: str, vehicle: str | None, message: str) -> None:
    with pytest.raises(ConfigError, match=message):
        generate(load(SAMPLE), scenario, vehicle)
