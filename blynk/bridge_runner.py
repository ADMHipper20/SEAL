#!/usr/bin/env python3
"""
SEAL Config-Driven Blynk Bridge Runner.

Reads all settings from `seal/blynk/config.py` automatically so you don't have
to pass `--token`, `--server`, or `--temp-pin` manually on every run.

Usage (from `C:\\Users\\nurul\\projects\\SEAL\\seal`):
  python blynk/bridge_runner.py --diagnose      # Check if ESP32 is ONLINE & inspect all pins
  python blynk/bridge_runner.py                 # Start continuous Blynk -> SEAL sync
  python blynk/bridge_runner.py --once          # Pull & forward 1 single reading
  python blynk/bridge_runner.py --simulate      # Bench dry-run without Blynk hardware
  python blynk/bridge_runner.py --reset-live    # Archive bench readings & reset to PLACEHOLDER
"""

import subprocess
import sys
from pathlib import Path

BLYNK_DIR = Path(__file__).resolve().parent
SEAL_ROOT = BLYNK_DIR.parent
BRIDGE_SCRIPT = SEAL_ROOT / "scripts" / "blynk_bridge.py"
CONFIG_FILE = BLYNK_DIR / "config.py"


def load_config():
    if not CONFIG_FILE.exists():
        print(
            f"ERROR: Missing {CONFIG_FILE}.\n"
            f"Copy `blynk/config.example.py` to `blynk/config.py` and fill in your credentials.",
            file=sys.stderr,
        )
        raise SystemExit(1)

    sys.path.insert(0, str(BLYNK_DIR))
    import config  # type: ignore

    return config


def main() -> int:
    extra_args = sys.argv[1:]

    # Pass-through modes that do not require Blynk token validation
    if "--reset-live" in extra_args or "--simulate" in extra_args:
        cmd = [sys.executable, str(BRIDGE_SCRIPT), *extra_args]
        return subprocess.call(cmd)

    cfg = load_config()
    token = getattr(cfg, "BLYNK_AUTH_TOKEN", "").strip()
    if not token or token == "YOUR_BLYNK_AUTH_TOKEN":
        print(
            "ERROR: `BLYNK_AUTH_TOKEN` is still the placeholder in `seal/blynk/config.py`.\n"
            "Open `seal/blynk/config.py` and paste your real Blynk Auth Token first.",
            file=sys.stderr,
        )
        return 1

    import os

    seal_url = (
        os.environ.get("PLAS_API_URL")
        or os.environ.get("SEAL_API_URL")
        or getattr(cfg, "SEAL_API_URL", "http://localhost:3000/api/readings")
    )

    cmd = [
        sys.executable,
        str(BRIDGE_SCRIPT),
        "--token",
        token,
        "--server",
        getattr(cfg, "BLYNK_HTTP_SERVER", "https://blynk.cloud"),
        "--seal-url",
        seal_url,
        "--temp-pin",
        getattr(cfg, "PIN_TEMPERATURE", "v0"),
        "--ph-pin",
        getattr(cfg, "PIN_PH", "v1"),
        "--turb-pin",
        getattr(cfg, "PIN_TURBIDITY", "v2"),
        "--interval",
        str(getattr(cfg, "PUBLISH_INTERVAL_SECONDS", 5)),
        *extra_args,
    ]
    return subprocess.call(cmd)


if __name__ == "__main__":
    raise SystemExit(main())
