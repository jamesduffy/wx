import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// Scripts, workers and connections are limited to what the app uses: its own files (SvelteKit
			// adds nonces or hashes for its inline ones), the radar map's two hosts and Cloudflare Web
			// Analytics. Styles are left open for the map and Svelte's style attributes.
			csp: {
				mode: 'auto',
				directives: {
					'script-src': ['self', 'https://static.cloudflareinsights.com'],
					'worker-src': ['self', 'blob:'],
					'connect-src': ['self', 'https://tiles.openfreemap.org', 'https://iem.weather.im', 'https://cloudflareinsights.com'],
					'img-src': ['self', 'data:', 'blob:', 'https://tiles.openfreemap.org', 'https://iem.weather.im'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self']
				}
			}
		})
	]
});
