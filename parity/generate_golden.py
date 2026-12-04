"""Record the current Python CLI's output as golden files for the TypeScript port.

Historical: the Python package was retired after the TypeScript port matched every case. To re-run this
script, check out tag `v1-python` (commit d49fa37), then from the repo root:
    python -B parity/generate_golden.py

For every case in parity/cases.json it runs `python -m gps_sim generate ...` and stores, under
parity/golden/<case id>/, the exit code and stderr (result.json) plus every file the CLI wrote.
The TypeScript CLI must reproduce these byte for byte (stderr: see "stderr_match" in cases.json).
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PARITY = ROOT / "parity"
GOLDEN = PARITY / "golden"


def main() -> int:
    cases = json.loads((PARITY / "cases.json").read_text(encoding="utf-8"))["cases"]
    if GOLDEN.exists():
        shutil.rmtree(GOLDEN)
    for case in cases:
        target = GOLDEN / case["id"]
        out = target / "out"
        args = [sys.executable, "-B", "-m", "gps_sim", *case["args"], "--out", out.relative_to(ROOT).as_posix()]
        # paths in stderr must not depend on the OS path separator
        args = [a.replace("\\", "/") for a in args]
        done = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        target.mkdir(parents=True, exist_ok=True)
        result = {"exit_code": done.returncode, "stderr": done.stderr.replace("\r\n", "\n")}
        (target / "result.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n")
        files = sorted(p.name for p in out.iterdir()) if out.exists() else []
        print(f"{case['id']:<32} exit={done.returncode} files={files}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
