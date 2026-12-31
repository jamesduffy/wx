import { mkdirSync, readdirSync, rmSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { DatabaseSync, backup, type StatementSync } from 'node:sqlite';
import type { History, Metric, Range, Record_, Records } from '../types';
import { metricPlaces, round } from './round';
import { addDays, dateLabel, dayStart, yearStart } from './time';

const HOUR = 3_600_000;
/** Reports are at least a minute apart; rows closer than this are one observation seen twice. */
const SAME_OBSERVATION_MS = 55_000;
/** Longest bucket the Tempest API returns. */
const COARSEST_MS = 180 * 60_000;

/** One hour of imported long-term statistics. For rain and strikes, `mean` holds the hour's total. */
export interface StatRow { metric: Exclude<Metric, 'aqi'>; time: number; min: number; mean: number; max: number }

/** An hour with fewer stored observations than this is taken from imported statistics instead. */
const FULL_HOUR = 48;

/** One stored observation. `pressure` is sea-level corrected. */
export interface Obs {
	time: number;
	airTemp: number | null;
	feelsLike: number | null;
	humidity: number | null;
	dewPoint: number | null;
	pressure: number | null;
	stationPressure: number | null;
	windLull: number | null;
	windAvg: number | null;
	windGust: number | null;
	windDir: number | null;
	rain: number | null; // mm during the report interval
	uv: number | null;
	solarRadiation: number | null;
	illuminance: number | null;
	strikes: number | null;
	strikeDistance: number | null;
	battery: number | null;
	intervalMin: number | null;
}

const COLUMNS = [
	'time', 'airTemp', 'feelsLike', 'humidity', 'dewPoint', 'pressure', 'stationPressure', 'windLull',
	'windAvg', 'windGust', 'windDir', 'rain', 'uv', 'solarRadiation', 'illuminance', 'strikes',
	'strikeDistance', 'battery', 'intervalMin'
] as const satisfies readonly (keyof Obs)[];

type ObsMetric = Exclude<Metric, 'aqi'>;
const OBS_METRICS: ObsMetric[] = [
	'airTemp', 'feelsLike', 'humidity', 'dewPoint', 'pressure', 'windAvg', 'windGust', 'rain', 'uv',
	'solarRadiation', 'strikes'
];
const isTotal = (m: Metric) => m === 'rain' || m === 'strikes';

interface Bucket { n: number; sum: number; min: number; max: number; minTime: number; maxTime: number }

function add(map: Map<number, Bucket>, key: number, time: number, v: number) {
	const b = map.get(key);
	if (!b) return void map.set(key, { n: 1, sum: v, min: v, max: v, minTime: time, maxTime: time });
	b.n++;
	b.sum += v;
	if (v < b.min) (b.min = v), (b.minTime = time);
	if (v > b.max) (b.max = v), (b.maxTime = time);
}

export class Store {
	readonly db: DatabaseSync;
	private statements = new Map<string, StatementSync>();

	constructor(path: string, readonly timeZone: string) {
		if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
		this.db = new DatabaseSync(path);
		this.db.exec(`
			PRAGMA journal_mode = WAL;
			PRAGMA synchronous = NORMAL;
			PRAGMA busy_timeout = 5000;
			CREATE TABLE IF NOT EXISTS obs (time INTEGER PRIMARY KEY, ${COLUMNS.slice(1).map((c) => `${c} REAL`).join(', ')});
			CREATE INDEX IF NOT EXISTS obs_strikes ON obs(time) WHERE strikes > 0;
			CREATE TABLE IF NOT EXISTS air (time INTEGER PRIMARY KEY, aqi REAL NOT NULL, pm25 REAL NOT NULL);
			CREATE TABLE IF NOT EXISTS rollup (
				period TEXT NOT NULL, metric TEXT NOT NULL, bucket INTEGER NOT NULL,
				n INTEGER, sum REAL, min REAL, max REAL, minTime INTEGER, maxTime INTEGER,
				PRIMARY KEY (period, metric, bucket)
			) WITHOUT ROWID;
			CREATE TABLE IF NOT EXISTS stat (
				metric TEXT NOT NULL, time INTEGER NOT NULL, min REAL, mean REAL, max REAL,
				PRIMARY KEY (metric, time)
			) WITHOUT ROWID;
			CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
		`);
	}

	private q(sql: string): StatementSync {
		let s = this.statements.get(sql);
		if (!s) this.statements.set(sql, (s = this.db.prepare(sql)));
		return s;
	}

	private transaction(work: () => void) {
		this.db.exec('BEGIN');
		try {
			work();
			this.db.exec('COMMIT');
		} catch (e) {
			this.db.exec('ROLLBACK');
			throw e;
		}
	}

	getMeta(key: string): string | null {
		return (this.q('SELECT value FROM meta WHERE key = ?').get(key)?.value as string) ?? null;
	}

	setMeta(key: string, value: string) {
		this.q('INSERT OR REPLACE INTO meta VALUES (?, ?)').run(key, value);
	}

	/**
	 * A row covering several minutes must not be counted alongside finer rows for the same period:
	 * finer data wins. Returns false if `r` should be skipped.
	 */
	private resolveOverlap(r: Obs): boolean {
		const minutes = r.intervalMin ?? 1;
		const span = minutes * 60_000;
		if (minutes > 1 && this.q('SELECT 1 FROM obs WHERE time > ? AND time < ? AND coalesce(intervalMin, 1) < ? LIMIT 1')
			.get(r.time - span, r.time + span, minutes)) return false;
		this.q('DELETE FROM obs WHERE time > ? AND time < ? AND intervalMin > ? AND abs(time - ?) < intervalMin * 60000')
			.run(r.time - COARSEST_MS, r.time + COARSEST_MS, minutes, r.time);
		// The same reading from another source may carry a timestamp rounded to the minute.
		// Only the nearest row is replaced, so its neighbour a minute away survives.
		if (!this.q('SELECT 1 FROM obs WHERE time = ?').get(r.time))
			this.q(`DELETE FROM obs WHERE time = (SELECT time FROM obs WHERE time > ? AND time < ?
				AND coalesce(intervalMin, 1) <= ? ORDER BY abs(time - ?) LIMIT 1)`)
				.run(r.time - SAME_OBSERVATION_MS, r.time + SAME_OBSERVATION_MS, minutes, r.time);
		return true;
	}

	/** Idempotent upsert by time, then recomputes every affected hour and day. */
	insertObs(rows: Obs[]) {
		if (!rows.length) return;
		const insert = this.q(`INSERT OR REPLACE INTO obs (${COLUMNS.join(',')}) VALUES (${COLUMNS.map(() => '?').join(',')})`);
		let from = Infinity;
		let to = -Infinity;
		this.transaction(() => {
			for (const r of rows) {
				if (!this.resolveOverlap(r)) continue;
				insert.run(...COLUMNS.map((c) => r[c]));
				from = Math.min(from, r.time);
				to = Math.max(to, r.time);
			}
			// Widened because superseded coarse rows may sit just outside the batch.
			if (from <= to) this.rebuild('obs', OBS_METRICS, from - COARSEST_MS, to + COARSEST_MS);
		});
	}

	insertStats(rows: StatRow[]) {
		if (!rows.length) return;
		let from = Infinity;
		let to = -Infinity;
		this.transaction(() => {
			const insert = this.q('INSERT OR REPLACE INTO stat VALUES (?, ?, ?, ?, ?)');
			for (const r of rows) {
				insert.run(r.metric, r.time, r.min, r.mean, r.max);
				from = Math.min(from, r.time);
				to = Math.max(to, r.time);
			}
			this.rebuild('obs', OBS_METRICS, from, to);
		});
	}

	insertAir(rows: { time: number; aqi: number; pm25: number }[]) {
		if (!rows.length) return;
		let from = Infinity;
		let to = -Infinity;
		this.transaction(() => {
			const insert = this.q('INSERT OR REPLACE INTO air VALUES (?, ?, ?)');
			for (const r of rows) {
				insert.run(r.time, r.aqi, r.pm25);
				from = Math.min(from, r.time);
				to = Math.max(to, r.time);
			}
			this.rebuild('air', ['aqi'], from, to);
		});
	}

	private rebuild(table: 'obs' | 'air', metrics: Metric[], from: number, to: number) {
		const start = dayStart(from, this.timeZone);
		const end = addDays(to, 1, this.timeZone);
		const rows = this.q(`SELECT time, ${metrics.join(',')} FROM ${table} WHERE time >= ? AND time < ? ORDER BY time`)
			.iterate(start, end) as Iterable<Record<string, number | null>>;
		const hours = new Map(metrics.map((m) => [m, new Map<number, Bucket>()]));
		for (const row of rows) {
			const t = row.time as number;
			for (const m of metrics) {
				const v = row[m];
				if (v !== null) add(hours.get(m)!, t - (t % HOUR), t, v);
			}
		}
		if (table === 'obs') {
			// Each hour comes from one source only, so nothing is counted twice.
			const stats = this.q('SELECT metric, time, min, mean, max FROM stat WHERE time >= ? AND time < ?')
				.iterate(start, end) as Iterable<unknown> as Iterable<StatRow>;
			for (const r of stats) {
				const map = hours.get(r.metric);
				if (!map || (map.get(r.time)?.n ?? 0) >= FULL_HOUR) continue;
				map.set(r.time, {
					n: 60, sum: isTotal(r.metric) ? r.mean : r.mean * 60,
					min: r.min, max: r.max, minTime: r.time, maxTime: r.time
				});
			}
		}
		const days = new Map(metrics.map((m) => [m, new Map<number, Bucket>()]));
		for (const [metric, buckets] of hours) {
			const map = days.get(metric)!;
			for (const [hour, b] of [...buckets].sort((x, y) => x[0] - y[0])) {
				const day = dayStart(hour, this.timeZone);
				const d = map.get(day);
				if (!d) map.set(day, { ...b });
				else {
					d.n += b.n;
					d.sum += b.sum;
					if (b.min < d.min) (d.min = b.min), (d.minTime = b.minTime);
					if (b.max > d.max) (d.max = b.max), (d.maxTime = b.maxTime);
				}
			}
		}
		const clear = this.q('DELETE FROM rollup WHERE period = ? AND metric = ? AND bucket >= ? AND bucket < ?');
		for (const metric of metrics) for (const period of ['hour', 'day']) clear.run(period, metric, start, end);
		const write = this.q('INSERT OR REPLACE INTO rollup VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
		for (const [period, maps] of [['hour', hours], ['day', days]] as const)
			for (const [metric, buckets] of maps)
				for (const [key, b] of buckets)
					write.run(period, metric, key, b.n, b.sum, b.min, b.max, b.minTime, b.maxTime);
	}

	latestObs(): Obs | null {
		return (this.q('SELECT * FROM obs ORDER BY time DESC LIMIT 1').get() as Obs | undefined) ?? null;
	}

	firstObsTime(): number | null {
		return (this.q('SELECT min(t) AS t FROM (SELECT min(time) AS t FROM obs UNION ALL SELECT min(time) FROM stat)')
			.get()?.t as number | null) ?? null;
	}

	/** Newest stored value of one column at or before `at`, no older than `maxAgeMs`, with its report interval. */
	recent(column: keyof Obs, at: number, maxAgeMs: number): { value: number; intervalMin: number } | null {
		if (!COLUMNS.includes(column as (typeof COLUMNS)[number])) throw new Error('unknown column');
		const row = this.q(`SELECT ${column} AS value, coalesce(intervalMin, 1) AS intervalMin FROM obs
			WHERE time <= ? AND time >= ? AND ${column} IS NOT NULL ORDER BY time DESC LIMIT 1`).get(at, at - maxAgeMs);
		return (row as { value: number; intervalMin: number } | undefined) ?? null;
	}

	latestAir(): { time: number; aqi: number; pm25: number } | null {
		return (this.q('SELECT * FROM air ORDER BY time DESC LIMIT 1').get() as never) ?? null;
	}

	pressureNear(time: number): number | null {
		const row = this.q('SELECT pressure FROM obs WHERE time BETWEEN ? AND ? AND pressure IS NOT NULL ORDER BY abs(time - ?) LIMIT 1')
			.get(time - HOUR / 2, time + HOUR / 2, time);
		return (row?.pressure as number) ?? null;
	}

	/** Null when nothing at all was recorded in the period, which is not the same as none. */
	total(metric: 'rain' | 'strikes', from: number, to: number): number | null {
		return this.q(`SELECT sum(${metric}) AS v FROM obs WHERE time >= ? AND time < ?`).get(from, to)!.v as number | null;
	}

	lastStrike(): { time: number; distance: number | null } | null {
		const row = this.q('SELECT time, strikeDistance AS distance FROM obs WHERE strikes > 0 ORDER BY time DESC LIMIT 1').get();
		return (row as { time: number; distance: number | null } | undefined) ?? null;
	}

	history(metric: Metric, range: Range, now = Date.now()): History {
		type Row = { time: number; min: number; sum: number; n: number; max: number };
		let bucketMs: number;
		let rows: Row[];
		if (range === '24h') {
			bucketMs = 300_000;
			const table = metric === 'aqi' ? 'air' : 'obs';
			// `metric` comes from the Metric union; the route validates it.
			rows = this.q(`SELECT (time / ${bucketMs}) * ${bucketMs} AS time, min(${metric}) AS min, sum(${metric}) AS sum,
				count(${metric}) AS n, max(${metric}) AS max FROM ${table}
				WHERE time > ? AND time <= ? AND ${metric} IS NOT NULL GROUP BY 1 ORDER BY 1`)
				.all(now - 24 * HOUR, now) as unknown as Row[];
		} else {
			const hourly = range === '7d' || range === '30d';
			bucketMs = hourly ? HOUR : 24 * HOUR;
			const from = range === '7d' ? now - 7 * 24 * HOUR
				: range === '30d' ? now - 30 * 24 * HOUR
				: range === '1y' ? addDays(now, -365, this.timeZone)
				: 0;
			rows = this.q(`SELECT bucket AS time, min, sum, n, max FROM rollup
				WHERE period = ? AND metric = ? AND bucket >= ? AND bucket <= ? ORDER BY bucket`)
				.all(hourly ? 'hour' : 'day', metric, from, now) as unknown as Row[];
		}
		const total = isTotal(metric);
		const places = metricPlaces(metric);
		return {
			metric,
			range,
			bucketMs,
			points: rows.map((r) => ({
				time: r.time,
				min: round(r.min, places),
				avg: round(total ? r.sum : r.sum / r.n, places),
				max: round(r.max, places)
			}))
		};
	}

	records(now = Date.now()): Records {
		const specs: [Record_['key'], string, Metric, 'max' | 'min' | 'sum'][] = [
			['highTemp', 'Highest temperature', 'airTemp', 'max'],
			['lowTemp', 'Lowest temperature', 'airTemp', 'min'],
			['maxGust', 'Strongest gust', 'windGust', 'max'],
			['wettestDay', 'Wettest day', 'rain', 'sum'],
			['highPressure', 'Highest pressure', 'pressure', 'max'],
			['lowPressure', 'Lowest pressure', 'pressure', 'min'],
			['maxUv', 'Highest UV index', 'uv', 'max'],
			['mostStrikes', 'Most lightning strikes in a day', 'strikes', 'sum']
		];
		const since = (from: number) => {
			const out: Record_[] = [];
			for (const [key, label, metric, kind] of specs) {
				const time = kind === 'sum' ? 'bucket' : `${kind}Time`;
				const row = this.q(`SELECT ${kind} AS value, ${time} AS time FROM rollup
					WHERE period = 'day' AND metric = ? AND bucket >= ?
					ORDER BY ${kind} ${kind === 'min' ? 'ASC' : 'DESC'}, bucket ASC LIMIT 1`).get(metric, from);
				if (!row || (kind === 'sum' && Number(row.value) <= 0)) continue;
				out.push({ key, label, metric, value: round(Number(row.value), metricPlaces(metric)), time: Number(row.time) });
			}
			return out;
		};
		return { since: this.firstObsTime(), allTime: since(0), thisYear: since(yearStart(now, this.timeZone)) };
	}

	/** Consistent online copy into `dir`, keeping the newest `keep` files. */
	async backup(dir: string, now = Date.now(), keep = 14) {
		mkdirSync(dir, { recursive: true });
		const target = join(dir, `wx-${dateLabel(now, this.timeZone)}.db`);
		await backup(this.db, `${target}.tmp`);
		renameSync(`${target}.tmp`, target);
		const old = readdirSync(dir).filter((f) => /^wx-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -keep);
		for (const f of old) rmSync(join(dir, f));
	}

	close() {
		this.db.close();
	}
}
