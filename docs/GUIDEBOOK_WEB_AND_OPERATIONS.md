# PLAS Guidebook 1 — Web Application, Data Acquisition & Forecasting

This guidebook explains how to operate the **PLAS (*Precision Lobster Aquaculture System*)** web dashboard, how raw 5-second IoT telemetry becomes clean 30-minute time-series records, how to run bench tests without polluting real tank datasets, and how to run the forecasting pipeline.

---

## 1. Dashboard Navigation & UI Controls

PLAS uses a streamlined 2-menu top hierarchy designed for fast aquarium floor inspection across desktop (`1920×1080`) and mobile (`360px+`):

1. **Top Status Bar (`Navbar`):**
   - **Data Source Pill (Rule R1):**
     - `PLACEHOLDER · 3 SENSORS · GMT+7` — Shown when `data/readings.csv` does not exist yet (displaying synthetic baseline data).
     - `LIVE · 3 SENSORS · GMT+7` — Shown automatically as soon as real or simulated readings are posted to `POST /api/readings`.
     - `OFFLINE` warning — Appears if no fresh telemetry arrives within the expected window.
   - **5s Stream Pause/Resume Pill:** Lets you freeze the 5-second live polling countdown while inspecting a specific point on a chart.
   - **Theme Switcher (`Auto | Light | Dark`):** Follows WCAG contrast standards in both Light and Dark themes.
   - **Alert Bell Popover:** Displays unreviewed threshold/fuzzy warnings and critical alerts. Clicking **Mark Reviewed** persists across all views (`Navbar`, `Overview`, `About → Alerts`, and `Footer`) via `localStorage` (`seal_reviewed_alerts_v1`).

2. **`Overview` (Primary Operational Screen):**
   - **Full-Bleed `PondHeroVisualizer`:** Switch top-right pill between `Static 3D`, `Video`, `Off`, `5s Live Graph`, and `24h Chart`.
   - **Synchronized `Current Conditions` Cards:** Displays live `Temperature (°C)`, `pH`, and `Turbidity (NTU)` plus a reminder badge (`Salinity: Manual Check · DO: 24/7 Blower`).
     - Toggle between **`5s Live`** and **`24h`**. Clicking any sensor card opens and focuses that exact sensor's interactive trend chart in the active time window.
   - **Fixed Biological Chart Scales:** Charts lock their Y-axis to biological scales (`18–34 °C`, `6.5–9.5 pH`, `0–30 NTU`) so minor noise (e.g., `8.78 → 8.80 pH`) never looks like a massive vertical spike. If an extreme outlier exceeds those bounds, the axis expands automatically so data is never clipped.
   - **Bottom Operational Cards:** Literature-based Fuzzy Suitability ($\mu = \min(\mu_i)$ & limiting factor), Short-Horizon Forecast summary (`+30m` to `+6h`), Data Quality metrics, and Threshold Alerts.

3. **`About` (Segmented Sub-Menu Views):**
   - **`Forecast`:** Detailed `+30m`, `+1h`, `+3h`, and `+6h` trajectories, predicted suitability status, and hold-out test skill vs. Persistence baseline.
   - **`Water Quality`:** Exact trapezoidal membership curves $(a, b, c, d)$ and literature citations for *Panulirus ornatus*.
   - **`Alerts`:** Full alert log with severity filtering and persistent `Mark Reviewed` / `Reset Reviewed` actions.
   - **`History`:** Searchable, filterable **30-Minute Median Table** with 1-click **Export 3-Sensor CSV**.
   - **`Device`:** Audited hardware BOM, probe status, sampling health, and life-support boundary notes.

---

## 2. Dataset Acquisition Workflow (5-Second Stream → 30-Minute Medians)

PLAS separates **instantaneous operator monitoring (5 seconds)** from **statistical time-series modelling (30-minute bins)**:

```mermaid
flowchart TD
    A["ESP32 reads 3 probes every 5s\n(Temp, pH, Turbidity)"] --> B{"ESP32 Online\nin Blynk?"}
    B -- "No (isHardwareConnected = false)" --> C["Bridge skips POST (Rule R10)\nNo fake zeros written to CSV!"]
    B -- "Yes (isHardwareConnected = true)" --> D["POST /api/readings\nAppends GMT+7 row to data/readings.csv"]
    D --> E["Live 5s Buffer (liveStream5s)\nLast 60 points (5 mins) rendered immediately"]
    D --> F["30-Minute Bin Aggregator\n(:00 and :30 boundaries in GMT+7)"]
    F --> G{"At least 3 valid\nreadings in 30m bin?"}
    G -- "Yes" --> H["Compute per-sensor MEDIAN\n(rejects momentary bubbles/spikes)"]
    G -- "No (< 3 readings)" --> I["Bin recorded as NULL / No data\n(<= 3h internal gaps linearly interpolated\nONLY during Python forecast training)"]
```

### Why 30-Minute Medians Instead of Means?
- In an aerated marine tank, a passing micro-bubble across the optical turbidity window or electrical transient on the BNC pH cable can cause a single 5-second spike (e.g., `[0.5, 0.5, 38.0, 0.5, 0.5]` NTU).
- An arithmetic **mean** would distort the bin to `8.0 NTU` (false `Warning`), whereas the **median** cleanly yields `0.5 NTU` (`Optimal`) without throwing away the rest of the bin.
- If a probe is unplugged or out-of-range, `POST /api/readings` records an empty cell (`null`), never `0.0` (Rule R10).

### Positive vs. Negative Acquisition Scenarios

| Scenario | Input Conditions | What `readings.csv` Stores | What Dashboard & 30m History Show |
|---|---|---|---|
| **Normal Operation (Positive)** | ESP32 online; 360 readings arrive over 30 min (`27.4 °C`, `8.10 pH`, `0.6 NTU`) | 360 timestamped GMT+7 rows | `LIVE` badge; `5s Live` updates every 5s; 30m bin shows median (`Optimal`, $\mu = 1.0$) |
| **Single Optical Spike (Positive)** | 1 bubble causes `29.0 NTU` for 5s; remaining 359 rows are `0.5 NTU` | Raw spike preserved in CSV audit trail | `5s Live` briefly shows the spike; 30m median bin stays `0.5 NTU` (`Optimal`) |
| **Single Probe Unplugged (Negative — Rule R10)** | `DS18B20` disconnected (`-127 °C` → `null`), pH & Turbidity normal | `2026-12-16 15:10:00,,8.10,0.5` (`temperature_c` empty) | Temperature card shows `—` (`No data`), never `0.0 °C`; pH & Turbidity keep streaming |
| **Power / Wi-Fi Outage (Negative — Rule R10)** | Tank power unplugged for 40 minutes | Zero rows written (`isHardwareConnected=false` blocks stale cache) | Dashboard flags `OFFLINE`; missed 30m bin shows `— / No data` |

---

## 3. Running Local Development & Bench Testing

### Start the Web App Locally
```powershell
cd seal
npm install
npm run dev
```
Open `http://localhost:3000`.

### Software Dry-Run (No Hardware Needed)
Verify the ingestion API and CSV writer with 5 synthetic posts:
```powershell
python scripts/blynk_bridge.py --simulate --count 5 --interval 2
```

### Physical Cup-of-Water Bench Test (With ESP32)
1. Start the bridge:
   ```powershell
   python blynk/bridge_runner.py --diagnose
   python blynk/bridge_runner.py
   ```
2. Test each probe in clean water / pH buffer / warm fingers and watch `http://localhost:3000` in **`5s Live`** mode.
3. **CRITICAL — Reset Bench Data Before Real Tank Deployment:**
   ```powershell
   python blynk/bridge_runner.py --reset-live
   ```
   This archives `data/readings.csv` to `data/readings_bench_backup.csv` so bench-test water never contaminates your 2-week *Panulirus ornatus* dataset.

---

## 4. Running the Python Forecasting Pipeline

Once at least several days (ideally **14 days** for capstone benchmarking) of continuous tank readings accumulate in `data/readings.csv`:

### Run Locally (Python 3.10+)
```powershell
cd seal
pip install numpy pandas statsmodels scikit-learn
python "src/app/(core)/forecast.py"
```

### Or Run via Docker (Zero Python Setup Needed)
```powershell
cd seal
docker compose --profile forecast run --rm forecast
```

### What `forecast.py` Produces
- Resamples `data/readings.csv` (or falls back to `data/sensor_log_placeholder.csv` if live data is not yet sufficient) to **30-minute medians**.
- Evaluates a strict chronological **60% train / 20% validation / 20% test** split against a **Persistence** baseline ($\hat{y}_{t+h} = y_t$):
  - `temperature_c`: `ARIMA(2,1,2) + daily Fourier harmonics`
  - `ph`: `ARIMA(1,1,1) + daily Fourier harmonics`
  - `turbidity_ntu`: `3-sensor VAR + daily Fourier harmonics` (clipped at $\ge 0\text{ NTU}$)
- Writes updated trajectories and skill metrics to:
  - `data/forecast.json` (`+30m` through `+6h` ahead, consumed live by Next.js)
  - `data/accuracy_test.csv`
  - `data/status_forecast_test.csv`
