# duffy-wx

Duffy WX: the public site at [wx.duffy.xyz](https://wx.duffy.xyz), fed by a Tempest weather station through Home Assistant, with air quality from PurpleAir and alerts from the National Weather Service.

SvelteKit (adapter-node), TypeScript and SQLite (`node:sqlite`), shipped as one Docker image. The design is described in [docs/PLAN.md](docs/PLAN.md).

## Local development

Needs Node 26. No keys are required: without `TEMPEST_TOKEN` the server runs in mock mode.

```sh
npm ci
npm run dev
```

Other commands: `npm run check`, `npm test`, `npm run build`.

To use real data, copy the example file and fill it in. The server reads `process.env`, so load the file into the environment yourself:

```sh
cp .env.example .env
set -a; . ./.env; set +a
npm run dev
```

Keep values that contain spaces quoted. To run the production build locally: `npm run build && node --env-file=.env build`, with `ORIGIN=http://localhost:3000` and `ADDRESS_HEADER=` in `.env`.

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `TEMPEST_SOURCE` | `ha`, `cloud`, `local` or `auto` | `ha` in `docker-compose.yml`, `auto` in the local stack, else `cloud` |
| `HA_URL`, `HA_TOKEN` | Home Assistant address and long-lived access token | none |
| `HA_WEATHER_ENTITY` | Forecast entity | WeatherFlow's, else the first `weather.*` |
| `HA_ENTITY_<FIELD>` | Override a detected sensor ([fields](#entities)) | detected |
| `TEMPEST_TOKEN` | Tempest personal access token, for `cloud` and `auto`. In `cloud` mode, empty means mock data | none |
| `TEMPEST_STATION_ID` | Numeric station ID | none |
| `PURPLEAIR_API_KEY` | PurpleAir read key | none |
| `PURPLEAIR_SENSOR_INDEX` | Numeric sensor index | none |
| `STATION_LAT`, `STATION_LON` | Station position, server-side only | none |
| `TEMPEST_SERIAL` | Only listen to this device serial number (local data) | any |
| `TEMPEST_HUB_IP` | Only accept broadcasts from this hub address | any |
| `STATION_ELEVATION` | Metres above sea level, for when only station pressure is available | none |
| `TZ` | Station time zone | `America/Los_Angeles` |
| `DATA_DIR` | Database directory (`/data` in the container) | `./data` |
| `SITE_URL` | Public URL used in links | `https://wx.duffy.xyz` |
| `BACKFILL_START` | Station install date (YYYY-MM-DD) for history backfill | from station metadata |
| `BACKFILL_DELAY_MS` | Pause between backfill requests | `2000` |
| `LOCATION_SECRET` | Fixes the offset of the public map circle | random, stored in the database |
| `NWS_USER_AGENT` | Contact string sent to api.weather.gov | `duffy-wx weather site` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web push keys | none |
| `VAPID_SUBJECT` | Web push contact, an `https:` or `mailto:` URL | `https://wx.duffy.xyz` |

### Home Assistant (recommended)

The app reads your station's sensors, forecast and history from Home Assistant over its WebSocket API. In this mode it does not contact the Tempest cloud or listen for broadcasts.

1. Add the **WeatherFlow** (local) and/or **WeatherFlow Cloud** integration in Home Assistant. Using both gives the most complete data: the local one is quicker, the cloud one adds the forecast and sea-level pressure.
2. Create a dedicated user: Settings, People, Users, Add user. Leave **Administrator** off. Home Assistant has no read-only token, so this user could still control devices; the app itself only reads.
3. Sign in as that user, open the profile (the user name at the bottom of the sidebar), then Security, **Long-lived access tokens**, Create token. It is shown once.
4. Set `TEMPEST_SOURCE=ha`, `HA_URL` (e.g. `http://<docker-host>:8123`) and `HA_TOKEN`. Also set `STATION_LAT` and `STATION_LON`, which Home Assistant mode cannot look up.

If the token is rejected, the app logs it and waits 30 minutes before retrying; restart the container after fixing it.

#### Entities

Sensors from the two integrations are detected automatically. The log lists what was matched and what was not. Current conditions are withheld until temperature, humidity, pressure, wind (average, gust, lull, direction), UV, solar radiation, illuminance and rain are all available, so enable any of those that are disabled in Home Assistant. Without a sea-level pressure sensor, set `STATION_ELEVATION`. If you have more than one station, `TEMPEST_SERIAL` (local) and `TEMPEST_STATION_ID` (cloud) choose which.

To override a sensor, set `HA_ENTITY_<FIELD>` to its entity ID, where `<FIELD>` is one of: `AIR_TEMP`, `HUMIDITY`, `PRESSURE`, `STATION_PRESSURE`, `WIND_AVG`, `WIND_GUST`, `WIND_LULL`, `WIND_DIR`, `WIND_RAPID`, `WIND_RAPID_DIR`, `RAIN_MINUTE`, `RAIN_RATE`, `RAIN_TODAY`, `RAIN_YESTERDAY`, `UV`, `SOLAR_RADIATION`, `ILLUMINANCE`, `STRIKE_COUNT`, `STRIKES_LAST_HOUR`, `STRIKE_DISTANCE`, `STRIKE_TIME`, `BATTERY`, `RSSI`, `AQI`, `PM25`.

For air quality from Home Assistant, set `HA_ENTITY_PM25` (and optionally `HA_ENTITY_AQI`); this replaces PurpleAir. The PM2.5 value is used as is, so apply any correction in Home Assistant.

History comes from the recorder's long-term statistics, from `BACKFILL_START` if set.

### Tempest token and station ID

Needed for `cloud` and `auto` modes.

1. Sign in at [tempestwx.com](https://tempestwx.com).
2. Open Settings, then Data Authorizations, and create a token.
3. The station ID is the number in your station's page URL (`tempestwx.com/station/<id>/`).

API reference: <https://apidocs.tempestwx.com/>.

### PurpleAir key and sensor index

1. Sign in at [develop.purpleair.com](https://develop.purpleair.com), create a project and a **read** API key.
2. On the [PurpleAir map](https://map.purpleair.com), select your sensor. The `select=` number in the URL is the sensor index.

The API is metered in points, so check your balance after the first day.

### Web push keys

```sh
npx web-push generate-vapid-keys
```

Generate them once and keep them. Changing the keys invalidates existing subscriptions. On iPhone, notifications work only after the site is added to the home screen.

## Deployment

### Image

On a push to `main`, GitHub Actions type-checks, tests, builds, and pushes `ghcr.io/jamesduffy/duffy-wx` for `linux/amd64` and `linux/arm64`, tagged `latest` and `sha-<commit>`. Pull requests build the image but do not push it.

After the first publish, open the package settings on GitHub and check that its visibility is **public**, so the Docker host can pull without credentials.

### Portainer

1. Stacks, Add stack. Use the **Repository** option pointing at this repo with compose path `docker-compose.yml`, or paste the file into the web editor.
2. Add environment variables from [.env.example](.env.example). At minimum: `HA_URL`, `HA_TOKEN`, `STATION_LAT` and `STATION_LON`. Set `APP_PORT` if 3000 is taken. Do not set `DATA_DIR`; the stack fixes it to `/data`.
3. Deploy. The app should report **healthy** (it is checked on `/api/health`).

To update, choose **Pull and redeploy** (with re-pull image enabled), or turn on stack polling. To roll back, set `IMAGE_TAG` to an earlier `sha-<commit>`.

Without Portainer: `docker compose up -d`, with the values in `.env`.

### Connecting your Cloudflare Tunnel

The stack does not include a tunnel; it publishes the app on the Docker host for one you run separately. In your tunnel, add a public hostname `wx.duffy.xyz` with service type **HTTP** and URL `http://<docker-host>:3000` (your `APP_PORT`). Until launch, restrict the hostname with a Cloudflare Access application.

Alternatively, if `cloudflared` is a container on the same host, it can join the app's Docker network instead: `docker network connect duffy-wx_default <container>` (the network is named after the stack), then use `http://app:3000`. Declare it as an external network in the tunnel's stack so this survives recreation. You can then set `APP_BIND=127.0.0.1` so the port is not on the LAN. This does not apply to `docker-compose.local.yml`, which uses host networking.

### Local data from the hub

An alternative to Home Assistant. The app can read the Tempest hub's UDP broadcasts on port 50222 directly from the LAN. Set `TEMPEST_SOURCE` to `local`, or `auto` to fall back to the cloud. Keep the Tempest token and station ID set: the forecast and history still come from the cloud. Set `STATION_ELEVATION` (metres) so pressure can be computed.

Docker's bridge network does not receive LAN broadcasts, so deploy [docker-compose.local.yml](docker-compose.local.yml) instead of `docker-compose.yml`: paste it into the Portainer web editor, or run `docker compose -f docker-compose.local.yml up -d`. It uses the same data volume, so remove the other stack first.

- The Docker host must run **Linux** and be on the **same LAN/VLAN** as the hub. Docker Desktop on macOS or Windows will not receive the broadcasts.
- Only use this if nothing else on the host needs UDP 50222. Other listeners, such as weewx or Home Assistant's WeatherFlow integration, can clash with it (`bind EADDRINUSE` in the log, or missing data).
- If the host has a firewall, allow inbound UDP 50222 from the LAN, and TCP `APP_PORT` from wherever the tunnel connects.
- The web server listens directly on the host. Point the tunnel at `http://<docker-host>:3000` (your `APP_PORT`). `APP_BIND` sets the listen address: if `cloudflared` runs on the same host outside Docker, or with host networking, use `127.0.0.1` and point it at `http://localhost:3000`.

### Behind the proxy

The tunnel connects to the app over plain HTTP, so adapter-node has to be told how the outside world sees it:

- `ORIGIN=https://wx.duffy.xyz` sets the public URL. It must match what is in the browser's address bar, so form posts and push subscription work only through that address, not through `http://<docker-host>:3000`. With it set, `PROTOCOL_HEADER` and `HOST_HEADER` are unnecessary.
- `ADDRESS_HEADER=CF-Connecting-IP` gives the app the visitor's IP instead of the tunnel's, which rate limiting needs. The app trusts this header from whoever connects, so anyone who can reach the port directly can forge it and get round per-visitor limits. Internet visitors come through Cloudflare, which sets it, but devices on your LAN can reach the published port. Never forward the port on your router. To close the gap, narrow `APP_BIND` (or join the tunnel's network and use `127.0.0.1`), or firewall the port to the tunnel's host. If you do not use Cloudflare, set `ADDRESS_HEADER` to empty.

## Backup and restore

Everything persistent is in the `duffy-wx-data` volume. For a consistent copy of the SQLite files, stop the app while copying.

```sh
# Back up to the current directory
docker stop <app-container>
docker run --rm -v duffy-wx-data:/data:ro -v "$PWD":/backup debian:trixie-slim \
  tar czf /backup/duffy-wx-$(date +%F).tar.gz -C /data .
docker start <app-container>

# Restore (replaces the volume's contents)
docker stop <app-container>
docker run --rm -v duffy-wx-data:/data -v "$PWD":/backup:ro debian:trixie-slim \
  sh -c 'find /data -mindepth 1 -delete && tar xzf /backup/duffy-wx-YYYY-MM-DD.tar.gz -C /data && chown -R 1000:1000 /data'
docker start <app-container>
```

Keep copies somewhere other than the Docker host. Backups include push subscriptions, so treat them as private. Store the VAPID keys and tokens separately; they are not in the volume.

## Privacy

This repository and its image are public. The site is too.

- Tokens (including the Home Assistant one), real coordinates and the PurpleAir sensor index live only in environment variables on the server. The sensor index matters because PurpleAir's public map shows where a sensor is.
- The public map shows an approximate circle with a fixed, offset center, at a capped zoom.
- Public API responses are built from an allow-list of fields.
- Push notifications store only the subscription and the chosen alert types.
- Never commit `.env`, real coordinates (including in tests or fixtures) or photos. `source_poppy_photos/` is excluded from both git and the Docker build.
- Keep GitHub secret scanning and push protection on.

Weather data comes from the station through Tempest (WeatherFlow), directly or via Home Assistant; check its terms and required attribution before launch.
