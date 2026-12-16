/*
 * SEAL — Official Blynk.Edgent Firmware for ESP32-WROOM-32 (Option 2)
 *
 * Features:
 *   - NO hardcoded Wi-Fi SSID/Password and NO hardcoded BLYNK_AUTH_TOKEN!
 *   - Pairs directly in the Blynk IoT mobile app:
 *       Menu -> + Add New Device -> Find devices nearby -> Select "SEAL Tank"
 *   - Built-in Blynk.Air OTA wireless firmware updates (`BLYNK_FIRMWARE_VERSION`)
 *   - Hold BOOT button (GPIO 0) for 10 seconds to reset Wi-Fi/device pairing anytime
 *   - 3 calibrated sensors + 16x2 I2C LCD (`0x27` on GPIO 21/22):
 *       * DS18B20 Temperature (GPIO 4)  -> V0 (`temperature_c`)
 *       * PH-4502C pH (GPIO 34)         -> V1 (`ph`)
 *       * Turbidity Red Board (GPIO 35) -> V2 (`turbidity_ntu`, calibrated 3.05 V clear)
 */

#define BLYNK_TEMPLATE_ID      "TMPL6aoJCr13W"
#define BLYNK_TEMPLATE_NAME    "SEAL Tank"
#define BLYNK_FIRMWARE_VERSION "1.0.1"

#define BLYNK_PRINT Serial

// Standard ESP32 DevKitC / ESP32-WROOM-32 pin config (BOOT = GPIO 0, LED = GPIO 2)
#define BOARD_BUTTON_PIN            0
#define BOARD_BUTTON_ACTIVE_LOW     true
#define BOARD_LED_PIN               2
#define BOARD_LED_INVERSE           false
#define BOARD_LED_BRIGHTNESS        64

#include <Arduino.h>
#include <BlynkEdgent.h>
#include "Interaction.h"

#include <OneWire.h>
#include <DallasTemperature.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

// ---------------- Pin Defaults (verified live on your enclosure) ----------------
static const int PIN_DS18B20  = 4;
static const int PIN_PH_ADC   = 34;
static const int PIN_TURB_ADC = 35;
static const int PIN_I2C_SDA  = 21;
static const int PIN_I2C_SCL  = 22;

// ---------------- Calibration Constants ----------------
static const float PH_VOLT_SCALE     = 1.50f;
static const float PH_NEUTRAL_VOLTS  = 2.50f;
static const float PH_SLOPE_V_PER_PH = 0.18f;
static const float TURB_VOLT_SCALE   = 1.515f;
static const float TURB_CLEAR_VOLTS  = 3.05f;
static const float TURB_DARK_VOLTS   = 0.80f;

// Split intervals: LCD updates live every 5s; Blynk Cloud publishes every 60s
// (4,320 msgs/day -> lasts ~23 days under Blynk's 100k/month free quota, giving 30 readings per 30-min bin)
static const unsigned long LCD_REFRESH_MS   = 5000;
static const unsigned long BLYNK_PUBLISH_MS = 60000;

// ---------------- Globals ----------------
OneWire           oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
LiquidCrystal_I2C* lcdPtr = nullptr;
BlynkTimer        sensorTimer;

unsigned long lastBlynkPublishMs = 0;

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
      showLcdMessage("SEAL Tank Edgent", "Pair in BlynkApp");
      return;
    }
  }
}

float readAveragedAdcVolts(int pin, int samples = 16) {
  long sumMv = 0;
  for (int i = 0; i < samples; i++) {
    sumMv += analogReadMilliVolts(pin);
    delay(2);
  }
  return (sumMv / (float)samples) / 1000.0f;
}

float turbidityVoltsToNtu(float v) {
  if (v >= TURB_CLEAR_VOLTS) return 0.5f;
  float drop = (TURB_CLEAR_VOLTS - v) / (TURB_CLEAR_VOLTS - TURB_DARK_VOLTS);
  if (drop < 0.0f) drop = 0.0f;
  if (drop > 1.0f) drop = 1.0f;
  return 0.5f + 50.0f * drop + 450.0f * drop * drop;
}

void readAndPublishSensors() {
  ds18b20.requestTemperatures();
  float tempC = ds18b20.getTempCByIndex(0);
  bool tempOk = (tempC != DEVICE_DISCONNECTED_C && tempC >= -5.0f && tempC <= 60.0f);

  float phAdcVolts = readAveragedAdcVolts(PIN_PH_ADC, 16);
  float phVolts = phAdcVolts * PH_VOLT_SCALE;
  float phVal = 7.0f + (PH_NEUTRAL_VOLTS - phVolts) / PH_SLOPE_V_PER_PH;
  bool phOk = (phAdcVolts >= 0.05f && phVal >= 0.0f && phVal <= 14.0f);

  float turbAdcVolts = readAveragedAdcVolts(PIN_TURB_ADC, 16);
  float turbScaledVolts = turbAdcVolts * TURB_VOLT_SCALE;
  float turbNtu = turbidityVoltsToNtu(turbScaledVolts);
  bool turbOk = (turbAdcVolts >= 0.05f);

  const bool isOnline = Blynk.connected();
  const char* stateStr = BlynkEdgent.getStateName();

  Serial.printf(
    "[SEAL Edgent] T=%s C | pH=%s | NTU=%s | State=%s\n",
    tempOk ? String(tempC, 2).c_str() : "null",
    phOk   ? String(phVal, 2).c_str() : "null",
    turbOk ? String(turbNtu, 1).c_str() : "null",
    stateStr
  );

  if (lcdPtr != nullptr) {
    if (!isOnline && (strcmp(stateStr, "WAIT_CONFIG") == 0 || strcmp(stateStr, "CONFIGURING") == 0)) {
      showLcdMessage("Blynk App Pair:", "Find Nearby Dev");
    } else {
      char line0[17];
      char line1[17];
      snprintf(line0, sizeof(line0), "T:%4.1f pH:%4.2f %c",
               tempOk ? tempC : 0.0f,
               phOk ? phVal : 0.0f,
               isOnline ? '*' : ' ');
      snprintf(line1, sizeof(line1), "NTU:%4.1f %-6s",
               turbOk ? turbNtu : 0.0f,
               isOnline ? "ONLINE" : "PAIR..");
      showLcdMessage(line0, line1);
    }
  }

  // Publish to Blynk immediately on first connect, then once every BLYNK_PUBLISH_MS (60s)
  if (isOnline) {
    unsigned long now = millis();
    if (lastBlynkPublishMs == 0 || (now - lastBlynkPublishMs) >= BLYNK_PUBLISH_MS) {
      lastBlynkPublishMs = now;
      if (tempOk) Blynk.virtualWrite(V0, tempC);
      if (phOk)   Blynk.virtualWrite(V1, phVal);
      if (turbOk) Blynk.virtualWrite(V2, turbNtu);
      Serial.println("[SEAL Edgent] Published V0/V1/V2 to Blynk Cloud (next push in 60s)");
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== SEAL Tank — Blynk.Edgent (BLE + Wi-Fi + Blynk.Air OTA) ===");

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PH_ADC, ADC_11db);
  analogSetPinAttenuation(PIN_TURB_ADC, ADC_11db);

  detectI2cLcd();
  ds18b20.begin();

  BlynkEdgent.setConfigTimeout(10 * 60);
  BlynkEdgent.setConfigSkipLimit(0);

  interaction.begin();
  BlynkEdgent.onStateChange([]() {
    const char* st = BlynkEdgent.getStateName();
    BLYNK_LOG("State: %s", st);
    interaction.updateIndicator();
    if (strcmp(st, "WAIT_CONFIG") == 0) {
      showLcdMessage("Blynk App Pair:", "Find Nearby Dev");
    } else if (strcmp(st, "CONNECTING_NET") == 0) {
      showLcdMessage("SEAL Tank Edgent", "Connecting WiFi");
    } else if (strcmp(st, "CONNECTING_CLOUD") == 0) {
      showLcdMessage("SEAL Tank Edgent", "Connecting Cloud");
    } else if (strcmp(st, "OTA_UPGRADE") == 0) {
      showLcdMessage("Blynk.Air OTA", "Updating FW...");
    }
  });

  BlynkEdgent.begin();
  BlynkEdgent.initConsole(BLYNK_PRINT);

  sensorTimer.setInterval(LCD_REFRESH_MS, readAndPublishSensors);
}

void loop() {
  BlynkEdgent.run();
  interaction.run();
  sensorTimer.run();
  delay(1);
}
