# duffy-wx

Duffy WX: the public site at [wx.duffy.xyz](https://wx.duffy.xyz), fed by a Tempest weather station, with air quality from PurpleAir and alerts from the National Weather Service.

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
| `TEMPEST_TOKEN` | Tempest personal access token. Empty means mock mode | none |
| `TEMPEST_STATION_ID` | Numeric station ID | none |
| `PURPLEAIR_API_KEY` | PurpleAir read key | none |
| `PURPLEAIR_SENSOR_INDEX` | Numeric sensor index | none |
| `STATION_LAT`, `STATION_LON` | Station position, server-side only | none |
| `TZ` | Station time zone | `America/Los_Angeles` |
| `DATA_DIR` | Database directory (`/data` in the container) | `./data` |
| `SITE_URL` | Public URL used in links | `https://wx.duffy.xyz` |
| `BACKFILL_START` | Station install date (YYYY-MM-DD) for history backfill | from station metadata |
| `BACKFILL_DELAY_MS` | Pause between backfill requests | `2000` |
| `LOCATION_SECRET` | Fixes the offset of the public map circle | random, stored in the database |
| `NWS_USER_AGENT` | Contact string sent to api.weather.gov | `duffy-wx weather site` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web push keys | none |
| `VAPID_SUBJECT` | Web push contact, an `https:` or `mailto:` URL | `https://wx.duffy.xyz` |

### Tempest token and station ID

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

On a push to `main`, GitHub Actions type-checks, tests, builds, and pushes `ghcr.io/<owner>/duffy-wx` for `linux/amd64` and `linux/arm64`, tagged `latest` and `sha-<commit>`. Pull requests build the image but do not push it.

After the first publish, open the package settings on GitHub and check that its visibility is **public**, so the Docker host can pull without credentials.

### Cloudflare Tunnel

1. In the Cloudflare dashboard (Zero Trust), go to Networks, Tunnels, and create a tunnel of type **Cloudflared**.
2. Copy the tunnel token (the long string after `--token` in the install command). This is `TUNNEL_TOKEN`.
3. Add a public hostname: `wx.duffy.xyz`, service type **HTTP**, URL `app:3000`.
4. Until launch, restrict the hostname with a Cloudflare Access application.

If a tunnel already runs on the host, leave `COMPOSE_PROFILES` empty, attach that `cloudflared` container to the `duffy-wx` network (`docker network connect duffy-wx <container>`, or declare the network in its own stack so it survives recreation), and point the hostname at `http://app:3000`.

### Portainer

1. Stacks, Add stack. Use the **Repository** option pointing at this repo with compose path `docker-compose.yml`, or paste the file into the web editor.
2. Add environment variables from [.env.example](.env.example). At minimum: `GHCR_OWNER`, the Tempest values, `STATION_LAT`, `STATION_LON`, `TUNNEL_TOKEN` and `COMPOSE_PROFILES=tunnel`. Do not set `DATA_DIR`; the stack fixes it to `/data`.
3. Deploy. The app should report **healthy** (it is checked on `/api/health`).

To update, choose **Pull and redeploy** (with re-pull image enabled), or turn on stack polling. To roll back, set `IMAGE_TAG` to an earlier `sha-<commit>`.

Without Portainer: `docker compose up -d`, with the values in `.env`.

### Behind the proxy

`cloudflared` connects to the app over plain HTTP inside the Docker network, so adapter-node has to be told how the outside world sees it:

- `ORIGIN=https://wx.duffy.xyz` sets the public URL. Without it, URLs and the cross-site form protection can be wrong. It must match exactly what is in the browser's address bar. With it set, `PROTOCOL_HEADER` and `HOST_HEADER` are unnecessary.
- `ADDRESS_HEADER=CF-Connecting-IP` gives the app the visitor's IP instead of the tunnel's, which rate limiting needs. Clients can forge this header if they can reach the app directly, so do not publish the port. If you do need direct LAN access, set `ADDRESS_HEADER` to empty.

No ports are published. To test from the host, add `ports: ["127.0.0.1:3000:3000"]` to the `app` service temporarily.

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

- Tokens, real coordinates and the PurpleAir sensor index live only in environment variables on the server. The sensor index matters because PurpleAir's public map shows where a sensor is.
- The public map shows an approximate circle with a fixed, offset center, at a capped zoom.
- Public API responses are built from an allow-list of fields.
- Push notifications store only the subscription and the chosen alert types.
- Never commit `.env`, real coordinates (including in tests or fixtures) or photos. `source_poppy_photos/` is excluded from both git and the Docker build.
- Keep GitHub secret scanning and push protection on.

Weather data comes from the station through the Tempest (WeatherFlow) cloud; check its terms and required attribution before launch.
