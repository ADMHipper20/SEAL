#!/usr/bin/env python3
"""
PLAS Config & Environment-Driven Blynk Bridge Runner.

Reads credentials from environment variables (`BLYNK_AUTH_TOKEN`, `BLYNK_SERVER`,
`PLAS_API_URL`) first, falling back to `blynk/config.py` when present locally.
This allows server deployments (e.g., Ubuntu VPS / Docker Compose on lobsterfarm.cloud)
to configure `.env` alone without creating `blynk/config.py`.

Usage:
  python blynk/bridge_runner.py --diagnose      # Check if ESP32 is ONLINE & inspect all pins
  python blynk/bridge_runner.py                 # Start continuous Blynk -> PLAS sync
  python blynk/bridge_runner.py --once          # Pull & forward 1 single reading
  python blynk/bridge_runner.py --simulate      # Bench dry-run without Blynk hardware
  python blynk/bridge_runner.py --reset-live    # Archive bench readings & reset to PLACEHOLDER
"""

import os
import subprocess
import sys
from pathlib import Path

BLYNK_DIR = Path(__file__).resolve().parent
SEAL_ROOT = BLYNK_DIR.parent
BRIDGE_SCRIPT = SEAL_ROOT / "scripts" / "blynk_bridge.py"
CONFIG_FILE = BLYNK_DIR / "config.py"

PLACEHOLDER_TOKENS = {"", "YOUR_BLYNK_AUTH_TOKEN", "your_blynk_auth_token_here"}


def load_optional_config():
    if not CONFIG_FILE.exists():
        return None
    sys.path.insert(0, str(BLYNK_DIR))
    import config  # type: ignore

    return config


def main() -> int:
    extra_args = sys.argv[1:]

    # Pass-through modes that do not require Blynk token validation
    if "--reset-live" in extra_args or "--simulate" in extra_args:
        cmd = [sys.executable, str(BRIDGE_SCRIPT), *extra_args]
        return subprocess.call(cmd)

    cfg = load_optional_config()

    env_token = os.environ.get("BLYNK_AUTH_TOKEN", "").strip()
    cfg_token = getattr(cfg, "BLYNK_AUTH_TOKEN", "").strip() if cfg else ""
    token = env_token if env_token not in PLACEHOLDER_TOKENS else cfg_token

    if token in PLACEHOLDER_TOKENS:
        print(
            "ERROR: Missing real `BLYNK_AUTH_TOKEN`.\n"
            "  - In Docker / Server deployment: set `BLYNK_AUTH_TOKEN=...` and `BLYNK_SERVER=https://sgp1.blynk.cloud` in `.env`.\n"
            "  - In Local development: copy `blynk/config.example.py` to `blynk/config.py` and set `BLYNK_AUTH_TOKEN`.",
            file=sys.stderr,
        )
        return 1

    server = (
        os.environ.get("BLYNK_SERVER", "").strip()
        or (getattr(cfg, "BLYNK_HTTP_SERVER", "").strip() if cfg else "")
        or "https://sgp1.blynk.cloud"
    )
    seal_url = (
        os.environ.get("PLAS_API_URL", "").strip()
        or os.environ.get("SEAL_API_URL", "").strip()
        or (getattr(cfg, "SEAL_API_URL", "").strip() if cfg else "")
        or "http://localhost:3000/api/readings"
    )
    temp_pin = os.environ.get("BLYNK_TEMP_PIN", "").strip() or (getattr(cfg, "PIN_TEMPERATURE", "v0") if cfg else "v0")
    ph_pin = os.environ.get("BLYNK_PH_PIN", "").strip() or (getattr(cfg, "PIN_PH", "v1") if cfg else "v1")
    turb_pin = os.environ.get("BLYNK_TURB_PIN", "").strip() or (getattr(cfg, "PIN_TURBIDITY", "v2") if cfg else "v2")
    interval = os.environ.get("PUBLISH_INTERVAL_SECONDS", "").strip() or str(
        getattr(cfg, "PUBLISH_INTERVAL_SECONDS", 5) if cfg else 5
    )

    cmd = [
        sys.executable,
        "-u",
        str(BRIDGE_SCRIPT),
        "--token",
        token,
        "--server",
        server,
        "--seal-url",
        seal_url,
        "--temp-pin",
        temp_pin,
        "--ph-pin",
        ph_pin,
        "--turb-pin",
        turb_pin,
        "--interval",
        interval,
        *extra_args,
    ]
    return subprocess.call(cmd)


if __name__ == "__main__":
    raise SystemExit(main())
