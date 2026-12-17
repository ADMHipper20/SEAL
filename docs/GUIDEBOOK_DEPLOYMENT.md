# PLAS Guidebook 2 — Deployment (Docker, Cloudflare `skom.my.id`, & `lobsterfarm.cloud` VPS)

This guidebook covers production deployment of **PLAS (*Precision Lobster Aquaculture System*)** using its hardened **0-CVE Chainguard Docker Compose** stack for both:
1. **Capstone Exhibition / Subject Deployment (`<subdomain>.skom.my.id`)** via Cloudflare Tunnel.
2. **Supervisor / Partner Dedicated Hosting (`lobsterfarm.cloud`)** on a Linux VPS or Docker server.

---

## 1. Container Architecture (`docker-compose.yml`)

PLAS uses multi-stage **Chainguard Wolfi** images (`cgr.dev/chainguard/node` and `cgr.dev/chainguard/python`) verified clean (`0 CVEs` via Docker Scout) and runs every application container as non-root (`uid=65532`):

| Service | Profile | Image | Port | Role |
|---|---|---|---|---|
| `web` | *(default)* | `plas-web:latest` (`Dockerfile`) | `3000:3000` | Next.js 16.4.6 standalone server + `/api/readings` CSV writer |
| `bridge` | *(default)* | `cgr.dev/chainguard/python:latest` | *(internal)* | Polls `sgp1.blynk.cloud` every 5s (with `isHardwareConnected` offline guard) and POSTs to `http://web:3000/api/readings` |
| `forecast` | `forecast` | `plas-forecast:latest` (`dockerfile.forecast`) | *(one-shot)* | Runs `src/app/(core)/forecast.py` on `./data` to refresh `forecast.json` |
| `cloudflared` | `tunnel` | `cloudflare/cloudflared:latest` | *(outbound)* | Exposes `http://web:3000` publicly over HTTPS (`skom.my.id` or `lobsterfarm.cloud`) with zero open firewall ports |
| `mosquitto` | `mqtt` | `eclipse-mosquitto:2` | `1883:1883` | Optional self-hosted MQTT broker (unlimited messages, zero Blynk quota limits) |

All persistent CSV/JSON files live in `./data` (bind-mounted to `/app/data` inside `web` and `forecast`).

---

## 2. Pre-Deployment Setup (Common to Both Targets)

1. **Clone the Repository:**
   ```bash
   git clone https://github.com/ADMHipper20/SEAL.git plas
   cd plas
   ```

2. **Create `.env` from `.env.example`:**
   ```bash
   cp .env.example .env
   ```
   Edit `.env`:
   ```env
   CLOUDFLARE_TUNNEL_TOKEN=
   BLYNK_TEMPLATE_ID=TMPL6aoJCr13W
   BLYNK_TEMPLATE_NAME="SEAL Tank"
   BLYNK_AUTH_TOKEN=PASTE_YOUR_32_CHAR_BLYNK_TOKEN_HERE
   BLYNK_SERVER=https://sgp1.blynk.cloud
   ```

3. **Ensure `./data` Is Writable by Non-Root Container (`uid=65532`) on Linux:**
   *(Not required on Windows Docker Desktop; required on Linux VPS)*
   ```bash
   mkdir -p data
   sudo chown -R 65532:65532 data
   ```

4. **Start Core Services (`web` + `bridge`):**
   ```bash
   docker compose up -d --build
   ```

5. **Verify Health:**
   ```bash
   docker compose ps
   curl -s http://localhost:3000/api/readings | head -c 300
   ```

---

## 3. Target A — Capstone Deployment on `<subdomain>.skom.my.id` (Cloudflare Tunnel)

Cloudflare Tunnel lets you host PLAS from **any** machine (campus lab PC, laptop, or VPS) without port-forwarding or public static IP:

1. Obtain your **`CLOUDFLARE_TUNNEL_TOKEN`** for **`plas.skom.my.id`** (configured in Cloudflare Zero Trust → Networks → Tunnels → Public Hostname pointing to Docker route **`http://plas:3000`**).
2. Paste the token into `.env`:
   ```env
   CLOUDFLARE_TUNNEL_TOKEN=eyJhIjoi...
   ```
3. Launch the stack with the `tunnel` profile enabled:
   ```bash
   docker compose --profile tunnel up -d --build
   ```
4. Check tunnel logs:
   ```bash
   docker compose logs -f cloudflared
   ```
   Once `Registered tunnel connection` appears, `https://<subdomain>.skom.my.id` is live over HTTPS with real-time 5-second ESP32 telemetry.

---

## 4. Target B — Supervisor Hosting on `lobsterfarm.cloud` (VPS / Dedicated Server)

Depending on how `lobsterfarm.cloud` is hosted, choose **Option B1** (Cloudflare Tunnel) or **Option B2** (Nginx / Caddy Reverse Proxy):

### Option B1 — Cloudflare DNS + Tunnel (Simplest, Zero Firewall Ports)
If `lobsterfarm.cloud` uses Cloudflare DNS:
1. Create a Cloudflare Tunnel for `lobsterfarm.cloud` (or `plas.lobsterfarm.cloud`) pointing to `http://web:3000`.
2. Put that tunnel token in `.env` on the server and run:
   ```bash
   docker compose --profile tunnel up -d --build
   ```

### Option B2 — Standard Linux VPS + Caddy / Nginx HTTPS Reverse Proxy
If `lobsterfarm.cloud` points via an `A` record directly to the host VPS IP:
1. Run `docker compose up -d --build` (exposes `127.0.0.1:3000` / `:3000`).
2. Install **Caddy** (automatic Let's Encrypt SSL in 3 lines) in `/etc/caddy/Caddyfile`:
   ```caddyfile
   lobsterfarm.cloud {
       reverse_proxy localhost:3000
   }
   ```
   Reload Caddy:
   ```bash
   sudo systemctl reload caddy
   ```
   *(Or use Nginx + Certbot proxying `location /` to `http://127.0.0.1:3000`.)*

---

## 5. Automated 30-Minute Forecast Refresh (Cron / Scheduled Task)

Once real tank data has accumulated in `./data/readings.csv`, schedule `forecast` every 30 minutes so `data/forecast.json` stays fresh automatically:

### On Linux VPS (`crontab -e`)
```cron
*/30 * * * * cd /path/to/plas && docker compose --profile forecast run --rm forecast >> /var/log/plas-forecast.log 2>&1
```

### On Windows Host (PowerShell Scheduled Task)
```powershell
$Action = New-ScheduledTaskAction -Execute "docker" -Argument "compose --profile forecast run --rm forecast" -WorkingDirectory "C:\Users\nurul\projects\SEAL\seal"
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName "PLAS-Forecast-30m" -Action $Action -Trigger $Trigger
```

---

## 6. Optional: Unlimited Self-Hosted MQTT (`--profile mqtt`)

Blynk's free tier includes **100,000 messages/month**. At a 5-second interval × 3 virtual pins, continuous 24/7 streaming can reach that ceiling over several weeks. You have two ways to run month-long campaigns without hitting limits:

1. **Zero-Code Bridge Interval Adjustment:** Keep Blynk and run the bridge or ESP32 publish interval at `30s–60s` during unattended overnight collection (`5s` during live demos/inspections).
2. **Self-Hosted Eclipse Mosquitto (`--profile mqtt`):**
   - Create `mosquitto/config/mosquitto.conf` with password auth enabled and start Mosquitto inside Docker:
     ```bash
     docker compose --profile mqtt up -d
     ```
   - Point the ESP32 (`PubSubClient` / `blynk/micropython/`) to `lobsterfarm.cloud:1883` (or enable direct HTTP push in `blynk/config.py` via `SEAL_API_URL = "https://lobsterfarm.cloud/api/readings"`), giving **unlimited** 5-second messages with zero third-party quota.

---

## 7. Common Operations & Troubleshooting

| Task | Command |
|---|---|
| View live bridge & web logs | `docker compose logs -f bridge web` |
| Restart after editing `.env` | `docker compose up -d --force-recreate` |
| Stop unused `cloudflared` container | `docker compose --profile tunnel stop cloudflared` |
| Backup collected tank dataset | `cp data/readings.csv data/readings_backup_$(date +%F).csv` |
| Check container CVE posture | `docker scout cves plas-web:latest` |
