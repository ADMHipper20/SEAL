"""
SEAL ESP32 MicroPython Entrypoint (Blynk.Cloud MQTT + Optional Direct SEAL POST).

Reference: https://github.com/Blynk-Technologies/Blynk-MQTT-Samples/blob/main/MicroPython/README.md

Upload to ESP32 via USB (`mpremote`):
  mpremote mip install umqtt.simple
  mpremote cp blynk/config.py blynk/micropython/blynk_mqtt.py blynk/micropython/sensors.py blynk/micropython/main.py :
  mpremote reset
"""

import time

try:
    import network
except ImportError:
    network = None

import config
from blynk_mqtt import BlynkMQTTClient
from sensors import SealSensorSuite


def connect_wifi(ssid: str, password: str, timeout_s: int = 20):
    if network is None:
        raise RuntimeError("This script runs on MicroPython (ESP32).")
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    if not wlan.isconnected():
        print("Connecting to WiFi:", ssid)
        wlan.connect(ssid, password)
        start = time.time()
        while not wlan.isconnected():
            if time.time() - start > timeout_s:
                raise RuntimeError("Wi-Fi connection timed out. Verify 2.4 GHz SSID & password in config.py.")
            time.sleep(0.5)
    print("Wi-Fi connected! IP:", wlan.ifconfig()[0])
    return wlan


def main():
    connect_wifi(config.WIFI_SSID, config.WIFI_PASS)

    blynk = BlynkMQTTClient(
        auth_token=config.BLYNK_AUTH_TOKEN,
        broker=getattr(config, "BLYNK_MQTT_BROKER", "blynk.cloud"),
        use_tls=True,
    )
    print("Connecting to Blynk.Cloud MQTT broker...")
    blynk.connect()
    print("Connected to Blynk.Cloud [secure]")

    suite = SealSensorSuite()
    interval = max(1, int(getattr(config, "PUBLISH_INTERVAL_SECONDS", 5)))
    pin_temp = getattr(config, "PIN_TEMPERATURE", "v0")
    pin_ph = getattr(config, "PIN_PH", "v1")
    pin_turb = getattr(config, "PIN_TURBIDITY", "v2")

    while True:
        try:
            blynk.check_msg()
            readings = suite.read_all()
            print("[SEAL ESP32]", readings)

            # Publish non-null sensor readings to Blynk Virtual Pins (Rule R10)
            if readings["temperature_c"] is not None:
                blynk.publish_pin(pin_temp, readings["temperature_c"])
            if readings["ph"] is not None:
                blynk.publish_pin(pin_ph, readings["ph"])
            if readings["turbidity_ntu"] is not None:
                blynk.publish_pin(pin_turb, readings["turbidity_ntu"])
        except Exception as exc:
            print("[Blynk MQTT] Error, reconnecting:", exc)
            blynk.disconnect()
            time.sleep(3)
            try:
                blynk.connect()
            except Exception as rec_exc:
                print("[Blynk MQTT] Reconnect failed:", rec_exc)

        time.sleep(interval)


if __name__ == "__main__":
    main()
