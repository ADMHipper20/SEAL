#!/usr/bin/env python3
"""
PLAS Zero-Dependency MQTT 3.1.1 -> Next.js Bridge (`POST /api/readings`).

Runs directly inside `cgr.dev/chainguard/python:latest` using Python stdlib only
(no pip install, 0 CVEs). Subscribes to `plas/tank/readings` on Mosquitto (:1883),
enforces the strict 3-sensor schema (Rule R3 & R10), and forwards readings to
`PLAS_API_URL` (default: `http://plas:3000/api/readings`).

Environment Variables:
  MQTT_HOST       Broker hostname (default: mosquitto)
  MQTT_PORT       Broker TCP port (default: 1883)
  MQTT_TOPIC      Topic to subscribe (default: plas/tank/readings)
  MQTT_USER       Optional MQTT username
  MQTT_PASS       Optional MQTT password
  PLAS_API_URL    PLAS ingestion endpoint (default: http://plas:3000/api/readings)
"""

import json
import os
import socket
import struct
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

GMT7 = timezone(timedelta(hours=7))
ALLOWED_SENSORS = ("temperature_c", "ph", "turbidity_ntu")


def now_gmt7() -> str:
    return datetime.now(GMT7).strftime("%Y-%m-%d %H:%M:%S")


def encode_remaining_length(length: int) -> bytes:
    out = bytearray()
    while True:
        byte = length % 128
        length //= 128
        if length > 0:
            byte |= 0x80
        out.append(byte)
        if length == 0:
            break
    return bytes(out)


def encode_str(s: str) -> bytes:
    raw = s.encode("utf-8")
    return struct.pack("!H", len(raw)) + raw


def build_connect_packet(client_id: str, keepalive: int = 45, user: str = "", password: str = "") -> bytes:
    flags = 0x02  # Clean session
    payload = encode_str(client_id)
    if user:
        flags |= 0x80
        payload += encode_str(user)
        if password:
            flags |= 0x40
            payload += encode_str(password)
    var_header = encode_str("MQTT") + bytes([0x04, flags]) + struct.pack("!H", keepalive)
    body = var_header + payload
    return bytes([0x10]) + encode_remaining_length(len(body)) + body


def build_subscribe_packet(packet_id: int, topic: str) -> bytes:
    body = struct.pack("!H", packet_id) + encode_str(topic) + bytes([0x00])  # QoS 0
    return bytes([0x82]) + encode_remaining_length(len(body)) + body


def recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("MQTT broker closed connection")
        buf.extend(chunk)
    return bytes(buf)


def read_packet(sock: socket.socket):
    first = recv_exact(sock, 1)[0]
    mult = 1
    rem_len = 0
    while True:
        b = recv_exact(sock, 1)[0]
        rem_len += (b & 0x7F) * mult
        if (b & 0x80) == 0:
            break
        mult *= 128
        if mult > 128 * 128 * 128:
            raise ValueError("Malformed MQTT remaining length")
    body = recv_exact(sock, rem_len) if rem_len > 0 else b""
    return first, body


def sanitize_payload(raw_bytes: bytes) -> dict | None:
    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except Exception as exc:
        print(f"[{now_gmt7()}] SKIP (invalid JSON): {exc}", flush=True)
        return None
    if not isinstance(data, dict):
        return None

    clean: dict = {}
    has_any = False
    for key in ALLOWED_SENSORS:
        val = data.get(key)
        if val is None or val == "":
            clean[key] = None
        else:
            try:
                num = float(val)
                if num != num:  # NaN check
                    clean[key] = None
                else:
                    clean[key] = round(num, 3)
                    has_any = True
            except (TypeError, ValueError):
                clean[key] = None

    if not has_any:
        return None
    if isinstance(data.get("timestamp"), str) and data["timestamp"].strip():
        clean["timestamp"] = data["timestamp"].strip()
    return clean


def post_to_plas(api_url: str, payload: dict) -> None:
    req = urllib.request.Request(
        api_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            print(f"[{now_gmt7()}] MQTT -> PLAS HTTP {resp.status} | {payload}", flush=True)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        print(f"[{now_gmt7()}] PLAS HTTP {exc.code}: {body}", flush=True)
    except Exception as exc:
        print(f"[{now_gmt7()}] PLAS POST failed: {exc}", flush=True)


def run_bridge() -> None:
    host = os.environ.get("MQTT_HOST", "mosquitto").strip()
    port = int(os.environ.get("MQTT_PORT", "1883"))
    topic = os.environ.get("MQTT_TOPIC", "plas/tank/readings").strip()
    user = os.environ.get("MQTT_USER", "").strip()
    password = os.environ.get("MQTT_PASS", "").strip()
    api_url = os.environ.get("PLAS_API_URL", "http://plas:3000/api/readings").strip()
    keepalive = 45

    print(f"[{now_gmt7()}] PLAS MQTT Bridge starting: mqtt://{host}:{port}/{topic} -> {api_url}", flush=True)

    while True:
        sock = None
        try:
            sock = socket.create_connection((host, port), timeout=15)
            sock.sendall(build_connect_packet(f"plas-bridge-{os.getpid()}", keepalive, user, password))
            pkt_type, body = read_packet(sock)
            if (pkt_type >> 4) != 2 or len(body) < 2 or body[1] != 0:
                raise ConnectionError(f"MQTT CONNACK rejected (code={body[1] if len(body) >= 2 else '?'})")

            sock.sendall(build_subscribe_packet(1, topic))
            sub_type, _ = read_packet(sock)
            if (sub_type >> 4) != 9:
                raise ConnectionError("Expected MQTT SUBACK")

            print(f"[{now_gmt7()}] Connected & subscribed to '{topic}'!", flush=True)
            sock.settimeout(20.0)
            last_ping = time.monotonic()

            while True:
                if time.monotonic() - last_ping >= keepalive * 0.7:
                    sock.sendall(b"\xC0\x00")  # PINGREQ
                    last_ping = time.monotonic()
                try:
                    hdr, body = read_packet(sock)
                except socket.timeout:
                    sock.sendall(b"\xC0\x00")
                    last_ping = time.monotonic()
                    continue

                p_type = hdr >> 4
                qos = (hdr >> 1) & 0x03
                if p_type == 3:  # PUBLISH
                    t_len = struct.unpack("!H", body[:2])[0]
                    offset = 2 + t_len
                    if qos > 0:
                        offset += 2  # skip packet identifier
                    payload = sanitize_payload(body[offset:])
                    if payload:
                        post_to_plas(api_url, payload)
                elif p_type == 13:  # PINGRESP
                    pass
        except Exception as exc:
            print(f"[{now_gmt7()}] MQTT disconnected ({exc}); retrying in 5s...", flush=True)
            time.sleep(5)
        finally:
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass


if __name__ == "__main__":
    run_bridge()
