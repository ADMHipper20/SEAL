# PLAS — Blynk Bridge, QR Provisioning & ESP32 Firmware (`seal/blynk/`)

This folder contains the production ESP32 C++ firmware, wireless `ArduinoOTA` flasher, printable QR provisioning sticker generator, MicroPython MQTT alternative, and zero-flag Blynk → PLAS bridge runner.

For full wiring diagrams, calibration instructions, and Arduino IDE setup for the Electrical Engineering (EE) team, read **[`../docs/GUIDEBOOK_ESP32_AND_EE_HANDOFF.md`](../docs/GUIDEBOOK_ESP32_AND_EE_HANDOFF.md)**.

---

## Folder Contents

```text
seal/blynk/
├── config.example.py                # Safe tracked credential template
├── config.py                        # Local Wi-Fi, SSO & Blynk secrets (gitignored)
├── bridge_runner.py                 # Polls Blynk -> POST /api/readings using config.py
├── build_and_flash.py               # USB (--port COM5) & Wireless (--ota) build/flash CLI
├── generate_qr_sticker.py           # Generates 300-DPI printable WPA2 QR sticker
├── PLAS-Tank-Setup-QR-Sticker.png   # Printable enclosure QR sticker (SSID: PLAS-Tank-Setup)
├── arduino/
│   ├── seal_esp32_blynk/
│   │   └── seal_esp32_blynk.ino     # Production firmware (Secured Portal + TelU SSO + LCD + OTA)
│   └── seal_esp32_edgent/           # Optional BLE Blynk.Edgent firmware (--edgent)
└── micropython/                     # Optional MicroPython MQTT firmware
    ├── main.py
    ├── blynk_mqtt.py
    └── sensors.py
```

---

## Quick Commands (Run from `seal/`)

```powershell
# 1. Create your local gitignored config
Copy-Item blynk/config.example.py blynk/config.py

# 2. Flash ESP32 via USB (first time only)
python blynk/build_and_flash.py --port COM5

# 3. Flash ESP32 wirelessly via ArduinoOTA (on same 2.4 GHz hotspot/router, no USB needed!)
python blynk/build_and_flash.py --ota plas-tank.local

# 4. Regenerate printable QR sticker if AP name/password changes
python blynk/generate_qr_sticker.py

# 5. Diagnose Blynk connection & run live 5-second local bridge
python blynk/bridge_runner.py --diagnose
python blynk/bridge_runner.py

# 6. Archive bench-test CSV before real lobster tank deployment
python blynk/bridge_runner.py --reset-live
```
