#!/usr/bin/env python3
"""
SEAL ESP32 Build & Flash Helper (`arduino-cli`).

Reads credentials from `seal/blynk/config.py`, writes gitignored `secrets.h`,
compiles `seal/blynk/arduino/seal_esp32_blynk/seal_esp32_blynk.ino`, and uploads
to the ESP32 COM port (default: auto-detected or --port COM5).

Usage:
  python blynk/build_and_flash.py --port COM5
  python blynk/build_and_flash.py --compile-only
"""

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

BLYNK_DIR = Path(__file__).resolve().parent
SKETCH_DIR = BLYNK_DIR / "arduino" / "seal_esp32_blynk"
MQTT_SKETCH_DIR = BLYNK_DIR / "arduino" / "plas_esp32_mqtt"
EDGENT_SKETCH_DIR = BLYNK_DIR / "arduino" / "seal_esp32_edgent"
SECRETS_H = SKETCH_DIR / "secrets.h"
MQTT_SECRETS_H = MQTT_SKETCH_DIR / "secrets_mqtt.h"
CONFIG_FILE = BLYNK_DIR / "config.py"
DEFAULT_ARDUINO_CLI = Path(r"C:\Users\nurul\tools\arduino-cli\arduino-cli.exe")
DEFAULT_ESPOTA_PY = (
    Path.home()
    / "AppData"
    / "Local"
    / "Arduino15"
    / "packages"
    / "esp32"
    / "hardware"
    / "esp32"
    / "4.0.0"
    / "tools"
    / "espota.py"
)
PLAS_MAC_PATTERNS = ("cc-7b-5c-f1-5e-dc", "cc:7b:5c:f1:5e:dc")
BUILD_PATH = Path(r"C:\Users\nurul\tools\arduino-build")
MQTT_BUILD_PATH = Path(r"C:\Users\nurul\tools\arduino-build-mqtt")
EDGENT_BUILD_PATH = Path(r"C:\Users\nurul\tools\arduino-build-edgent")
FQBN = "esp32:esp32:esp32:PartitionScheme=min_spiffs"
EDGENT_FQBN = "esp32:esp32:esp32:PartitionScheme=rainmaker"


def find_arduino_cli() -> str:
    if DEFAULT_ARDUINO_CLI.exists():
        return str(DEFAULT_ARDUINO_CLI)
    found = shutil.which("arduino-cli")
    if found:
        return found
    raise SystemExit("ERROR: arduino-cli not found. Install it or place it at C:\\Users\\nurul\\tools\\arduino-cli\\arduino-cli.exe")


def c_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace('"', '\\"')


def generate_secrets_header() -> None:
    if not CONFIG_FILE.exists():
        raise SystemExit(f"ERROR: Missing {CONFIG_FILE}. Fill in your Wi-Fi & Blynk settings first.")

    sys.path.insert(0, str(BLYNK_DIR))
    import config  # type: ignore

    wifi_ssid = str(getattr(config, "WIFI_SSID", "")).strip()
    wifi_pass = str(getattr(config, "WIFI_PASS", ""))
    wifi_sso = str(getattr(config, "WIFI_SSO_USER", "")).strip()
    tmpl_id = str(getattr(config, "BLYNK_TEMPLATE_ID", "")).strip()
    tmpl_name = str(getattr(config, "BLYNK_TEMPLATE_NAME", "SEAL Tank")).strip()
    token = str(getattr(config, "BLYNK_AUTH_TOKEN", "")).strip()
    http_server = str(getattr(config, "BLYNK_HTTP_SERVER", "https://sgp1.blynk.cloud")).strip()
    broker = str(getattr(config, "BLYNK_MQTT_BROKER", "")).strip()
    seal_url = str(getattr(config, "SEAL_API_URL", "http://localhost:3000/api/readings")).strip()

    if not wifi_ssid or "YOUR_" in wifi_ssid:
        raise SystemExit("ERROR: Set WIFI_SSID in seal/blynk/config.py first.")
    if not token or "YOUR_" in token:
        raise SystemExit("ERROR: Set BLYNK_AUTH_TOKEN in seal/blynk/config.py first.")

    parsed = urlparse(http_server if "://" in http_server else f"https://{http_server}")
    blynk_host = parsed.hostname or broker or "blynk.cloud"

    # Enable direct LAN POST only if SEAL_API_URL is not localhost/127.0.0.1
    direct_post = 0 if ("localhost" in seal_url or "127.0.0.1" in seal_url) else 1

    content = f"""#pragma once
// Auto-generated from seal/blynk/config.py (gitignored — do not commit)
#define BLYNK_TEMPLATE_ID   "{c_escape(tmpl_id)}"
#define BLYNK_TEMPLATE_NAME "{c_escape(tmpl_name)}"
#define BLYNK_AUTH_TOKEN    "{c_escape(token)}"

static const char* WIFI_SSID         = "{c_escape(wifi_ssid)}";
static const char* WIFI_PASS         = "{c_escape(wifi_pass)}";
static const char* WIFI_SSO_USER     = "{c_escape(wifi_sso)}";
static const char* BLYNK_SERVER_HOST = "{c_escape(blynk_host)}";
static const char* SEAL_API_URL      = "{c_escape(seal_url)}";
#define ENABLE_DIRECT_SEAL_POST {direct_post}
"""
    SECRETS_H.write_text(content, encoding="utf-8")
    print(f"[Build] Generated {SECRETS_H.name} (Template={tmpl_id}, Server={blynk_host}, DirectSEAL={bool(direct_post)})")


def is_ipv4(addr: str) -> bool:
    parts = addr.strip().split(".")
    if len(parts) != 4:
        return False
    return all(p.isdigit() and 0 <= int(p) <= 255 for p in parts)


def get_local_ip_for_target(target_ip: str) -> str:
    """Return the laptop's Wi-Fi IPv4 on the same route as target_ip (avoids VPN/WSL interfaces)."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect((target_ip, 3232))
        return sock.getsockname()[0]
    except OSError:
        return "0.0.0.0"
    finally:
        sock.close()


def resolve_ota_ip(target: str, cli: str, env: dict) -> str:
    """Resolve 'plas-tank.local' or 'auto' to the ESP32's actual LAN IPv4 address."""
    target = target.strip()
    if is_ipv4(target):
        return target

    print(f"[OTA] Discovering ESP32 ('{target}') on current Wi-Fi/hotspot...")

    # 1. Try arduino-cli mDNS discovery (works even when Windows OS mDNS fails)
    try:
        out = subprocess.check_output(
            [cli, "board", "list", "--discovery-timeout", "5s", "--format", "json"],
            env=env,
            text=True,
            stderr=subprocess.DEVNULL,
        )
        data = json.loads(out)
        ports = data.get("detected_ports", data if isinstance(data, list) else [])
        fallback_net_ip = ""
        for entry in ports:
            port = entry.get("port", entry)
            if port.get("protocol") == "network":
                addr = str(port.get("address", "")).strip()
                props_str = json.dumps(port).lower()
                if is_ipv4(addr):
                    if "plas-tank" in props_str or target.lower().replace(".local", "") in props_str:
                        print(f"[OTA] Found via mDNS discovery: {addr}")
                        return addr
                    if not fallback_net_ip:
                        fallback_net_ip = addr
        if fallback_net_ip:
            print(f"[OTA] Found ArduinoOTA network port via discovery: {fallback_net_ip}")
            return fallback_net_ip
    except Exception:
        pass

    # 2. Try OS DNS / mDNS resolution
    if target and target.lower() != "auto":
        try:
            info = socket.getaddrinfo(target, 3232, socket.AF_INET)
            addr = str(info[0][4][0])
            if is_ipv4(addr):
                print(f"[OTA] Resolved {target} via OS mDNS -> {addr}")
                return addr
        except OSError:
            pass

    # 3. Try LAN ARP table match by ESP32 hardware MAC (cc:7b:5c:f1:5e:dc)
    try:
        arp_out = subprocess.check_output(["arp", "-a"], text=True, stderr=subprocess.DEVNULL)
        for line in arp_out.splitlines():
            low = line.lower()
            if any(mac in low for mac in PLAS_MAC_PATTERNS):
                m = re.search(r"(\d{1,3}(?:\.\d{1,3}){3})", line)
                if m and is_ipv4(m.group(1)):
                    addr = m.group(1)
                    print(f"[OTA] Found ESP32 in ARP table by MAC (cc:7b:5c:f1:5e:dc) -> {addr}")
                    return addr
    except Exception:
        pass

    raise SystemExit(
        f"ERROR: Could not find ESP32 ('{target}') on the current LAN.\n"
        "Make sure BOTH your laptop and the ESP32 are connected to the same 2.4 GHz hotspot/router\n"
        "(campus Wi-Fi like TelU-Connect isolates clients; phone hotspots & home routers work)."
    )


def fast_espota_upload(esp_ip: str, host_ip: str, esp_port: int, password: str, bin_file: Path) -> int:
    """
    Execute espota upload with TCP_NODELAY enabled, 1460-byte MSS chunks, 30s chunk timeout,
    and automatic retry on transient Wi-Fi hotspot resets (WinError 10053/10054).
    """
    import random
    import time

    src = DEFAULT_ESPOTA_PY.read_text(encoding="utf-8")
    src = src.replace(
        "connection, client_address = sock.accept()",
        "connection, client_address = sock.accept()\n"
        "        connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)\n"
        "        connection.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)",
    )
    src = src.replace("chunk = f.read(1024)", "chunk = f.read(1460)")
    src = src.replace("connection.settimeout(10)", "connection.settimeout(30)")

    ns: dict = {"__name__": "plas_espota", "__file__": str(DEFAULT_ESPOTA_PY)}
    exec(compile(src, str(DEFAULT_ESPOTA_PY), "exec"), ns)
    espota_main = ns["main"]

    for attempt in range(1, 4):
        host_port = str(random.randint(15000, 55000))
        if attempt > 1:
            print(f"\n[OTA] Hotspot connection dropped — retrying wireless upload (attempt {attempt}/3)...")
            time.sleep(3)
        rc = espota_main([
            "-i", esp_ip,
            "-I", host_ip,
            "-p", str(esp_port),
            "-P", host_port,
            "-a", password,
            "-t", "20",
            "-r",
            "-f", str(bin_file),
        ])
        if rc == 0:
            print("\n[OTA] Wireless firmware update SUCCEEDED!")
            return 0
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Compile and flash PLAS ESP32 firmware (USB or Wireless ArduinoOTA).")
    parser.add_argument("--port", default="COM5", help="ESP32 USB COM port (default: COM5)")
    parser.add_argument(
        "--ota",
        nargs="?",
        const="plas-tank.local",
        default="",
        help="Wireless ArduinoOTA upload (pass IP, plas-tank.local, or bare --ota)",
    )
    parser.add_argument("--ota-password", default="plastank2026", help="ArduinoOTA password (default: plastank2026)")
    parser.add_argument("--compile-only", action="store_true", help="Compile without uploading")
    parser.add_argument("--skip-compile", action="store_true", help="Upload pre-built binary without recompiling")
    parser.add_argument("--mqtt", action="store_true", help="Build/flash Blynk-free Mosquitto MQTT firmware (plas_esp32_mqtt)")
    parser.add_argument("--mqtt-host", default="", help="Override MQTT broker host/IP for --mqtt firmware")
    parser.add_argument("--edgent", action="store_true", help="Build/flash Option 2 (Blynk.Edgent phone-app pairing)")
    args = parser.parse_args()

    cli = find_arduino_cli()
    if args.edgent:
        sketch = EDGENT_SKETCH_DIR
        build_dir = EDGENT_BUILD_PATH
        fqbn = EDGENT_FQBN
    elif args.mqtt:
        sys.path.insert(0, str(BLYNK_DIR))
        import config  # type: ignore
        mqtt_host = args.mqtt_host.strip() or str(getattr(config, "MQTT_HOST", "lobsterfarm.cloud")).strip()
        mqtt_port = int(getattr(config, "MQTT_PORT", 1883))
        mqtt_topic = str(getattr(config, "MQTT_TOPIC", "plas/tank/readings")).strip()
        mqtt_user = str(getattr(config, "MQTT_USER", "")).strip()
        mqtt_pass = str(getattr(config, "MQTT_PASS", ""))
        wifi_ssid = str(getattr(config, "WIFI_SSID", "")).strip()
        wifi_pass = str(getattr(config, "WIFI_PASS", ""))
        wifi_sso = str(getattr(config, "WIFI_SSO_USER", "")).strip()
        MQTT_SECRETS_H.write_text(
            f'#pragma once\n'
            f'static const char* WIFI_SSID     = "{c_escape(wifi_ssid)}";\n'
            f'static const char* WIFI_PASS     = "{c_escape(wifi_pass)}";\n'
            f'static const char* WIFI_SSO_USER = "{c_escape(wifi_sso)}";\n'
            f'static const char* MQTT_HOST     = "{c_escape(mqtt_host)}";\n'
            f'static const int   MQTT_PORT     = {mqtt_port};\n'
            f'static const char* MQTT_TOPIC    = "{c_escape(mqtt_topic)}";\n'
            f'static const char* MQTT_USER     = "{c_escape(mqtt_user)}";\n'
            f'static const char* MQTT_PASS     = "{c_escape(mqtt_pass)}";\n',
            encoding="utf-8",
        )
        print(f"[Build] Generated {MQTT_SECRETS_H.name} (Broker={mqtt_host}:{mqtt_port}, Topic={mqtt_topic})")
        sketch = MQTT_SKETCH_DIR
        build_dir = MQTT_BUILD_PATH
        fqbn = FQBN
    else:
        generate_secrets_header()
        sketch = SKETCH_DIR
        build_dir = BUILD_PATH
        fqbn = FQBN

    env = os.environ.copy()
    local_tmp = str(Path.home() / "AppData" / "Local" / "Temp")
    env["TEMP"] = local_tmp
    env["TMP"] = local_tmp

    bin_file = build_dir / f"{sketch.name}.ino.bin"
    if not args.skip_compile or not bin_file.exists():
        print(f"[Build] Compiling {sketch.name} for {fqbn}...")
        compile_cmd = [cli, "compile", "--fqbn", fqbn, "--build-path", str(build_dir), str(sketch)]
        rc = subprocess.call(compile_cmd, env=env)
        if rc != 0:
            return rc

    if args.compile_only:
        print("[Build] Compile succeeded (--compile-only).")
        return 0

    if args.ota:
        esp_ip = resolve_ota_ip(args.ota, cli, env)
        host_ip = get_local_ip_for_target(esp_ip)
        print(f"[OTA] Uploading wirelessly to {esp_ip}:3232 from laptop interface {host_ip} (password protected)...")

        if DEFAULT_ESPOTA_PY.exists() and bin_file.exists():
            return fast_espota_upload(esp_ip, host_ip, 3232, args.ota_password, bin_file)

        upload_cmd = [
            cli, "upload",
            "--discovery-timeout", "5s",
            "-p", esp_ip,
            "--protocol", "network",
            "--upload-field", f"password={args.ota_password}",
            "--fqbn", fqbn,
            "--input-dir", str(build_dir),
            str(sketch),
        ]
        return subprocess.call(upload_cmd, env=env)

    print(f"[Flash] Uploading via USB to {args.port}...")
    upload_cmd = [cli, "upload", "-p", args.port, "--fqbn", fqbn, "--input-dir", str(build_dir), str(sketch)]
    return subprocess.call(upload_cmd, env=env)


if __name__ == "__main__":
    raise SystemExit(main())
