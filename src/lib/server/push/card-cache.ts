export interface Drawn {
	png: Uint8Array<ArrayBuffer>;
	/** false when there was no data to draw yet, so it is worth retrying soon */
	complete: boolean;
}

export interface Card {
	png: Uint8Array<ArrayBuffer>;
	fallback: boolean;
}

/**
 * One drawing at a time, however many requests arrive. Failures are cached briefly too,
 * so a picture that crashes the rasterizer cannot be used to start processes in a loop.
 */
export function cachedCard(
	draw: () => Promise<Drawn>,
	fallback: Uint8Array<ArrayBuffer>,
	{ cacheMs = 5 * 60_000, retryMs = 30_000, now = Date.now } = {}
): () => Promise<Card> {
	let cache: { expires: number; card: Promise<Card> } | null = null;

	return () => {
		if (cache && cache.expires > now()) return cache.card;
		const entry = { expires: Infinity, card: null as unknown as Promise<Card> };
		cache = entry;
		entry.card = draw().then(
			({ png, complete }) => {
				entry.expires = now() + (complete ? cacheMs : retryMs);
				return { png, fallback: false };
			},
			(error: Error) => {
				console.error('[og]', error.message);
				entry.expires = now() + retryMs;
				return { png: fallback, fallback: true };
			}
		);
		return entry.card;
	};
}
