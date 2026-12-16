/*
 * SEAL — ESP32-WROOM-32 Direct-ADC 3-Sensor Firmware
 * Sensors + 16x2 I2C LCD + WiFiManager ("SEAL-Tank-Setup") + WPA2-Enterprise SSO + Blynk.Cloud
 *
 * Supports BOTH:
 *   1. Standard WPA2-PSK 2.4 GHz Wi-Fi / Hotspots / `TelU-IOT` (leave SSO Username blank)
 *   2. Campus WPA2-Enterprise 802.1X PEAP/MSCHAPv2 (`TelU-Connect`, `TelU-Guest`, `eduroam`)
 *      by entering your Telkom SSO Username + SSO Password in `SEAL-Tank-Setup` (http://192.168.4.1)!
 *
 * Physical Enclosure Pin Map (verified live on COM5):
 *   - 16x2 I2C LCD:    SDA = GPIO 21, SCL = GPIO 22 (0x27 / 0x3F)
 *   - DS18B20 Temp:    Auto-scans GPIO [4, 16, ...] (GPIO 4) -> V0 (`temperature_c`)
 *   - PH-4502C pH:     GPIO 34 (P34, ADC1_CH6)               -> V1 (`ph`)
 *   - Turbidity Red:   GPIO 35 (P35, ADC1_CH7)               -> V2 (`turbidity_ntu`)
 *   - Wi-Fi Reset:     Hold BOOT (GPIO 0) for 3 seconds to open `SEAL-Tank-Setup` portal
 */

#include "secrets.h"

#define BLYNK_PRINT Serial

#include <WiFi.h>
#include <WiFiManager.h>
#include <Preferences.h>
#include <ArduinoOTA.h>
#include <HTTPClient.h>
#include <BlynkSimpleEsp32.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

#ifndef WIFI_SSO_USER
#define WIFI_SSO_USER ""
#endif

// ---------------- Pin Defaults (verified live via COM5 ADC scan) ----------------
static const int PIN_PH_ADC   = 34;
static const int PIN_TURB_ADC = 35;
static int       pinDs18b20   = -1;
static const int PIN_I2C_SDA  = 21;
static const int PIN_I2C_SCL  = 22;
static const int PIN_BOOT_BTN = 0;

// ---------------- WiFiManager Portal & Password-Protected ArduinoOTA ----------------
static const char*         SETUP_AP_NAME       = "PLAS-Tank-Setup";
static const char*         SETUP_AP_PASS       = "plastank2026";
static const char*         OTA_HOSTNAME        = "plas-tank";
static const char*         OTA_PASSWORD        = "plastank2026";
static const unsigned int  PORTAL_TIMEOUT_SEC  = 240; // 4 minutes to enter SSID/SSO, then runs offline
static const unsigned long BOOT_HOLD_MS        = 3000;
static const char*         PREF_NAMESPACE      = "seal_wifi";

// ---------------- Calibration Constants ----------------
static const float PH_VOLT_SCALE     = 1.50f;
static const float PH_NEUTRAL_VOLTS  = 2.50f;
static const float PH_SLOPE_V_PER_PH = 0.18f;
static const float TURB_VOLT_SCALE   = 1.515f;
// Measured on this physical Turbidity Red Board: clean water = ~3.05 V, blocked/opaque = ~0.80 V
static const float TURB_CLEAR_VOLTS  = 3.05f;
static const float TURB_DARK_VOLTS   = 0.80f;

static const unsigned long PUBLISH_INTERVAL_MS = 5000;
static const unsigned long WIFI_RETRY_MS       = 25000;

// ---------------- Globals ----------------
OneWire*           oneWirePtr  = nullptr;
DallasTemperature* ds18b20Ptr  = nullptr;
LiquidCrystal_I2C* lcdPtr      = nullptr;
BlynkTimer         timer;
Preferences        prefs;

String savedSsid    = "";
String savedPass    = "";
String savedSsoUser = "";

unsigned long lastWifiAttemptMs = 0;
unsigned long bootPressStartMs  = 0;
bool          blynkConfigured   = false;
bool          otaInitialized    = false;

// ---------------- Helpers ----------------
void showLcdMessage(const char* line0, const char* line1) {
  if (lcdPtr == nullptr) return;
  char buf0[17];
  char buf1[17];
  snprintf(buf0, sizeof(buf0), "%-16.16s", line0);
  snprintf(buf1, sizeof(buf1), "%-16.16s", line1);
  lcdPtr->setCursor(0, 0);
  lcdPtr->print(buf0);
  lcdPtr->setCursor(0, 1);
  lcdPtr->print(buf1);
}

void loadSavedWifiPrefs() {
  prefs.begin(PREF_NAMESPACE, true);
  savedSsid    = prefs.getString("ssid", "");
  savedPass    = prefs.getString("pass", "");
  savedSsoUser = prefs.getString("sso", "");
  prefs.end();

  // Seed initial defaults from config.py / secrets.h if NVS is empty
  if (savedSsid.length() == 0 && strlen(WIFI_SSID) > 0) {
    savedSsid    = String(WIFI_SSID);
    savedPass    = String(WIFI_PASS);
    savedSsoUser = String(WIFI_SSO_USER);
  }
}

void saveWifiPrefs(const String& ssid, const String& pass, const String& ssoUser) {
  prefs.begin(PREF_NAMESPACE, false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.putString("sso", ssoUser);
  prefs.end();
  savedSsid    = ssid;
  savedPass    = pass;
  savedSsoUser = ssoUser;
}

void clearWifiPrefs() {
  prefs.begin(PREF_NAMESPACE, false);
  prefs.clear();
  prefs.end();
  savedSsid    = "";
  savedPass    = "";
  savedSsoUser = "";
}

float readAveragedAdcVolts(int pin, int samples = 16) {
  long sumMv = 0;
  for (int i = 0; i < samples; i++) {
    sumMv += analogReadMilliVolts(pin);
    delay(3);
  }
  return (sumMv / (float)samples) / 1000.0f;
}

int readAveragedAdcRaw(int pin, int samples = 16) {
  long sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += analogRead(pin);
    delay(2);
  }
  return (int)(sum / samples);
}

float turbidityVoltsToNtu(float v) {
  // Calibrated to this physical Turbidity Red Board:
  //   >= 3.05 V (clean water) -> 0.5 NTU (Optimal <= 5.0 NTU)
  //   ~2.90 V   (hazy water)  -> ~5.8 NTU (Warning)
  //   <= 2.65 V (dirty water) -> >= 23 NTU (Critical)
  if (v >= TURB_CLEAR_VOLTS) return 0.5f;
  float drop = (TURB_CLEAR_VOLTS - v) / (TURB_CLEAR_VOLTS - TURB_DARK_VOLTS);
  if (drop < 0.0f) drop = 0.0f;
  if (drop > 1.0f) drop = 1.0f;
  return 0.5f + 50.0f * drop + 450.0f * drop * drop;
}

void detectI2cLcd() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  const uint8_t candidates[] = { 0x27, 0x3F };
  for (uint8_t addr : candidates) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("[LCD] Detected I2C LCD at 0x%02X\n", addr);
      lcdPtr = new LiquidCrystal_I2C(addr, 16, 2);
      lcdPtr->init();
      lcdPtr->backlight();
      lcdPtr->clear();
      showLcdMessage("PLAS Tank IoT", "Starting WiFi...");
      return;
    }
  }
  Serial.println("[LCD] No I2C LCD detected at 0x27/0x3F (continuing without LCD)");
}

void detectDs18b20() {
  const int candidates[] = { 4, 16, 17, 15, 2, 13, 14, 25, 26, 27 };
  for (int pin : candidates) {
    OneWire* ow = new OneWire(pin);
    DallasTemperature* dt = new DallasTemperature(ow);
    dt->begin();
    if (dt->getDeviceCount() > 0) {
      pinDs18b20 = pin;
      oneWirePtr = ow;
      ds18b20Ptr = dt;
      Serial.printf("[DS18B20] Found %d probe(s) on GPIO %d\n", dt->getDeviceCount(), pin);
      return;
    }
    delete dt;
    delete ow;
  }
  Serial.println("[DS18B20] Probe not found on standard pins (will report null per Rule R10)");
}

void initAdcPins() {
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PH_ADC, ADC_11db);
  analogSetPinAttenuation(PIN_TURB_ADC, ADC_11db);
  Serial.printf("[ADC] Locked: GPIO %d = pH (PH-4502C), GPIO %d = Turbidity (Red Board)\n",
                PIN_PH_ADC, PIN_TURB_ADC);
}

void initArduinoOta() {
  if (otaInitialized || WiFi.status() != WL_CONNECTED) return;
  ArduinoOTA.setHostname(OTA_HOSTNAME);
  ArduinoOTA.setPassword(OTA_PASSWORD);
  ArduinoOTA.setTimeout(15000);
  static unsigned int lastOtaPct = 999;
  ArduinoOTA.onStart([]() {
    lastOtaPct = 999;
    if (blynkConfigured && Blynk.connected()) {
      Blynk.disconnect();
    }
    Serial.println("[OTA] Firmware update starting...");
    showLcdMessage("PLAS OTA Update", "Receiving FW...");
  });
  ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
    unsigned int pct = (progress * 100) / (total ? total : 1);
    if (lastOtaPct == 999 || pct >= lastOtaPct + 10 || pct == 100) {
      lastOtaPct = pct;
      char buf[17];
      snprintf(buf, sizeof(buf), "Progress: %3u%%", pct);
      showLcdMessage("PLAS OTA Update", buf);
    }
  });
  ArduinoOTA.onEnd([]() {
    Serial.println("\n[OTA] Update complete! Rebooting...");
    showLcdMessage("PLAS OTA Done!", "Rebooting...");
  });
  ArduinoOTA.onError([](ota_error_t error) {
    Serial.printf("[OTA] Error[%u]\n", error);
    showLcdMessage("PLAS OTA Error", "Retry OTA");
  });
  ArduinoOTA.begin();
  otaInitialized = true;
  Serial.printf("[OTA] Ready! Hostname: %s.local | IP: %s (Password Protected)\n",
                OTA_HOSTNAME, WiFi.localIP().toString().c_str());
}

void startBlynkIfConnected() {
  if (WiFi.status() == WL_CONNECTED) {
    WiFi.setSleep(false);
    if (!blynkConfigured) {
      Serial.printf("[WiFi] Connected to '%s' | IP: %s | RSSI: %d dBm\n",
                    WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(), WiFi.RSSI());
      showLcdMessage("WiFi Connected!", WiFi.localIP().toString().c_str());
      Blynk.config(BLYNK_AUTH_TOKEN, BLYNK_SERVER_HOST, 80);
      blynkConfigured = true;
    }
    initArduinoOta();
    if (!Blynk.connected()) {
      Blynk.connect(3000);
    }
  }
}

bool tryConnectCurrentPrefs(unsigned long timeoutMs) {
  if (savedSsid.length() == 0) return false;

  WiFi.disconnect(true);
  delay(150);
  WiFi.mode(WIFI_STA);

  if (savedSsoUser.length() > 0) {
    Serial.printf("[WiFi] Connecting via WPA2-Enterprise (PEAP/SSO) to '%s' as '%s'...\n",
                  savedSsid.c_str(), savedSsoUser.c_str());
    showLcdMessage("SSO Connecting..", savedSsid.c_str());
    WiFi.begin(
      savedSsid.c_str(),
      WPA2_AUTH_PEAP,
      savedSsoUser.c_str(),
      savedSsoUser.c_str(),
      savedPass.c_str()
    );
  } else {
    Serial.printf("[WiFi] Connecting via WPA2-PSK to '%s'...\n", savedSsid.c_str());
    showLcdMessage("Connecting WiFi", savedSsid.c_str());
    WiFi.begin(savedSsid.c_str(), savedPass.c_str());
  }

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - start) < timeoutMs) {
    delay(250);
  }

  if (WiFi.status() == WL_CONNECTED) {
    startBlynkIfConnected();
    return true;
  }

  Serial.printf("[WiFi] Connection to '%s' timed out (status=%d).\n",
                savedSsid.c_str(), (int)WiFi.status());
  WiFi.disconnect(true);
  delay(150);
  return false;
}

void launchSetupPortal(bool clearFirst) {
  if (clearFirst) {
    Serial.println("[WiFiManager] Clearing saved Wi-Fi / SSO credentials...");
    clearWifiPrefs();
    blynkConfigured = false;
  }

  WiFiManager wm;
  if (clearFirst) {
    wm.resetSettings();
  }

  char ssoDefault[65];
  snprintf(ssoDefault, sizeof(ssoDefault), "%s", savedSsoUser.c_str());

  WiFiManagerParameter ssoHint(
    "<p style='font-size:12px;color:#555;margin:8px 0 4px;'>"
    "<b>Campus SSO (TelU-Connect / TelU-Guest / eduroam):</b> Enter your SSO Username below and SSO Password above. "
    "Leave SSO Username <b>blank</b> for normal Wi-Fi or hotspots.</p>"
  );
  WiFiManagerParameter ssoUserParam(
    "sso_user",
    "SSO Username (optional — TelU-Connect / eduroam)",
    ssoDefault,
    64
  );

  wm.addParameter(&ssoHint);
  wm.addParameter(&ssoUserParam);

  // Let our unified connector handle both WPA2-PSK and WPA2-Enterprise PEAP cleanly
  wm.setSaveConnect(false);
  wm.setBreakAfterConfig(true);
  wm.setConfigPortalTimeout(PORTAL_TIMEOUT_SEC);

  bool formSubmitted = false;
  String capturedSsid = "";
  String capturedPass = "";

  wm.setAPCallback([](WiFiManager* myWm) {
    Serial.println("========================================");
    Serial.printf("[WiFiManager] Scan QR Sticker or Join Wi-Fi: '%s'\n", myWm->getConfigPortalSSID().c_str());
    Serial.printf("[WiFiManager] Open http://%s -> Choose Wi-Fi (+ optional TelU SSO Username)\n",
                  WiFi.softAPIP().toString().c_str());
    Serial.println("========================================");
    showLcdMessage("Scan QR / Join:", SETUP_AP_NAME);
  });

  wm.setPreSaveConfigCallback([&]() {
    if (wm.server) {
      if (wm.server->hasArg("s")) capturedSsid = wm.server->arg("s");
      if (wm.server->hasArg("p")) capturedPass = wm.server->arg("p");
    }
    formSubmitted = true;
  });

  // Immediately exit the portal once WiFiManager finishes sending the "Credentials Saved" page
  wm.setSaveConfigCallback([&]() {
    wm.stopConfigPortal();
  });

  wm.startConfigPortal(SETUP_AP_NAME, SETUP_AP_PASS);

  if (formSubmitted) {
    String capturedSso = String(ssoUserParam.getValue());
    capturedSsid.trim();
    capturedSso.trim();

    if (capturedSsid.length() > 0) {
      // If user left password blank when updating SSO username on same SSID, preserve previous password
      if (capturedPass.length() == 0 && capturedSsid == savedSsid) {
        capturedPass = savedPass;
      }
      Serial.printf("[WiFiManager] Saved SSID='%s' | Mode=%s\n",
                    capturedSsid.c_str(),
                    capturedSso.length() > 0 ? ("WPA2-Enterprise SSO (" + capturedSso + ")").c_str() : "WPA2-PSK");
      saveWifiPrefs(capturedSsid, capturedPass, capturedSso);
      unsigned long waitMs = capturedSso.length() > 0 ? 20000UL : 14000UL;
      tryConnectCurrentPrefs(waitMs);
    }
  }
}

void connectWifiOnBoot() {
  loadSavedWifiPrefs();
  if (savedSsid.length() > 0) {
    unsigned long waitMs = savedSsoUser.length() > 0 ? 20000UL : 14000UL;
    if (tryConnectCurrentPrefs(waitMs)) {
      return;
    }
  }

  Serial.println("[WiFi] Saved Wi-Fi unavailable -> Opening SEAL-Tank-Setup portal...");
  launchSetupPortal(false);
}

void checkBootButtonForWifiReset() {
  if (digitalRead(PIN_BOOT_BTN) == LOW) {
    if (bootPressStartMs == 0) {
      bootPressStartMs = millis();
    } else if (millis() - bootPressStartMs >= BOOT_HOLD_MS) {
      bootPressStartMs = 0;
      showLcdMessage("WiFi Reset!", SETUP_AP_NAME);
      launchSetupPortal(true);
    }
  } else {
    bootPressStartMs = 0;
  }
}

void ensureWifiAndBlynk() {
  if (WiFi.status() == WL_CONNECTED) {
    startBlynkIfConnected();
    return;
  }

  unsigned long now = millis();
  if (now - lastWifiAttemptMs >= WIFI_RETRY_MS && savedSsid.length() > 0) {
    lastWifiAttemptMs = now;
    Serial.println("[WiFi] Background reconnect attempt (hold BOOT 3s for SEAL-Tank-Setup)...");
    unsigned long waitMs = savedSsoUser.length() > 0 ? 16000UL : 10000UL;
    tryConnectCurrentPrefs(waitMs);
  }
}

void readAndPublish() {
  // 1. Temperature (DS18B20)
  float tempC = 0.0f;
  bool tempOk = false;
  if (ds18b20Ptr != nullptr) {
    ds18b20Ptr->requestTemperatures();
    tempC = ds18b20Ptr->getTempCByIndex(0);
    tempOk = (tempC != DEVICE_DISCONNECTED_C && tempC >= -5.0f && tempC <= 60.0f);
  }

  // 2. pH (PH-4502C on GPIO 34)
  float phAdcVolts = readAveragedAdcVolts(PIN_PH_ADC, 16);
  float phVolts = phAdcVolts * PH_VOLT_SCALE;
  float phVal = 7.0f + (PH_NEUTRAL_VOLTS - phVolts) / PH_SLOPE_V_PER_PH;
  bool phOk = (phAdcVolts >= 0.05f && phVal >= 0.0f && phVal <= 14.0f);

  // 3. Turbidity (Red Board on GPIO 35)
  int turbRaw = readAveragedAdcRaw(PIN_TURB_ADC, 16);
  float turbAdcVolts = readAveragedAdcVolts(PIN_TURB_ADC, 16);
  float turbScaledVolts = turbAdcVolts * TURB_VOLT_SCALE;
  float turbNtu = turbidityVoltsToNtu(turbScaledVolts);
  bool turbOk = (turbAdcVolts >= 0.05f);

  Serial.println("----------------------------------------");
  Serial.printf("Temp (GPIO %d)  : %s C\n", pinDs18b20, tempOk ? String(tempC, 2).c_str() : "null");
  Serial.printf("pH   (GPIO %d)  : %s (%.3f V)\n", PIN_PH_ADC, phOk ? String(phVal, 2).c_str() : "null", phVolts);
  Serial.printf("Turb (GPIO %d)  : %s NTU (raw=%d, V=%.3f V)\n",
                PIN_TURB_ADC, turbOk ? String(turbNtu, 1).c_str() : "null", turbRaw, turbScaledVolts);
  Serial.printf("Network         : WiFi=%s (%s) | Blynk=%s\n",
                WiFi.status() == WL_CONNECTED ? WiFi.SSID().c_str() : "DISCONNECTED",
                WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "-",
                Blynk.connected() ? "ONLINE" : "OFFLINE");

  if (lcdPtr != nullptr) {
    char line0[17];
    char line1[17];
    snprintf(line0, sizeof(line0), "T:%4.1f pH:%4.2f %c",
             tempOk ? tempC : 0.0f,
             phOk ? phVal : 0.0f,
             Blynk.connected() ? '*' : ' ');
    snprintf(line1, sizeof(line1), "NTU:%4.1f %-6s",
             turbOk ? turbNtu : 0.0f,
             Blynk.connected() ? "ONLINE" : (WiFi.status() == WL_CONNECTED ? "BLYNK" : "NOWIFI"));
    showLcdMessage(line0, line1);
  }

  if (Blynk.connected()) {
    if (tempOk) Blynk.virtualWrite(V0, tempC);
    if (phOk)   Blynk.virtualWrite(V1, phVal);
    if (turbOk) Blynk.virtualWrite(V2, turbNtu);
  }

  #if ENABLE_DIRECT_SEAL_POST
  if (WiFi.status() == WL_CONNECTED && (tempOk || phOk || turbOk)) {
    String payload = "{";
    payload += "\"temperature_c\":" + (tempOk ? String(tempC, 2) : String("null")) + ",";
    payload += "\"ph\":"            + (phOk   ? String(phVal, 2) : String("null")) + ",";
    payload += "\"turbidity_ntu\":" + (turbOk ? String(turbNtu, 2) : String("null"));
    payload += "}";

    HTTPClient http;
    http.begin(SEAL_API_URL);
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(payload);
    Serial.printf("[SEAL Direct POST] HTTP %d | %s\n", code, payload.c_str());
    http.end();
  }
  #endif
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT_BTN, INPUT_PULLUP);
  delay(300);

  Serial.println("\n========================================");
  Serial.println("  PLAS ESP32 — Secured WiFi + SSO + OTA");
  Serial.println("========================================");

  detectI2cLcd();
  detectDs18b20();
  initAdcPins();
  connectWifiOnBoot();

  timer.setInterval(PUBLISH_INTERVAL_MS, readAndPublish);
  timer.setTimeout(1500L, readAndPublish);
}

void loop() {
  checkBootButtonForWifiReset();
  ensureWifiAndBlynk();
  if (otaInitialized && WiFi.status() == WL_CONNECTED) {
    ArduinoOTA.handle();
  }
  if (blynkConfigured && WiFi.status() == WL_CONNECTED) {
    Blynk.run();
  }
  timer.run();
}
