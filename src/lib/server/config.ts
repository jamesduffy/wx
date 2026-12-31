// Server-only configuration. Read from process.env; never import from client code.
const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));

export const config = {
	tempestToken: process.env.TEMPEST_TOKEN || null,
	tempestStationId: num(process.env.TEMPEST_STATION_ID),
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
		return !this.tempestToken;
	}
};
