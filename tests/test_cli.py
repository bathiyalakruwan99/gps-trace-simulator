import csv
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

SAMPLE = Path("samples/scenarios.json")


def run_cli(config: Path, out: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-B", "-m", "gps_sim", "generate", str(config),
         "--scenario", "normal", "--out", str(out)],
        capture_output=True,
        text=True,
    )


def test_cli_exports_repeatable_bytes(tmp_path: Path) -> None:
    out = tmp_path / "out"
    paths = [out / "normal.json", out / "normal.csv"]
    first = run_cli(SAMPLE, out)
    assert first.returncode == 0, first.stderr
    original = [path.read_bytes() for path in paths]
    second = run_cli(SAMPLE, out)
    assert second.returncode == 0, second.stderr
    assert original == [path.read_bytes() for path in paths]
    assert all(b"\r" not in content for content in original)

    config = json.loads(SAMPLE.read_bytes())
    canonical = json.dumps(config, sort_keys=True, separators=(",", ":")).encode("utf-8")
    payload = json.loads(original[0])
    assert payload["config_hash"] == hashlib.sha256(canonical).hexdigest()
    assert payload["seed"] == 42
    assert payload["scenario"] == "normal"
    points = payload["points"]
    assert len(points) == 82
    assert points[0]["timestamp"] == "2026-01-01T00:00:00Z"
    assert points[-1]["timestamp"] == "2026-01-01T00:06:40.302Z"
    assert points[1]["lon"] == 0.000375
    csv_rows = csv.DictReader(original[1].decode("utf-8").splitlines())
    assert csv_rows.fieldnames == ["vehicle_id", "seq", "timestamp", "lat", "lon"]
    for row, point in zip(csv_rows, points, strict=True):
        assert row == {
            "vehicle_id": point["vehicle_id"],
            "seq": str(point["seq"]),
            "timestamp": point["timestamp"],
            "lat": f"{point['lat']:.6f}",
            "lon": f"{point['lon']:.6f}",
        }


@pytest.mark.parametrize("contents", ["{", None])
def test_cli_bad_or_missing_config(tmp_path: Path, contents: str | None) -> None:
    config = tmp_path / "bad.json"
    if contents is not None:
        config.write_text(contents, encoding="utf-8")
    out = tmp_path / "out"
    result = run_cli(config, out)
    assert result.returncode == 2
    assert "bad.json" in result.stderr
    assert not out.exists()
