#!/usr/bin/env python3
"""
Generates a high-DPI printable QR Code Sticker Card for the SEAL ESP32 enclosure lid:
  - `seal/blynk/SEAL-Tank-Setup-QR-Sticker.png`

Includes:
  1. Wi-Fi Auto-Join QR Code (`WIFI:T:nopass;S:SEAL-Tank-Setup;;`)
  2. Setup Portal URL QR Code (`http://192.168.4.1`)
  3. Step-by-step instructions for Normal Wi-Fi / Hotspot AND TelU-Connect / TelU-Guest SSO.
"""

from pathlib import Path
import qrcode
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).resolve().parent
OUT_PNG = OUT_DIR / "PLAS-Tank-Setup-QR-Sticker.png"


def load_font(size: int, bold: bool = False):
    candidates = (
        [r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arialbd.ttf"]
        if bold
        else [r"C:\Windows\Fonts\segoeui.ttf", r"C:\Windows\Fonts\arial.ttf"]
    )
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def make_qr(data: str, box_px: int = 330) -> Image.Image:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0d1117", back_color="#ffffff").convert("RGB")
    return img.resize((box_px, box_px), Image.Resampling.NEAREST)


def main() -> None:
    W, H = 1120, 760
    card = Image.new("RGB", (W, H), "#ffffff")
    draw = ImageDraw.Draw(card)

    # Outer cut-border & header bar
    draw.rounded_rectangle((16, 16, W - 16, H - 16), radius=24, outline="#1f2328", width=4)
    draw.rounded_rectangle((32, 32, W - 32, 126), radius=16, fill="#0969da")

    f_title = load_font(34, bold=True)
    f_sub = load_font(20, bold=False)
    f_h2 = load_font(23, bold=True)
    f_body = load_font(19, bold=False)
    f_body_b = load_font(19, bold=True)
    f_mono = load_font(18, bold=True)

    draw.text((56, 44), "PLAS — Precision Lobster Aquaculture Setup", fill="#ffffff", font=f_title)
    draw.text(
        (56, 88),
        "Panulirus ornatus 3-Sensor Node (Temp · pH · Turbidity)  |  MAC: cc:7b:5c:f1:5e:dc  |  OTA: plas-tank.local",
        fill="#ddf4ff",
        font=f_sub,
    )

    # QR 1: Join Secured Wi-Fi AP (WPA2 password embedded for 1-scan join!)
    qr_wifi = make_qr("WIFI:T:WPA;S:PLAS-Tank-Setup;P:plastank2026;;", 300)
    draw.rounded_rectangle((56, 148, 526, 536), radius=16, fill="#f6f8fa", outline="#d0d7de", width=2)
    draw.text((84, 162), "STEP 1: Scan to Join Box Wi-Fi", fill="#0969da", font=f_h2)
    card.paste(qr_wifi, (141, 200))
    draw.text((76, 506), "SSID: PLAS-Tank-Setup | PW: plastank2026", fill="#1f2328", font=f_mono)

    # QR 2: Open 192.168.4.1 Portal
    qr_url = make_qr("http://192.168.4.1", 300)
    draw.rounded_rectangle((594, 148, 1064, 536), radius=16, fill="#f6f8fa", outline="#d0d7de", width=2)
    draw.text((622, 162), "STEP 2: Open Wi-Fi Config Page", fill="#0969da", font=f_h2)
    card.paste(qr_url, (679, 200))
    draw.text((695, 506), "URL: http://192.168.4.1", fill="#1f2328", font=f_mono)

    # Bottom instruction strip
    draw.rounded_rectangle((56, 556, 1064, 722), radius=14, fill="#f1f5f9", outline="#afb8c1", width=2)
    draw.text((78, 570), "STEP 3: Tap 'Configure WiFi' (2.4 GHz networks only):", fill="#1f2328", font=f_body_b)
    draw.text(
        (78, 602),
        "• Normal Wi-Fi / Hotspot / TelU-IOT: Pick SSID + enter Wi-Fi Password (leave SSO Username BLANK) -> Save.",
        fill="#1f2328",
        font=f_body,
    )
    draw.text(
        (78, 634),
        "• TelU-Connect / TelU-Guest / eduroam: Pick SSID + enter SSO Password + fill SSO Username -> Save.",
        fill="#1f2328",
        font=f_body,
    )
    draw.text(
        (78, 668),
        "• To switch Wi-Fi anytime later: Hold the ESP32 BOOT button for 3 seconds until LCD shows PLAS-Tank-Setup.",
        fill="#4b5563",
        font=f_body,
    )

    card.save(OUT_PNG, format="PNG", dpi=(300, 300))
    print(f"[QR Sticker] Saved high-DPI printable sticker -> {OUT_PNG}")


if __name__ == "__main__":
    main()
