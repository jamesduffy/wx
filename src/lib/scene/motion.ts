/** Deterministic 0..1 sequence, so server and client draw the same frame. */
export const frac = (i: number, seed = 0.618033988749895) => {
	const v = (i + 1) * seed;
	return v - Math.floor(v);
};

/** +1 when weather should travel to the right (wind from the west), -1 to the left. */
export const drift = (windDir: number) => (Math.sin((windDir * Math.PI) / 180) > 0 ? -1 : 1);
