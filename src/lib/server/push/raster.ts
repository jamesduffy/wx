// SVG to PNG in a child process. A panic inside resvg's native code aborts the process it runs
// in (try/catch cannot stop it, and a worker thread would take the server with it).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type { ResvgRenderOptions } from '@resvg/resvg-js';

// Passed with -e, so there is no script file to ship: adapter-node only copies build/.
const CHILD = `
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c)).on('end', () => {
	const { Resvg } = require(process.argv[1]);
	const { svg, options } = JSON.parse(Buffer.concat(chunks));
	process.stdout.write(new Resvg(svg, options).render().asPng());
});`;

const MAX_PNG = 10 * 1024 * 1024;

export function rasterize(
	svg: string,
	options: ResvgRenderOptions,
	{ timeoutMs = 15_000, script = CHILD } = {}
): Promise<Uint8Array<ArrayBuffer>> {
	// the child's working directory is not ours to assume, so give it the full path
	const resvg = createRequire(import.meta.url).resolve('@resvg/resvg-js');

	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, ['-e', script, resvg], {
			env: {}, // it needs nothing, least of all the API tokens
			timeout: timeoutMs,
			killSignal: 'SIGKILL'
		});
		const out: Buffer[] = [];
		let size = 0;
		let errors = '';
		child.stdout.on('data', (chunk: Buffer) => {
			if ((size += chunk.length) > MAX_PNG) child.kill('SIGKILL');
			else out.push(chunk);
		});
		child.stderr.on('data', (chunk) => (errors = (errors + chunk).slice(0, 500)));
		// a child that dies early closes the pipe while we are still writing
		child.stdin.on('error', () => {});
		child.on('error', reject);
		child.on('close', (code, signal) => {
			const png = Buffer.concat(out);
			if (code === 0 && png.subarray(1, 4).toString() === 'PNG') resolve(new Uint8Array(png));
			else reject(new Error(`rasterizer failed (${signal ?? `exit ${code}`}) ${errors.trim()}`));
		});
		child.stdin.end(JSON.stringify({ svg, options }));
	});
}
