# PLAS Guidebook 3 — ESP32 Firmware, Wireless OTA & Electrical Engineering (EE) Handoff

This guidebook documents the **exact physical wiring, calibration constants, Wi-Fi / Campus SSO provisioning, and flashing workflows** for the PLAS sensor box so **either Informatics or Electrical Engineering (EE)** can modify, calibrate, or re-flash the hardware using **our 1-command Python tool (`build_and_flash.py`) OR standard Arduino IDE (`.ino`)**.

---

## 1. Audited Physical Hardware & Pinout

> **Important Physical Audit Note:** Inspecting the actual enclosure PCB confirmed an **ESP32-WROOM-32 DevKit V1 (Silicon Labs CP2102 USB-UART)** reading analog probes directly on 12-bit ADC1 pins through passive voltage dividers (**no external ADS1115 I2C ADC chip is installed inside the box**).

| Component | ESP32 GPIO / Bus | Electrical Conditioning | Blynk Pin | Firmware Constant (`seal_esp32_blynk.ino`) |
|---|---|---|---|---|
| **MCU Board** | `ESP32-WROOM-32` (`CP2102`) | MAC: `cc:7b:5c:f1:5e:dc` · **Power via 5V 2A DC barrel jack** | — | Board: `ESP32 Dev Module` (`min_spiffs` OTA partition) |
| **DS18B20** (Waterproof Temp) | `GPIO 4` (1-Wire digital) | 4.7 kΩ pull-up; rejects `-127 °C` & `85 °C` power-on reset | `V0` (`°C`) | `PIN_DS18B20 = 4` |
| **PH-4502C** + BNC Probe | `GPIO 34` (ADC1_CH6, 12-bit) | `1.50x` resistive divider (`5V → 3.3V`), 31-sample trimmed median | `V1` (`pH`) | `PIN_PH_ADC = 34`, `PH_VOLT_SCALE = 1.50f` |
| **Turbidity Red Board** | `GPIO 35` (ADC1_CH7, 12-bit) | `1.515x` divider; clean-water baseline calibrated at `3.05 V → 0.5 NTU` | `V2` (`NTU`) | `PIN_TURB_ADC = 35`, `TURB_CLEAR_VOLTS = 3.05f` |
| **16×2 I2C LCD** (PCF8574) | `SDA = GPIO 21`, `SCL = GPIO 22` | Address `0x27` (auto-scans `0x27` & `0x3F`); shows 1-decimal `NTU: 0.5` | — | `PIN_I2C_SDA = 21`, `PIN_I2C_SCL = 22` |
| **Wi-Fi Reset Button** | `GPIO 0` (`BOOT` button on ESP32) | Hold **3 seconds** anytime to clear Wi-Fi & open `PLAS-Tank-Setup` | — | `PIN_BOOT_BTN = 0` (`WIFI_RESET_HOLD_MS = 3000`) |

### Tank Placement & Power Rules (Per Supervisor Mr. Nizar)
1. **Always use the 5V 2A DC power adapter in operation:** Laptop USB ports cannot reliably supply peak ESP32 Wi-Fi TX + LCD backlight + 3 sensor boards simultaneously. Only plug Micro-USB (**must be a data cable**, not a charge-only cable) for initial USB flashing, then unplug USB and run on 5V 2A DC.
2. **Probe Spacing Clearances in the Tank:**
   - Keep **PH-4502C** and **Turbidity** probes **$\ge 10\text{–}15\text{ cm}$ apart** and away from direct airstone/skimmer micro-bubble plumes (bubbles scatter the optical turbidity beam and cause false high NTU spikes).
   - Submerge only the optical U-fork / BNC bulb tip per probe rating (seal the top cable gland of the Turbidity probe above the waterline unless potted waterproof).
   - Keep BNC pH coaxial cable away from AC pump power cords to prevent 50 Hz electromagnetic noise on `GPIO 34`.

---

## 2. Field Wi-Fi Provisioning (Normal Wi-Fi, Hotspot, & Campus `TelU-Connect` SSO)

No recompiling or USB cable is ever required to change Wi-Fi networks:

1. **Automatic Fallback:** When powered on DC, the ESP32 tries the last saved Wi-Fi for 14 seconds. If that Wi-Fi is out of range (e.g., moving from Home to Campus), it **automatically** opens a WPA2-protected setup hotspot:
   - **SSID:** `PLAS-Tank-Setup`
   - **Password:** `plastank2026`
   - **Portal URL:** `http://192.168.4.1`
   - *(Printable enclosure lid sticker: [`blynk/PLAS-Tank-Setup-QR-Sticker.png`](../blynk/PLAS-Tank-Setup-QR-Sticker.png))*
2. **Manual Switch Anytime:** If the old Wi-Fi is still in range and you want to switch to a different Wi-Fi, hold the **`BOOT` button** on the ESP32 for **3 seconds** until the LCD displays `Scan QR / Join: PLAS-Tank-Setup`.
3. **Inside `http://192.168.4.1` → Tap `Configure WiFi` (2.4 GHz networks only):**
   - **Home Wi-Fi / Phone Hotspot / `TelU-IOT`:** Pick SSID, enter Wi-Fi Password, **leave `SSO Username` BLANK**, tap **Save**.
   - **Campus WPA2-Enterprise (`TelU-Connect` / `TelU-Guest` / `eduroam`):** Pick SSID, enter your **SSO Password** in the Password box, enter your **SSO Username** in `SSO Username`, tap **Save**. The firmware automatically authenticates via `WPA2_AUTH_PEAP`.

> **2.4 GHz Note:** All ESP32-WROOM-32 radios support **2.4 GHz (`802.11 b/g/n`)** only. When using a phone hotspot, enable *"Maximize Compatibility"* (iPhone) or select the **2.4 GHz** band (Android).

---

## 3. Flashing Workflow A — 1-Command Python CLI (Recommended for Informatics & EE)

We built [`blynk/build_and_flash.py`](../blynk/build_and_flash.py) to automate `secrets.h` generation, `min_spiffs` partition compilation, USB upload, and **wireless `ArduinoOTA` upload**.

### Prerequisites (One-Time on Windows/macOS/Linux)
1. Install **Python 3.10+** and **[`arduino-cli`](https://arduino.github.io/arduino-cli/)**.
2. Install the ESP32 core and required libraries via `arduino-cli`:
   ```powershell
   arduino-cli core update-index
   arduino-cli core install esp32:esp32@4.0.0
   arduino-cli lib install "Blynk@1.4.0" "WiFiManager@2.0.17" "OneWire@2.3.8" "DallasTemperature@4.1.0" "LiquidCrystal I2C@1.1.2"
   ```
3. If using USB for the first time, install the **[Silicon Labs CP210x USB-to-UART VCP Driver](https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers)** so the board enumerates as `COMx`.

### Step 1 — Fill in `blynk/config.py`
```powershell
cd seal
Copy-Item blynk/config.example.py blynk/config.py
```
Edit `blynk/config.py` (gitignored) with your default 2.4 GHz Wi-Fi and Blynk credentials (`TMPL6aoJCr13W`, `https://sgp1.blynk.cloud`, and 32-char `BLYNK_AUTH_TOKEN`).

### Step 2 — Flash Over USB (First Time Only)
```powershell
python blynk/build_and_flash.py --port COM5
```

### Step 3 — Flash Wirelessly Over Wi-Fi (`ArduinoOTA` — No Opening the Box!)
Once `seal_esp32_blynk.ino` is on the ESP32, **you never need to unscrew the box or plug in USB again**. Connect both your laptop and the ESP32 to the same **2.4 GHz hotspot or home router** *(note: campus `TelU-Connect` blocks peer-to-peer LAN traffic via AP isolation, so use a phone hotspot for OTA updates)* and run:
```powershell
python blynk/build_and_flash.py --ota plas-tank.local
```
- **OTA Hostname:** `plas-tank.local` (auto-discovered via mDNS + ARP MAC `cc:7b:5c:f1:5e:dc`)
- **OTA Password:** `plastank2026` (PBKDF2-HMAC-SHA256 authenticated; override via `--ota-password`)

---

## 4. Flashing Workflow B — Standard Arduino IDE (`.ino`) for EE Team

If the Electrical Engineering team prefers opening the `.ino` sketch directly in **Arduino IDE 2.x** without Python:

1. **Open the Sketch:**
   Open [`blynk/arduino/seal_esp32_blynk/seal_esp32_blynk.ino`](../blynk/arduino/seal_esp32_blynk/seal_esp32_blynk.ino) in Arduino IDE.
2. **Create `secrets.h` in the Same Folder (`blynk/arduino/seal_esp32_blynk/secrets.h`):**
   *(This file is gitignored so tokens are never pushed to GitHub.)*
   ```cpp
   #pragma once
   #define BLYNK_TEMPLATE_ID   "TMPL6aoJCr13W"
   #define BLYNK_TEMPLATE_NAME "SEAL Tank"
   #define BLYNK_AUTH_TOKEN    "PASTE_YOUR_BLYNK_AUTH_TOKEN"

   static const char* WIFI_SSID         = "Your_2.4GHz_WiFi";
   static const char* WIFI_PASS         = "Your_WiFi_Password";
   static const char* WIFI_SSO_USER     = ""; // Optional: TelU SSO username
   static const char* BLYNK_SERVER_HOST = "sgp1.blynk.cloud";
   static const char* SEAL_API_URL      = "http://localhost:3000/api/readings";
   #define ENABLE_DIRECT_SEAL_POST 0
   ```
3. **Install Libraries in Arduino IDE Library Manager:**
   - `Blynk` by Volodymyr Shymanskyy (`v1.4.0`)
   - `WiFiManager` by tzapu (`v2.0.17`)
   - `OneWire` by Jim Studt (`v2.3.8`)
   - `DallasTemperature` by Miles Burton (`v4.1.0`)
   - `LiquidCrystal I2C` by Frank de Brabander (`v1.1.2`)
4. **Select Board & Partition Scheme (CRITICAL for OTA):**
   - **Tools → Board:** `esp32` → `ESP32 Dev Module`
   - **Tools → Partition Scheme:** `Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS)`
   - **Tools → Port:** Select `COMx` (USB) **or** `plas-tank at <IP>` under Network Ports (when uploading wirelessly; enter password `plastank2026` when prompted).
5. Click **Upload**.

---

## 5. Probe Calibration Guide (pH & Turbidity)

### A. Calibrating the `PH-4502C` Probe
If pH reads high/low in neutral water (e.g., `8.7 pH` in tap water instead of `~7.0 pH`), choose either hardware trimmer calibration or 1-line firmware offset calibration:
- **Hardware Trimmer (No Re-flash):** Rinse the BNC glass bulb in distilled water, dip into **pH 7.00 (or 6.86) buffer solution**, wait 60 seconds, and gently turn the **blue potentiometer closest to the BNC connector** on the green `PH-4502C` board until the LCD reads `pH:7.00` (or `6.86`).
- **Firmware Offset (Via Wireless OTA):** Adjust `PH_NEUTRAL_VOLTS` and `PH_SLOPE_V_PER_PH` at the top of [`seal_esp32_blynk.ino`](../blynk/arduino/seal_esp32_blynk/seal_esp32_blynk.ino):
  ```cpp
  static const float PH_NEUTRAL_VOLTS  = 2.50f;  // Sensor volts at pH 7.00
  static const float PH_SLOPE_V_PER_PH = -0.18f; // Volts per pH unit
  ```
  Then push wirelessly with `python blynk/build_and_flash.py --ota`.

### B. Calibrating the `Turbidity Red Board`
Clean water voltage varies between boards (`~3.05 V` on our physical board after the `1.515x` divider). If clean seawater reads above `1.0 NTU`:
1. Place the optical probe in clean, bubble-free filtered water and check `[PLAS 5s] ... Turb=... NTU (V=x.xxV)` on Serial (`115200` baud) or adjust `TURB_CLEAR_VOLTS` in [`seal_esp32_blynk.ino`](../blynk/arduino/seal_esp32_blynk/seal_esp32_blynk.ino):
   ```cpp
   static const float TURB_CLEAR_VOLTS = 3.05f; // Voltage in clean water (~0.5 NTU)
   static const float TURB_OPAQUE_VOLTS = 1.20f;
   ```
2. Run `python blynk/build_and_flash.py --ota`.

---

## 6. Alternative Firmware Templates Included in `blynk/`

- **Option 2 — BLE Blynk App Pairing (`blynk/arduino/seal_esp32_edgent/`):** Uses `Blynk.Edgent` (`NimBLE`) for Bluetooth provisioning inside the Blynk mobile app (`python blynk/build_and_flash.py --edgent --port COM5`). *Note: `Blynk.Edgent` does not support campus WPA2-Enterprise (`TelU-Connect`), which is why `seal_esp32_blynk.ino` is the production default.*
- **Option 3 — MicroPython MQTT (`blynk/micropython/`):** Pure Python `umqtt.simple` firmware (`main.py`, `blynk_mqtt.py`, `sensors.py`) if EE prefers running MicroPython on a second ESP32 node.
