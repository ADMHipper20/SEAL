#!/usr/bin/env python3
"""
PLAS Automated 30-Minute Forecast Scheduler (Built-In Docker Cron).

Runs `src/app/(core)/forecast.py` automatically every `FORECAST_INTERVAL_SECONDS`
(default: 1800s = 30 minutes) without requiring host crontab setup.

Smart Live-Data Guard:
  - If `data/readings.csv` has >= 48 resampled 30-min bins (24 hours), runs live
    ARIMA + VAR refitting on up to the latest 14 days (672 bins) and updates
    `data/forecast.json`.
  - If `data/readings.csv` exists with < 48 bins (early capture), logs progress
    cleanly without crashing or overwriting `forecast.json` with unstable fits.
"""

import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

GMT7 = timezone(timedelta(hours=7))
ROOT = Path(__file__).resolve().parent.parent
LIVE_CSV = ROOT / "data" / "readings.csv"
FORECAST_SCRIPT = ROOT / "src" / "app" / "(core)" / "forecast.py"
MIN_LIVE_BINS = int(os.environ.get("MIN_LIVE_BINS", "48"))  # 48 bins = 24 hours minimum
INTERVAL_SECONDS = int(os.environ.get("FORECAST_INTERVAL_SECONDS", "1800"))  # 30 minutes


def now_gmt7() -> str:
    return datetime.now(GMT7).strftime("%Y-%m-%d %H:%M:%S")


def count_live_bins() -> int:
    if not LIVE_CSV.exists():
        return -1  # Placeholder mode
    try:
        df = pd.read_csv(LIVE_CSV, usecols=["timestamp"])
        if df.empty:
            return 0
        ts = pd.to_datetime(df["timestamp"], errors="coerce").dropna()
        if ts.empty:
            return 0
        return int(ts.dt.floor("30min").nunique())
    except Exception as exc:
        print(f"[{now_gmt7()}] Warning inspecting readings.csv: {exc}", flush=True)
        return 0


def run_once() -> None:
    bins = count_live_bins()
    if 0 <= bins < MIN_LIVE_BINS:
        print(
            f"[{now_gmt7()}] Live capture in progress: {bins}/{MIN_LIVE_BINS} x 30-min bins "
            f"(target 672 bins = 14 days). Skipping live refit until >= {MIN_LIVE_BINS} bins.",
            flush=True,
        )
        return

    mode_label = "PLACEHOLDER" if bins < 0 else f"LIVE ({bins} bins collected)"
    print(f"[{now_gmt7()}] Running forecast.py [{mode_label}]...", flush=True)
    rc = subprocess.call([sys.executable, str(FORECAST_SCRIPT)])
    if rc == 0:
        print(f"[{now_gmt7()}] forecast.json refreshed successfully.", flush=True)
    else:
        print(f"[{now_gmt7()}] forecast.py exited with code {rc} (will retry next cycle).", flush=True)


def main() -> None:
    print(
        f"[{now_gmt7()}] PLAS Forecast Scheduler active (interval={INTERVAL_SECONDS}s / "
        f"{INTERVAL_SECONDS // 60}m, min_live_bins={MIN_LIVE_BINS}).",
        flush=True,
    )
    while True:
        run_once()
        time.sleep(INTERVAL_SECONDS)


if __name__ == "__main__":
    main()
