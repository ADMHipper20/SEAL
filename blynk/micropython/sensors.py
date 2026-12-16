"""
SEAL 3-Sensor Hardware Reader for MicroPython on ESP32S CH340 + ADS1115 (Decision D7).

Sensors:
  1. DS18B20 (OneWire on GPIO 4)           -> temperature_c (°C)
  2. PH-4502C (ADS1115 Channel A0, I2C)    -> ph
  3. Turbidity Red Board (ADS1115 Ch A1)   -> turbidity_ntu (NTU)

Rule R10 Compliance:
  Disconnected or out-of-range probes return `None` (never substituted with 0).
"""

import time

# Default GPIO pins for ESP32S CH340
DS18B20_GPIO = 4
I2C_SDA_GPIO = 21
I2C_SCL_GPIO = 22
ADS1115_ADDR = 0x48

# Calibration constants (adjust with 2-point pH 6.86 / 9.18 buffers & clear water)
PH_NEUTRAL_VOLTS = 2.50
PH_SLOPE_V_PER_PH = -0.18
TURB_CLEAR_VOLTS = 4.10
TURB_MAX_NTU = 3000.0


def _read_ads1115_volts(i2c, channel: int):
    """Reads a single-ended channel (0..3) from ADS1115 at +/-4.096V gain."""
    mux = (0x04 + channel) << 12
    # Single-shot | MUX | PGA +/-4.096V (0x0200) | Single-shot mode (0x0100) | 128 SPS (0x0080)
    cfg = 0x8000 | mux | 0x0200 | 0x0100 | 0x0080 | 0x0003
    i2c.writeto_mem(ADS1115_ADDR, 0x01, bytes([(cfg >> 8) & 0xFF, cfg & 0xFF]))
    time.sleep_ms(12)
    raw = i2c.readfrom_mem(ADS1115_ADDR, 0x00, 2)
    val = (raw[0] << 8) | raw[1]
    if val > 32767:
        val -= 65536
    return val * (4.096 / 32768.0)


class SealSensorSuite:
    def __init__(self):
        self.ds = None
        self.roms = []
        self.i2c = None

        try:
            import machine
            import onewire
            import ds18x20

            ow = onewire.OneWire(machine.Pin(DS18B20_GPIO))
            self.ds = ds18x20.DS18X20(ow)
            self.roms = self.ds.scan()
        except Exception as exc:
            print("[Sensors] DS18B20 init skipped:", exc)

        try:
            import machine

            self.i2c = machine.I2C(
                0,
                sda=machine.Pin(I2C_SDA_GPIO),
                scl=machine.Pin(I2C_SCL_GPIO),
                freq=100_000,
            )
        except Exception as exc:
            print("[Sensors] ADS1115 I2C init skipped:", exc)

    def read_temperature_c(self):
        if not self.ds or not self.roms:
            return None
        try:
            self.ds.convert_temp()
            time.sleep_ms(750)
            temp = float(self.ds.read_temp(self.roms[0]))
            if -5.0 <= temp <= 60.0:
                return round(temp, 2)
        except Exception:
            pass
        return None

    def read_ph(self):
        if not self.i2c:
            return None
        try:
            volts = _read_ads1115_volts(self.i2c, 0)
            if volts < 0.05:
                return None  # Probe disconnected (Rule R10)
            ph_val = 7.0 + (volts - PH_NEUTRAL_VOLTS) / PH_SLOPE_V_PER_PH
            if 0.0 <= ph_val <= 14.0:
                return round(ph_val, 2)
        except Exception:
            pass
        return None

    def read_turbidity_ntu(self):
        if not self.i2c:
            return None
        try:
            volts = _read_ads1115_volts(self.i2c, 1)
            if volts < 0.05:
                return None  # Probe disconnected (Rule R10)
            # Linear approximation clamped to [0, TURB_MAX_NTU]; calibrate with formazin/water
            frac = max(0.0, min(1.0, (TURB_CLEAR_VOLTS - volts) / max(0.1, TURB_CLEAR_VOLTS)))
            ntu = frac * TURB_MAX_NTU
            return round(ntu, 2)
        except Exception:
            pass
        return None

    def read_all(self) -> dict:
        return {
            "temperature_c": self.read_temperature_c(),
            "ph": self.read_ph(),
            "turbidity_ntu": self.read_turbidity_ntu(),
        }
