# PLAS — Precision Lobster Aquaculture System
### 3-Sensor Marine Holding Tank Monitoring, Literature-Based Fuzzy Suitability & Time-Series Forecasting

[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-black?logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.3.0-blue?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Docker](https://img.shields.io/badge/Docker-Chainguard%200--CVE-2496ED?logo=docker)](./docker-compose.yml)
[![Timezone](https://img.shields.io/badge/Timezone-GMT%2B7%20(WIB)-green)](https://en.wikipedia.org/wiki/Time_in_Indonesia)
[![Hardware](https://img.shields.io/badge/ESP32-3%20Sensors%20%2B%20SSO%20%2B%20OTA-0969da)](./docs/GUIDEBOOK_ESP32_AND_EE_HANDOFF.md)

**PLAS (*Precision Lobster Aquaculture System*, formerly SEAL)** is an end-to-end IoT telemetry, fuzzy water-quality suitability, and short-horizon forecasting platform built for the **Telkom University Surabaya** marine holding tank (**Pearl Lobster, *Panulirus ornatus***).

---

## Guidebooks & Documentation

| Guidebook | Audience | What It Covers |
|---|---|---|
| **[Web & Operations Guidebook](./docs/GUIDEBOOK_WEB_AND_OPERATIONS.md)** | Informatics / Operators | UI navigation, 5s Live vs. 24h graphs, Alert review state, Dataset Acquisition (5s → 30-min median CSV), bench testing, and running Python forecasts |
| **[Deployment Guidebook](./docs/GUIDEBOOK_DEPLOYMENT.md)** | DevOps / Capstone / Host | 0-CVE Docker Compose stack, Cloudflare Tunnel (`<subdomain>.skom.my.id`), VPS hosting (`lobsterfarm.cloud`), forecast cron, and self-hosted Mosquitto MQTT |
| **[ESP32 & EE Handoff Guidebook](./docs/GUIDEBOOK_ESP32_AND_EE_HANDOFF.md)** | Electrical Engineering & Informatics | Physical ESP32-WROOM-32 pinout & divider calibration, 1-command Python CLI (`build_and_flash.py`), Arduino IDE `.ino` setup, wireless `ArduinoOTA`, and `PLAS-Tank-Setup` QR / Campus `TelU-Connect` SSO |
| **[Blynk & Firmware Folder README](./blynk/README.md)** | Firmware Maintainers | Quick reference for `blynk/` scripts, QR sticker generator, Arduino C++, and MicroPython alternatives |
| **[Master Specification (`PLANS.md`)](./PLANS.md)** | All Contributors | Hard engineering rules (§3 Rules R1–R11), fuzzy membership definitions, and decision log (Decisions D1–D8) |

---

## 1. Audited Hardware & 3-Sensor Schema (Decision D7)

Automated telemetry strictly tracks **3 water-quality parameters** (`timestamp, temperature_c, ph, turbidity_ntu` — Rule R3) with null preservation whenever probes are disconnected or hardware is offline (Rule R10):

| Schema Column | Physical Probe & ESP32 Pin | Unit | Optimum ($\mu = 1.0$) | Trapezoid $(a, b, c, d)$ | Reference |
|---|---|---|---|---|---|
| `temperature_c` | **DS18B20** Waterproof (1-Wire → `GPIO 4`, Blynk `V0`) | °C | `25.0 – 31.0 °C` | `(19.0, 25.0, 31.0, 32.0)` | Jones (2009), *J World Aquac Soc* 40(6):744–752 |
| `ph` | **PH-4502C** + BNC Electrode (12-bit ADC → `GPIO 34`, `1.50x` divider, Blynk `V1`) | pH | `7.80 – 8.40 pH` | `(7.00, 7.80, 8.40, 8.50)` | KepMen LH No. 51/2004 marine standard |
| `turbidity_ntu` | **Turbidity Red Board** Optical (12-bit ADC → `GPIO 35`, `1.515x` divider, Blynk `V2`) | NTU | `≤ 5.0 NTU` | `(-∞, -∞, 5.0, 25.0)` | KepMen LH No. 51/2004 marine clarity standard |

- **Enclosure Peripherals:** **ESP32-WROOM-32 (CP2102 USB-UART)**, **16×2 I2C LCD (`0x27`, `SDA=21`, `SCL=22`)** displaying 1-decimal NTU (`0.5`), **`BOOT` button (`GPIO 0`)** for 3-second Wi-Fi portal reset, powered via **5V 2A DC adapter**.
- **Manual / Mechanical Life Support:** **Salinity** is checked manually via optical refractometer; **Dissolved Oxygen (DO)** is maintained by the 24/7 campus blower; **Ammonia/Organics** are managed by the 24/7 protein skimmer.
- **Overall Fuzzy Suitability (Decision D5):** $\mu_{\text{overall}} = \min(\mu_{\text{temp}}, \mu_{\text{pH}}, \mu_{\text{turbidity}})$ → **Optimal** ($\mu = 1.0$), **Warning** ($0 < \mu < 1$), **Critical** ($\mu = 0.0$).

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Tank["Lobster Holding Tank (5V 2A DC)"]
        Probes["3 Probes\nDS18B20 · PH-4502C · Turbidity"] --> ESP32["ESP32-WROOM-32\n16x2 LCD + WiFiManager SSO\n+ Secured ArduinoOTA"]
    end

    ESP32 -- "5s Live Telemetry\n(2.4 GHz / Hotspot / TelU-Connect)" --> Blynk["Blynk.Cloud\n(sgp1.blynk.cloud)\nV0 · V1 · V2"]
    ESP32 -. "Optional Direct LAN POST\nor Mosquitto MQTT :1883" .-> Web

    subgraph Docker["PLAS Docker Stack (0-CVE Chainguard)"]
        Bridge["bridge\n(blynk_bridge.py\n+ offline R10 guard)"] -- "POST /api/readings\n(every 5s)" --> Web["web\n(Next.js 16.4.6 :3000)"]
        Web <--> CSV[("data/readings.csv\n& forecast.json")]
        Forecast["forecast\n(ARIMA / VAR 30m-6h)"] --> CSV
        Tunnel["cloudflared\n(optional --profile tunnel)"] --> Web
    end

    Blynk -- "HTTPS Poll (5s)" --> Bridge
```

---

## 3. Quick Start

### A. Local Development (Node.js + Python)

```powershell
# 1. Install web dependencies & start Next.js on http://localhost:3000
npm install
npm run dev

# 2. Configure local hardware/Blynk credentials (gitignored)
Copy-Item blynk/config.example.py blynk/config.py
# Edit blynk/config.py with your BLYNK_AUTH_TOKEN and server (https://sgp1.blynk.cloud)

# 3. Verify ESP32 online status & start the 5-second live bridge
python blynk/bridge_runner.py --diagnose
python blynk/bridge_runner.py
```

### B. Production Docker Stack (0-CVE Chainguard Images)

```powershell
# 1. Copy environment template and fill in BLYNK_AUTH_TOKEN (+ optional CLOUDFLARE_TUNNEL_TOKEN)
Copy-Item .env.example .env

# 2. Build and launch Web + Live Blynk Bridge in background
docker compose up -d --build

# 3. (Optional) Enable Cloudflare Tunnel for <subdomain>.skom.my.id
docker compose --profile tunnel up -d

# 4. (Optional) Re-train & generate 30m–6h forecasts from accumulated readings.csv
docker compose --profile forecast run --rm forecast
```

### C. ESP32 Firmware Flash (USB Once → Wireless `ArduinoOTA` Forever)

```powershell
# Initial USB flash on COM5 (generates gitignored secrets.h from blynk/config.py)
python blynk/build_and_flash.py --port COM5

# Subsequent wireless updates over Wi-Fi/hotspot (password-protected, no USB needed!)
python blynk/build_and_flash.py --ota plas-tank.local
```

For field Wi-Fi setup without a laptop, power the box on **5V 2A DC**, scan **[`blynk/PLAS-Tank-Setup-QR-Sticker.png`](./blynk/PLAS-Tank-Setup-QR-Sticker.png)** (`SSID: PLAS-Tank-Setup`, `PW: plastank2026`), open `http://192.168.4.1`, and select any 2.4 GHz Wi-Fi or campus `TelU-Connect` (enter SSO Username + Password).

---

## 4. Key UI & Engineering Features

- **Full-Bleed `PondHeroVisualizer` + State-Synced Sensor Cards:** Top `Overview` stage renders an interactive 3D tank view (`Static 3D | Video | Off | 5s Live Graph | 24h Chart`) with 3 horizontal sensor cards underneath. Clicking any sensor card opens that sensor's `5s Live` or `24h` chart matching your active mode.
- **Fixed Biological Y-Axis Bounds & WCAG Contrast:** Charts lock to biologically meaningful scales (`18–34 °C`, `6.5–9.5 pH`, `0–30 NTU`, expanding dynamically only if readings exceed bounds) across both **Light** and **Dark** themes.
- **Persistent Alert Review Workflow:** Reviewing an alert in the `Navbar` bell popover, `Overview`, or `About → Alerts` persists cleanly in `localStorage` across views and reloads.
- **Honest Placeholder vs. Live Mode (Rule R1):** Displays `PLACEHOLDER · 3 SENSORS · GMT+7` when running on synthetic baseline data and switches automatically to `LIVE · 3 SENSORS · GMT+7` once `data/readings.csv` receives real telemetry.
- **Classical Statistical Forecasting (30 min – 6 h Ahead):** Resamples raw readings into **30-minute medians** ($\ge 3$ readings/bin) and benchmarks `ARIMA + daily harmonics` (`temperature_c`, `ph`) and `VAR + daily harmonics` (`turbidity_ntu`) against a chronological 60/20/20 **Persistence** baseline (Rules R5–R8).

---

## 5. Repository Structure

```text
seal/
├── blynk/
│   ├── arduino/
│   │   ├── seal_esp32_blynk/         # Production ESP32 sketch (Secured Portal + TelU SSO + LCD + ArduinoOTA)
│   │   └── seal_esp32_edgent/        # Optional BLE Blynk.Edgent alternative sketch
│   ├── micropython/                  # Optional MicroPython MQTT alternative
│   ├── PLAS-Tank-Setup-QR-Sticker.png# Printable 300-DPI enclosure QR sticker
│   ├── bridge_runner.py              # Zero-flag Blynk -> PLAS bridge runner
│   ├── build_and_flash.py            # Automated USB & Wireless ArduinoOTA build/upload CLI
│   ├── config.example.py             # Safe credential template (copy to gitignored config.py)
│   └── generate_qr_sticker.py        # Regenerates the printable WPA2 QR sticker
├── data/
│   ├── sensor_log_placeholder.csv    # Synthetic 3-sensor baseline dataset (Rule R1)
│   ├── forecast.json                 # Latest 30m–6h forecast output
│   ├── accuracy_test.csv             # Per-sensor MAE / RMSE / Skill vs. Persistence
│   └── status_forecast_test.csv      # Fuzzy status forecast accuracy vs. Persistence
├── docs/
│   ├── GUIDEBOOK_WEB_AND_OPERATIONS.md
│   ├── GUIDEBOOK_DEPLOYMENT.md
│   └── GUIDEBOOK_ESP32_AND_EE_HANDOFF.md
├── scripts/
│   └── blynk_bridge.py               # Core Blynk poller, offline R10 guard, simulator & CSV reset CLI
├── src/
│   ├── app/
│   │   ├── (core)/                   # Python preprocessing.py, modelling.py & forecast.py
│   │   ├── api/readings/route.ts     # POST & GET /api/readings (3-sensor contract)
│   │   ├── lib/                      # water.ts (fuzzy suitability), data.ts, format.ts
│   │   └── styles/styles.css         # Responsive WCAG Light/Dark design system
│   └── components/
│       ├── dashboard/                # Overview, PondHeroVisualizer, TrendChart, Forecast, Alerts, etc.
│       └── layout/                   # Dashboard, Navbar & Footer
├── Dockerfile                        # Multi-stage 0-CVE Chainguard Node production image
├── dockerfile.forecast               # 0-CVE Chainguard Python image for forecasting & bridge
├── docker-compose.yml                # Orchestrates web, bridge, forecast, cloudflared & mosquitto
├── .env.example                      # Safe Docker environment template
└── PLANS.md                          # Master engineering rules & project specification
```
