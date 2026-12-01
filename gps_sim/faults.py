"""Apply deterministic faults to emitted traces in the order requested."""

from collections.abc import Sequence

from .config import ConfigError
from .trace import Point

MODES = ("duplicate_timestamps", "out_of_order_timestamps", "drop_points")


def apply_faults(points: list[Point], modes: Sequence[str]) -> list[Point]:
    """Apply each mode by one-based position in the current trace."""
    result = points.copy()
    for mode in modes:
        if mode == "duplicate_timestamps":
            for index in range(9, len(result), 10):
                result[index] = {**result[index], "timestamp": result[index - 1]["timestamp"]}
        elif mode == "out_of_order_timestamps":
            for index in range(9, len(result) - 1, 20):
                first, second = result[index:index + 2]
                result[index] = {**first, "timestamp": second["timestamp"]}
                result[index + 1] = {**second, "timestamp": first["timestamp"]}
        elif mode == "drop_points":
            del result[4::5]
        else:
            raise ConfigError(f"Unknown fault mode {mode!r}")
    return result
