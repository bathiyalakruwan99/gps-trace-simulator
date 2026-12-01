import pytest

from gps_sim.geo import haversine_m, interpolate


@pytest.mark.parametrize("end", [(0.01, 0), (0, 0.01)])
def test_haversine_small_step(end: tuple[float, float]) -> None:
    assert haversine_m((0, 0), end) == pytest.approx(1111.95, abs=0.05)


def test_interpolate() -> None:
    assert interpolate((0, 2), (4, 6), 0.25) == (1, 3)
