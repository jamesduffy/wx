# Poppy WX (wx.duffy.xyz): build plan

Poppy WX: a public, showcase-quality weather site fed by our Tempest, for family first and curious neighbors second.

## Decisions

| Topic | Decision |
|---|---|
| Audience | Family, plus neighbors who might be interested |
| Look | Illustrated living sky on top of a clean, native-app layout with deep technical detail |
| First glance | Big current temperature |
| Mascot | Poppy, by name. No people in the artwork |
| Art style | Flat vector (SVG) |
| Units | US by default, metric toggle |
| Location | Approximate circle (about half a mile across) with rain radar |
| History | Everything since the station was installed |
| Data | Tempest cloud API; air quality from the PurpleAir API |
| Stack | TypeScript, SvelteKit, SQLite |
| Hosting | One Docker image on GHCR, run with Portainer / docker-compose, exposed by a Cloudflare Tunnel that runs separately |
| Alerts | Web push |
| Release | One launch with everything |
| Repo | Public |

## What it looks and feels like

### Home screen (phone first)

1. **Scene** (top, about two thirds of the screen; a full-width banner on desktop): sky, weather and Poppy. Big temperature, feels-like, condition, today's high and low, "updated N seconds ago".
2. **Alert banner**, only when the National Weather Service has one active.
3. **Next 24 hours**: scrollable hourly strip with temperature curve and rain chance.
4. **10-day forecast**: range bars.
5. **Tiles**: wind (compass that moves live), rain, humidity and dew point, pressure and trend, UV and solar, lightning, air quality, sun and moon.
6. **Radar map** with the approximate station circle.
7. **Footer**: station health, about, Tempest attribution.

Tap any tile for its detail view: charts (24 h, 7 d, 30 d, 1 y, all), min/max/average, records, derived values (wet bulb, delta T, air density and so on) and a short note on what the number means. On desktop the tiles become a grid beside the scene.

Other pages: **History and records**, **Station** (hardware, battery, signal, how it works).

Visual rules: system font stack, tabular numerals, translucent cards over the sky, light and dark following the sun, reduced-motion support, readable contrast over every sky.

### Living sky

The scene is built from independent layers, so combinations don't each need their own drawing:

- **Sky**: dawn, day, golden hour, dusk, night, driven by the real sun position. Real moon phase at night.
- **Weather**: clear, partly cloudy, overcast, fog, drizzle, rain, storm, snow, smoke/haze. Cloud and rain speed and slant follow the measured wind.
- **Setting**: indoors by a window, lawn, trail under cypress trees.
- **Poppy**: a jointed, animated dog, small in a wide world so she has room to walk, trot and run, plus an outfit. She picks varied activities for the current mood, turns at the edges and pauses naturally.
- **Live moments**: lightning flash on a strike (she barks outside, hides in her chair inside), first raindrops when rain starts (she looks up and shakes off), ears and leaves reacting to a gust.

| Mood | Where | What Poppy does |
|---|---|---|
| Official alert | Indoors | Watches from the window, tiny chair, peeks out |
| Storm | Indoors | Tiny chair, hiding and peeking at the lightning, watching the window |
| Rain or drizzle, day | Lawn, raincoat | Splashes in puddles, shakes off, wanders, sniffs |
| Rain or drizzle, night | Indoors | Tiny chair, watching the window |
| Poor air quality | Indoors | Plays with her ball, chair, window, flop |
| Night | Indoors | Curled asleep in her bed; tail twitches, dreams, stirs now and then |
| Snow | Lawn, sweater | Catches flakes, zoomies, visible breath |
| Cold | Sweater | Brisk trotting, play bows, visible breath |
| Hot and sunny | Lawn, sunglasses, paddling pool | Pants in the shade, paddles, shakes off |
| Breezy | Trail | Chases leaves, ears flapping, sits into the wind |
| Fog | Trail or lawn | Nose-first sniffing, stops to listen |
| Cool and dry | Trail | Wanders, sniffs, ball, brisk trots |
| Nice and mild | Lawn | Zoomies, ball and butterfly chases, grass flop, sniffing |

When several apply, the order is the table's order, top to bottom.

Motion is transform-only, stops while the scene is offscreen or the tab is hidden, and is replaced by a calm still pose for visitors who prefer reduced motion. The server-rendered frame (and the share card) is that still pose.

**Character sheet**: white coat; tan ears and eye patches; white blaze; dark nose and muzzle; round tan spot on her back and another at the hip; freckled skin on chest and legs; one ear that folds; long thin tail; no collar, harness, tag or eyebrows; short lashes. Reference photos are in `source_poppy_photos/`, which is git-ignored and stays out of the repo and the image.

## Architecture

```
Tempest hub -> WeatherFlow cloud --REST + WebSocket--+
PurpleAir API ---------------------------------------+-> SvelteKit server -> Cloudflare Tunnel (separate) -> visitors
NWS alerts API --------------------------------------+      | SQLite (volume)      (live updates via SSE)
                                                            +-> web push
```

- **One container, one process**: web server, collector, scheduler and push sender.
- **Live**: the server holds one WebSocket to Tempest (observations, rapid wind, rain start, lightning) and fans out to browsers with Server-Sent Events. Visitors never call upstream APIs, so traffic doesn't affect rate limits.
- **Fallback**: if the socket drops, poll REST each minute and show the data's age. The site keeps serving the last known reading.
- **Forecast**: fetched every 15 to 30 minutes and cached.
- **Air quality**: PurpleAir every 5 to 10 minutes, with the EPA correction applied before computing AQI. Its API is metered by points, so request only the fields needed.
- **Storage**: raw observations kept indefinitely (about 525k rows a year), with hourly and daily rollups for charts and records. Nightly SQLite backup.
- **Backfill**: a resumable, throttled job walks history from the install date in small windows to keep fine resolution, and fills gaps after downtime.

### Privacy and security

- Real coordinates and all tokens stay in server environment variables.
- Public API responses are built from an allow-list of fields, so station metadata can't leak through.
- The map circle uses a **fixed, offset** center, not the true point in the middle of a circle, and doesn't change between restarts. Map zoom is capped.
- PurpleAir sensor ID stays server-side: its public map shows the sensor's location.
- Push stores only the subscription and chosen alert types, with one-click unsubscribe and rate limits.
- Public repo: `.env.example` only, secret scanning on, no photos, no real coordinates in code, tests or fixtures.

### Features around the site

- **Installable app (PWA)**: icon of Poppy, offline shell. On iPhone, push works only after adding to the home screen.
- **Notifications**, chosen per subscriber: rain starting, lightning nearby, high wind, freeze, poor air, NWS warnings. Each has a cooldown and there are optional quiet hours.
- **Share cards**: link preview image generated on the server with temperature and scene.

### Deployment

- GitHub Actions: lint, test, build, push `ghcr.io/<owner>/duffy-wx` tagged `latest` and by commit.
- `docker-compose.yml` for Portainer: app, data volume, health check and a configurable published port. The Cloudflare Tunnel is not part of the stack.
- Updates: Portainer stack polling or a manual re-pull.

## Build order

All of this ships in one launch; the order puts the risky parts first.

1. **Art and design prototype**: Poppy character sheet, three scenes, home screen with fake data. *Approval gate.*
2. **Skeleton and pipeline**: SvelteKit, Docker, Actions, public hostname on the existing tunnel, placeholder at wx.duffy.xyz (access-restricted until launch).
3. **Data**: collector, database, backfill, live stream.
4. **Home screen and detail views**, forecast, sun and moon, air quality, NWS alerts.
5. **Full scene set** and live moments.
6. **History and records**, station page, radar map.
7. **PWA, notifications, share cards.**
8. **Polish and launch**: performance, accessibility, real-phone testing, privacy check of every public response.

## To verify before relying on it

The Tempest docs are a JavaScript app that couldn't be read automatically, so these are unconfirmed:

- [ ] Terms for showing our own station publicly, and the required credit wording
- [ ] REST and WebSocket endpoints, rate limits, history resolution by time range
- [ ] Radar tile provider and its terms (candidates: Iowa Environmental Mesonet, RainViewer)
- [ ] Basemap provider (candidate: MapLibre with OpenFreeMap)
- [ ] PurpleAir point cost at the chosen polling interval

## Still needed

- [ ] Tempest personal access token (tempestwx.com, Settings, Data Authorizations) and station ID
- [ ] PurpleAir read API key and sensor index
- [ ] Docker host architecture (amd64 or arm64)
