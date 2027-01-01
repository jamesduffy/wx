// Rerun after the art changes: node src/lib/pwa/make-icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const path = (/** @type {string} */ p) => fileURLToPath(new URL(`../../../static/${p}`, import.meta.url));
const art = readFileSync(path('art/poppy-icon.svg'), 'utf8');

// Maskable icons are cropped to a circle or squircle, so shrink the art onto its own background colour.
const inner = art.replace(/<svg([^>]*?) width="512" height="512"/, '<svg$1 x="31" y="31" width="450" height="450"');
if (inner === art) throw new Error('unexpected poppy-icon.svg header');
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#2f74c4"/>${inner}</svg>`;

// Android status bar badge: only the alpha channel is used, so draw a white paw.
const paw = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" fill="#fff"><ellipse cx="48" cy="64" rx="24" ry="20"/><ellipse cx="17" cy="45" rx="10" ry="13"/><ellipse cx="35" cy="23" rx="10" ry="13"/><ellipse cx="61" cy="23" rx="10" ry="13"/><ellipse cx="79" cy="45" rx="10" ry="13"/></svg>`;

mkdirSync(path('icons'), { recursive: true });
for (const [file, svg, width] of /** @type {[string, string, number][]} */ ([
	['icon-192.png', art, 192],
	['icon-512.png', art, 512],
	['icon-maskable-512.png', maskable, 512],
	['apple-touch-icon.png', art, 180],
	['badge-96.png', paw, 96]
])) {
	writeFileSync(path(`icons/${file}`), new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng());
	console.log(file);
}

// Served by /og.png if drawing the live share card ever fails.
const poppy = art.replace(/<svg([^>]*?) width="512" height="512"/, '<svg$1 x="760" y="125" width="380" height="380"');
const card = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#2f74c4"/><g font-family="Poppins" fill="#fff"><text x="72" y="310" font-size="120" font-weight="600">Poppy WX</text><text x="76" y="380" font-size="40">Live backyard weather</text><text x="76" y="562" font-size="28">wx.duffy.xyz</text></g>${poppy}</svg>`;
const font = (/** @type {string} */ name) =>
	fileURLToPath(new URL(`../server/push/fonts/Poppins-${name}.ttf`, import.meta.url));
writeFileSync(
	fileURLToPath(new URL('../server/push/og-fallback.png', import.meta.url)),
	new Resvg(card, { font: { fontFiles: [font('Regular'), font('SemiBold')], loadSystemFonts: false } }).render().asPng()
);
console.log('og-fallback.png');

// Browsers ask for /favicon.ico unprompted. An .ico is a small directory followed by PNGs.
const sizes = [16, 32, 48];
const images = sizes.map((width) => new Resvg(art, { fitTo: { mode: 'width', value: width } }).render().asPng());
const head = Buffer.alloc(6 + 16 * images.length);
head.writeUInt16LE(1, 2); // type: icon
head.writeUInt16LE(images.length, 4);
let offset = head.length;
images.forEach((png, i) => {
	const at = 6 + 16 * i;
	head.writeUInt8(sizes[i], at);
	head.writeUInt8(sizes[i], at + 1);
	head.writeUInt16LE(1, at + 4); // planes
	head.writeUInt16LE(32, at + 6); // bits per pixel
	head.writeUInt32LE(png.length, at + 8);
	head.writeUInt32LE(offset, at + 12);
	offset += png.length;
});
writeFileSync(path('favicon.ico'), Buffer.concat([head, ...images]));
console.log('favicon.ico');
