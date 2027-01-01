import { version } from '$app/env';

const icon = (file: string, size: number, purpose = 'any') => ({
	src: `/icons/${file}?v=${version}`,
	sizes: `${size}x${size}`,
	type: 'image/png',
	purpose
});

const manifest = {
	id: '/',
	name: 'Poppy WX',
	short_name: 'Poppy WX',
	description: 'Live conditions, forecast and history from our backyard weather station.',
	start_url: '/',
	scope: '/',
	display: 'standalone',
	background_color: '#bfe0f7',
	theme_color: '#bfdcf5',
	icons: [
		icon('icon-192.png', 192),
		icon('icon-512.png', 512),
		icon('icon-maskable-512.png', 512, 'maskable')
	]
};

export const GET = () =>
	new Response(JSON.stringify(manifest), {
		headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=3600' }
	});
