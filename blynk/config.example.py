"""
SEAL Blynk & Hardware Configuration Template.

Copy this file to `seal/blynk/config.py` and fill in your values.
`seal/blynk/config.py` is gitignored so your Wi-Fi password and Blynk Auth Token
are never accidentally committed to Git.
"""

# ------------------------------------------------------------------
# 1. Wi-Fi Credentials (ESP32 requires 2.4 GHz Wi-Fi)
# ------------------------------------------------------------------
WIFI_SSID = "YOUR_2.4GHZ_WIFI_SSID"
WIFI_PASS = "YOUR_WIFI_PASSWORD"
# Optional: For TelU-Connect / TelU-Guest / eduroam WPA2-Enterprise SSO, set your SSO username (leave "" for normal Wi-Fi)
WIFI_SSO_USER = ""

# ------------------------------------------------------------------
# 2. Blynk.Cloud Device Credentials (from Blynk.Console -> Device Info)
# ------------------------------------------------------------------
BLYNK_TEMPLATE_ID = "TMPLxxxxxxxx"
BLYNK_TEMPLATE_NAME = "SEAL Tank"
BLYNK_AUTH_TOKEN = "YOUR_BLYNK_AUTH_TOKEN"

# Regional Blynk server:
#   - Global / default: "blynk.cloud" (HTTP: "https://blynk.cloud")
#   - Singapore / Indonesia: "sgp1.blynk.cloud" (HTTP: "https://sgp1.blynk.cloud")
BLYNK_MQTT_BROKER = "blynk.cloud"
BLYNK_HTTP_SERVER = "https://blynk.cloud"

# ------------------------------------------------------------------
# 3. 3-Sensor Virtual Pin Mapping (Decision D7: Temp, pH, Turbidity)
# ------------------------------------------------------------------
PIN_TEMPERATURE = "v0"   # DS18B20 (°C)
PIN_PH = "v1"            # PH-4502C via ADS1115 (pH)
PIN_TURBIDITY = "v2"     # Turbidity Red Board via ADS1115 (NTU)

# ------------------------------------------------------------------
# 4. SEAL Next.js Ingestion Endpoint (`POST /api/readings`)
# ------------------------------------------------------------------
# For the PC bridge runner (`python blynk/bridge_runner.py`), keep localhost:3000.
# For direct ESP32 dual-push over LAN, set your laptop's LAN IP (e.g. http://192.168.137.1:3000/api/readings).
SEAL_API_URL = "http://localhost:3000/api/readings"

# Polling / publish interval in seconds (5s for live demo, 300s for 2-week tank logging)
PUBLISH_INTERVAL_SECONDS = 5
