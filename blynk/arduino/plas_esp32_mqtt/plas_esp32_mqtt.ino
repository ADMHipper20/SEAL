/**
 * PLAS — Precision Lobster Aquaculture System (100% Blynk-Free MQTT Firmware)
 *
 * Self-Hosted Mosquitto MQTT Edition (Zero Cloud Message Quotas, Zero Blynk Token!)
 * Hardware (Audited Enclosure):
 *   - ESP32-WROOM-32 (CP2102, 5V 2A DC recommended)
 *   - DS18B20 Waterproof Temp -> GPIO 4 (1-Wire)
 *   - PH-4502C + BNC          -> GPIO 34 (12-bit ADC, 1.50x divider)
 *   - Turbidity Red Board     -> GPIO 35 (12-bit ADC, 1.515x divider, 3.05V clear)
 *   - 16x2 I2C LCD            -> GPIO 21 (SDA), GPIO 22 (SCL), 0x27
 *   - BOOT Button             -> GPIO 0 (Hold 3s to open PLAS-Tank-Setup portal)
 *
 * Features:
 *   - Secured WiFiManager Portal (`PLAS-Tank-Setup` / `plastank2026`, 192.168.4.1)
 *   - Supports Normal 2.4 GHz Wi-Fi / Hotspot AND Campus WPA2-Enterprise SSO (`TelU-Connect`)
 *   - Password-Protected Wireless `ArduinoOTA` (`plas-tank.local` / `plastank2026`)
 *   - Publishes strict 3-sensor JSON every 5s to `plas/tank/readings` (Rule R3 & R10 null-safe)
 */

#include "secrets_mqtt.h"
#include <WiFi.h>
#include <ArduinoOTA.h>
#include <PubSubClient.h>
#include <WiFiManager.h>
#include <Preferences.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>
#include <algorithm>

// ---- Hardware Pinout & Calibration (Audited Physical Box) ----
static const int PIN_DS18B20    = 4;
static const int PIN_PH_ADC     = 34;
static const int PIN_TURB_ADC   = 35;
static const int PIN_I2C_SDA    = 21;
static const int PIN_I2C_SCL    = 22;
static const int PIN_BOOT_BTN   = 0;

static const float PH_VOLT_SCALE      = 1.50f;
static const float PH_NEUTRAL_VOLTS   = 2.50f;
static const float PH_SLOPE_V_PER_PH  = -0.18f;

static const float TURB_VOLT_SCALE    = 1.515f;
static const float TURB_CLEAR_VOLTS   = 3.05f;
static const float TURB_OPAQUE_VOLTS  = 1.20f;

static const char* SETUP_AP_NAME      = "PLAS-Tank-Setup";
static const char* SETUP_AP_PASS      = "plastank2026";
static const char* OTA_HOSTNAME       = "plas-tank";
static const char* OTA_PASSWORD       = "plastank2026";
static const unsigned long PUBLISH_INTERVAL_MS = 5000UL;
static const unsigned long WIFI_RESET_HOLD_MS  = 3000UL;
static const int PORTAL_TIMEOUT_SEC            = 180;

OneWire oneWire(PIN_DS18B20);
DallasTemperature tempSensors(&oneWire);
LiquidCrystal_I2C* lcd = nullptr;
Preferences prefs;

WiFiClient espWifiClient;
PubSubClient mqttClient(espWifiClient);

String savedSsid, savedPass, savedSsoUser, savedMqttHost;
bool hasTempProbe = false;
bool otaInitialized = false;
unsigned long lastPublishMs = 0;
unsigned long lastMqttRetryMs = 0;
unsigned long bootBtnDownSince = 0;

void showLcdMessage(const char* line1, const char* line2) {
  if (!lcd) return;
  lcd->clear();
  lcd->setCursor(0, 0);
  lcd->print(line1);
  lcd->setCursor(0, 1);
  lcd->print(line2);
}

void detectI2cLcd() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  const uint8_t addrs[2] = {0x27, 0x3F};
  for (uint8_t addr : addrs) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      lcd = new LiquidCrystal_I2C(addr, 16, 2);
      lcd->init();
      lcd->backlight();
      showLcdMessage("PLAS Tank MQTT", "Booting...");
      Serial.printf("[LCD] Detected I2C LCD at 0x%02X\n", addr);
      return;
    }
  }
}

void loadPrefs() {
  prefs.begin("plas_wifi", true);
  savedSsid     = prefs.getString("ssid", WIFI_SSID);
  savedPass     = prefs.getString("pass", WIFI_PASS);
  savedSsoUser  = prefs.getString("sso",  WIFI_SSO_USER);
  savedMqttHost = prefs.getString("mqtt", MQTT_HOST);
  prefs.end();
  // Always honor a newly compiled MQTT_HOST when switching away from default/old broker
  if (strlen(MQTT_HOST) > 0 && savedMqttHost != MQTT_HOST) {
    savedMqttHost = MQTT_HOST;
  }
}

void savePrefs(const String& ssid, const String& pass, const String& sso, const String& mqttHost) {
  prefs.begin("plas_wifi", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.putString("sso",  sso);
  prefs.putString("mqtt", mqttHost);
  prefs.end();
  savedSsid = ssid;
  savedPass = pass;
  savedSsoUser = sso;
  savedMqttHost = mqttHost;
}

float readMedianAdcVolts(int pin, float scale) {
  const int N = 31;
  uint16_t samples[N];
  for (int i = 0; i < N; i++) {
    samples[i] = analogRead(pin);
    delay(2);
  }
  std::sort(samples, samples + N);
  uint32_t sum = 0;
  for (int i = 5; i < N - 5; i++) sum += samples[i];
  float avgRaw = (float)sum / (float)(N - 10);
  return (avgRaw / 4095.0f) * 3.3f * scale;
}

float readTemperatureC() {
  if (!hasTempProbe) return NAN;
  tempSensors.requestTemperatures();
  float t = tempSensors.getTempCByIndex(0);
  if (t == DEVICE_DISCONNECTED_C || t < -20.0f || t > 80.0f || fabsf(t - 85.0f) < 0.01f) return NAN;
  return t;
}

float readPhValue() {
  float v = readMedianAdcVolts(PIN_PH_ADC, PH_VOLT_SCALE);
  if (v < 0.08f || v > 4.95f) return NAN;
  float ph = 7.0f + ((v - PH_NEUTRAL_VOLTS) / PH_SLOPE_V_PER_PH);
  if (ph < 0.0f || ph > 14.0f) return NAN;
  return ph;
}

float readTurbidityNtu() {
  float v = readMedianAdcVolts(PIN_TURB_ADC, TURB_VOLT_SCALE);
  if (v < 0.05f || v > 4.95f) return NAN;
  if (v >= TURB_CLEAR_VOLTS) return 0.5f;
  float norm = (TURB_CLEAR_VOLTS - v) / max(TURB_CLEAR_VOLTS - TURB_OPAQUE_VOLTS, 0.1f);
  float ntu = 0.5f + norm * norm * 300.0f;
  return constrain(ntu, 0.0f, 3000.0f);
}

void initArduinoOta() {
  if (otaInitialized || WiFi.status() != WL_CONNECTED) return;
  ArduinoOTA.setHostname(OTA_HOSTNAME);
  ArduinoOTA.setPassword(OTA_PASSWORD);
  ArduinoOTA.setTimeout(15000);
  static unsigned int lastPct = 999;
  ArduinoOTA.onStart([]() {
    lastPct = 999;
    mqttClient.disconnect();
    showLcdMessage("PLAS OTA Update", "Receiving FW...");
  });
  ArduinoOTA.onProgress([](unsigned int p, unsigned int t) {
    unsigned int pct = (p * 100) / (t ? t : 1);
    if (lastPct == 999 || pct >= lastPct + 10 || pct == 100) {
      lastPct = pct;
      char buf[17];
      snprintf(buf, sizeof(buf), "Progress: %3u%%", pct);
      showLcdMessage("PLAS OTA Update", buf);
    }
  });
  ArduinoOTA.onEnd([]() { showLcdMessage("PLAS OTA Done!", "Rebooting..."); });
  ArduinoOTA.onError([](ota_error_t) { showLcdMessage("PLAS OTA Error", "Retry OTA"); });
  ArduinoOTA.begin();
  otaInitialized = true;
  Serial.printf("[OTA] Ready: %s.local (%s)\n", OTA_HOSTNAME, WiFi.localIP().toString().c_str());
}

bool tryConnectWifi(unsigned long timeoutMs) {
  if (savedSsid.length() == 0) return false;
  WiFi.disconnect(true);
  delay(150);
  WiFi.mode(WIFI_STA);
  if (savedSsoUser.length() > 0) {
    showLcdMessage("SSO Connecting..", savedSsid.c_str());
    WiFi.begin(savedSsid.c_str(), WPA2_AUTH_PEAP, savedSsoUser.c_str(), savedSsoUser.c_str(), savedPass.c_str());
  } else {
    showLcdMessage("Connecting WiFi", savedSsid.c_str());
    WiFi.begin(savedSsid.c_str(), savedPass.c_str());
  }
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - start) < timeoutMs) delay(250);
  if (WiFi.status() == WL_CONNECTED) {
    WiFi.setSleep(false);
    showLcdMessage("WiFi Connected!", WiFi.localIP().toString().c_str());
    initArduinoOta();
    mqttClient.setServer(savedMqttHost.c_str(), MQTT_PORT);
    return true;
  }
  return false;
}

void launchSetupPortal(bool clearFirst) {
  WiFiManager wm;
  if (clearFirst) wm.resetSettings();
  char ssoBuf[65], mqttBuf[97];
  snprintf(ssoBuf, sizeof(ssoBuf), "%s", savedSsoUser.c_str());
  snprintf(mqttBuf, sizeof(mqttBuf), "%s", savedMqttHost.c_str());

  WiFiManagerParameter ssoParam("sso_user", "SSO Username (blank for normal Wi-Fi)", ssoBuf, 64);
  WiFiManagerParameter mqttParam("mqtt_host", "MQTT Broker Host/IP (e.g. lobsterfarm.cloud)", mqttBuf, 96);
  wm.addParameter(&ssoParam);
  wm.addParameter(&mqttParam);
  wm.setSaveConnect(false);
  wm.setBreakAfterConfig(true);
  wm.setConfigPortalTimeout(PORTAL_TIMEOUT_SEC);

  bool submitted = false;
  String capSsid, capPass;
  wm.setAPCallback([](WiFiManager*) { showLcdMessage("Scan QR / Join:", SETUP_AP_NAME); });
  wm.setSaveConfigCallback([&]() {
    submitted = true;
    capSsid = wm.getWiFiSSID(true);
    capPass = wm.getWiFiPass(true);
    wm.stopConfigPortal();
  });

  wm.startConfigPortal(SETUP_AP_NAME, SETUP_AP_PASS);
  if (submitted && capSsid.length() > 0) {
    String newMqtt = String(mqttParam.getValue());
    newMqtt.trim();
    if (newMqtt.length() == 0) newMqtt = savedMqttHost;
    savePrefs(capSsid, capPass, String(ssoParam.getValue()), newMqtt);
    tryConnectWifi(18000);
  }
}

void ensureMqttConnected() {
  if (WiFi.status() != WL_CONNECTED || mqttClient.connected()) return;
  if (millis() - lastMqttRetryMs < 5000UL) return;
  lastMqttRetryMs = millis();

  String clientId = "plas-esp32-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  bool ok = (strlen(MQTT_USER) > 0)
    ? mqttClient.connect(clientId.c_str(), MQTT_USER, MQTT_PASS)
    : mqttClient.connect(clientId.c_str());

  if (ok) {
    Serial.printf("[MQTT] Connected to %s:%d (topic=%s)\n", savedMqttHost.c_str(), MQTT_PORT, MQTT_TOPIC);
  } else {
    Serial.printf("[MQTT] Connect failed rc=%d (host=%s:%d)\n", mqttClient.state(), savedMqttHost.c_str(), MQTT_PORT);
  }
}

void publishReadings() {
  float temp = readTemperatureC();
  float ph   = readPhValue();
  float turb = readTurbidityNtu();

  char tStr[16], pStr[16], uStr[16];
  if (isnan(temp)) strcpy(tStr, "null"); else snprintf(tStr, sizeof(tStr), "%.2f", temp);
  if (isnan(ph))   strcpy(pStr, "null"); else snprintf(pStr, sizeof(pStr), "%.2f", ph);
  if (isnan(turb)) strcpy(uStr, "null"); else snprintf(uStr, sizeof(uStr), "%.1f", turb);

  char jsonBuf[128];
  snprintf(jsonBuf, sizeof(jsonBuf), "{\"temperature_c\":%s,\"ph\":%s,\"turbidity_ntu\":%s}", tStr, pStr, uStr);

  if (mqttClient.connected()) {
    mqttClient.publish(MQTT_TOPIC, jsonBuf);
  }

  if (lcd) {
    char l1[17], l2[17];
    snprintf(l1, sizeof(l1), "T:%4.1fC pH:%4.2f", isnan(temp) ? 0.0f : temp, isnan(ph) ? 0.0f : ph);
    snprintf(l2, sizeof(l2), "NTU:%4.1f %s", isnan(turb) ? 0.0f : turb, mqttClient.connected() ? "MQTT " : "RETRY");
    showLcdMessage(l1, l2);
  }
  Serial.printf("[PLAS MQTT 5s] %s | mqtt=%s\n", jsonBuf, mqttClient.connected() ? "OK" : "OFFLINE");
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT_BTN, INPUT_PULLUP);
  delay(250);
  detectI2cLcd();

  tempSensors.begin();
  hasTempProbe = (tempSensors.getDeviceCount() > 0);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PH_ADC, ADC_11db);
  analogSetPinAttenuation(PIN_TURB_ADC, ADC_11db);

  loadPrefs();
  if (!tryConnectWifi(14000)) {
    launchSetupPortal(false);
  }
}

void loop() {
  if (digitalRead(PIN_BOOT_BTN) == LOW) {
    if (bootBtnDownSince == 0) bootBtnDownSince = millis();
    if (millis() - bootBtnDownSince >= WIFI_RESET_HOLD_MS) {
      bootBtnDownSince = 0;
      launchSetupPortal(true);
    }
  } else {
    bootBtnDownSince = 0;
  }

  if (otaInitialized && WiFi.status() == WL_CONNECTED) ArduinoOTA.handle();
  ensureMqttConnected();
  mqttClient.loop();

  if (millis() - lastPublishMs >= PUBLISH_INTERVAL_MS) {
    lastPublishMs = millis();
    publishReadings();
  }
}
