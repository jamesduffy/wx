import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedCard } from './card-cache';
import { rasterize } from './raster';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="red"/></svg>';
const isPng = (png: Uint8Array) => Buffer.from(png.subarray(1, 4)).toString() === 'PNG';
const fallback = new Uint8Array([1]);

afterEach(() => vi.restoreAllMocks());

describe('rasterize', () => {
	it('renders in a child process', async () => {
		expect(isPng(await rasterize(SVG, {}))).toBe(true);
	});

	it('survives the child aborting, hanging, failing or printing nothing', async () => {
		// what a Rust panic does to its process
		await expect(rasterize(SVG, {}, { script: 'process.abort()' })).rejects.toThrow(/SIGABRT|exit 134/);
		await expect(rasterize(SVG, {}, { script: 'setInterval(() => {}, 1000)', timeoutMs: 300 })).rejects.toThrow('SIGKILL');
		await expect(rasterize('not svg', {})).rejects.toThrow('rasterizer failed');
		await expect(rasterize(SVG, {}, { script: '0' })).rejects.toThrow('exit 0');
		// the pipe closes while a large picture is still being written
		await expect(rasterize('x'.repeat(5_000_000), {}, { script: 'process.abort()' })).rejects.toThrow();
		expect(isPng(await rasterize(SVG, {}))).toBe(true);
	}, 30_000);
});

describe('cachedCard', () => {
	it('serves the fallback when the child crashes, then recovers', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		let time = 0;
		let script: string | undefined = 'process.abort()';
		const draw = vi.fn(async () => ({ png: await rasterize(SVG, {}, { script }), complete: true }));
		const card = cachedCard(draw, fallback, { now: () => time });

		const both = await Promise.all([card(), card()]);
		expect(both).toEqual([{ png: fallback, fallback: true }, { png: fallback, fallback: true }]);
		expect(draw).toHaveBeenCalledOnce();

		script = undefined;
		time = 29_000;
		expect((await card()).fallback).toBe(true); // no retry storm
		time = 31_000;
		expect((await card()).fallback).toBe(false);
		time = 31_000 + 299_000;
		await card();
		expect(draw).toHaveBeenCalledTimes(2);
		time = 31_000 + 301_000;
		await card();
		expect(draw).toHaveBeenCalledTimes(3);
	});

	it('retries an incomplete card sooner', async () => {
		let time = 0;
		const draw = vi.fn(async () => ({ png: fallback, complete: false }));
		const card = cachedCard(draw, fallback, { now: () => time });
		await card();
		time = 31_000;
		await card();
		expect(draw).toHaveBeenCalledTimes(2);
	});
});
