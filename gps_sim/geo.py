"""Distance and interpolation helpers for latitude/longitude pairs."""

from collections.abc import Sequence
from math import asin, cos, radians, remainder, sin, sqrt

EARTH_RADIUS_M = 6_371_008.8


def haversine_m(a: Sequence[float], b: Sequence[float]) -> float:
    """Return the great-circle distance in metres."""
    lat_a, lon_a = a
    lat_b, lon_b = b
    if lat_a == lat_b and abs(lat_a) == 90:
        return 0.0
    delta_lat = radians(lat_b - lat_a)
    delta_lon = radians(remainder(lon_b - lon_a, 360))
    h = sin(delta_lat / 2) ** 2
    h += cos(radians(lat_a)) * cos(radians(lat_b)) * sin(delta_lon / 2) ** 2
    return 2 * EARTH_RADIUS_M * asin(sqrt(min(1.0, h)))


def interpolate(
    a: Sequence[float], b: Sequence[float], fraction: float
) -> tuple[float, float]:
    """Interpolate latitude and longitude independently."""
    lat_a, lon_a = a
    lat_b, lon_b = b
    return lat_a + (lat_b - lat_a) * fraction, lon_a + (lon_b - lon_a) * fraction
