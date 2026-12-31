// Server-only configuration. Read from process.env; never import from client code.
const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));

export type TempestSource = 'cloud' | 'local' | 'auto' | 'ha';

const source = (v: string | undefined): TempestSource => (v === 'local' || v === 'auto' || v === 'ha' ? v : 'cloud');

export const config = {
	tempestToken: process.env.TEMPEST_TOKEN || null,
	tempestStationId: num(process.env.TEMPEST_STATION_ID),
	/** Where live readings come from: the cloud, the hub's UDP broadcasts, or local with cloud fallback. */
	tempestSource: source(process.env.TEMPEST_SOURCE),
	/** Sensor height above sea level in metres. Server-only: needed to correct local pressure. */
	stationElevation: num(process.env.STATION_ELEVATION),
	/** Optional sensor serial (ST-…) so other stations' broadcasts are ignored. Server-only. */
	tempestSerial: process.env.TEMPEST_SERIAL || null,
	/** Optional hub address; broadcasts from elsewhere are dropped. NAT can rewrite it. */
	tempestHubIp: process.env.TEMPEST_HUB_IP || null,
	udpPort: num(process.env.TEMPEST_UDP_PORT) ?? 50222,
	/** Home Assistant (TEMPEST_SOURCE=ha). The token is a long-lived access token. Server-only. */
	haUrl: process.env.HA_URL || null,
	haToken: process.env.HA_TOKEN || null,
	haWeatherEntity: process.env.HA_WEATHER_ENTITY || null,
	/** HA_ENTITY_<FIELD>=sensor.x overrides, keyed by <FIELD>. */
	haEntities: Object.fromEntries(Object.entries(process.env)
		.filter(([k, v]) => k.startsWith('HA_ENTITY_') && v)
		.map(([k, v]) => [k.slice('HA_ENTITY_'.length), v])) as Partial<Record<string, string>>,
	purpleAirKey: process.env.PURPLEAIR_API_KEY || null,
	purpleAirSensor: num(process.env.PURPLEAIR_SENSOR_INDEX),
	latitude: num(process.env.STATION_LAT),
	longitude: num(process.env.STATION_LON),
	timeZone: process.env.TZ || 'America/Los_Angeles',
	dataDir: process.env.DATA_DIR || './data',
	siteUrl: process.env.SITE_URL || 'https://wx.duffy.xyz',
	/** Contact string sent to api.weather.gov. Generic by default. */
	nwsUserAgent: process.env.NWS_USER_AGENT || 'duffy-wx weather site',
	vapidPublic: process.env.VAPID_PUBLIC_KEY || null,
	vapidPrivate: process.env.VAPID_PRIVATE_KEY || null,
	vapidSubject: process.env.VAPID_SUBJECT || 'https://wx.duffy.xyz',
	/** First day of history to backfill, YYYY-MM-DD. Defaults to the station's creation date. */
	backfillStart: process.env.BACKFILL_START || null,
	/** Pause between backfill requests. */
	backfillDelayMs: num(process.env.BACKFILL_DELAY_MS) ?? 2000,
	/** Optional secret fixing the public map offset; otherwise a random one is stored in the database. */
	locationSecret: process.env.LOCATION_SECRET || null,
	/** Show a sample alert in mock mode. */
	mockAlert: process.env.MOCK_ALERT === '1',
	get mock() {
		// Local sources are real data even without a token.
		return !this.tempestToken && this.tempestSource === 'cloud';
	}
};
