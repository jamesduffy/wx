// The 1200x630 link preview: conditions on the left, the living sky with Poppy on the right.
import { VIEW } from '#lib/scene/world.ts';
import type { Condition, DayPart, Snapshot } from '#lib/types.ts';

const PANEL = 504; // width of the scene's side of the card

const BACKGROUNDS: Record<DayPart, [string, string]> = {
	dawn: ['#3d4a7a', '#8a5a78'],
	day: ['#1d5c96', '#2f7fb8'],
	golden: ['#8a4a3a', '#a86a30'],
	dusk: ['#2b2a5e', '#6d3f66'],
	night: ['#0b1230', '#1d2a52']
};

const CONDITIONS: Record<Condition, string> = {
	clear: 'Clear',
	'partly-cloudy': 'Partly cloudy',
	cloudy: 'Cloudy',
	fog: 'Foggy',
	drizzle: 'Drizzle',
	rain: 'Rain',
	storm: 'Storm',
	snow: 'Snow',
	haze: 'Hazy'
};

const f = (c: number) => `${Math.round((c * 9) / 5 + 32)}°`;
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Places the scene's drawing in the right-hand panel, fitted as `xMidYMax meet` would.
 * Deliberately not a nested <svg>: the world is wider than its viewBox, and resvg panics
 * on the clipping a nested viewport then needs. Whatever spills left is painted over.
 */
function placeScene(sceneSvg: string): string {
	const open = sceneSvg.indexOf('>', sceneSvg.indexOf('<svg')) + 1;
	const drawing = sceneSvg.slice(open, sceneSvg.lastIndexOf('</svg>'));
	const scale = Math.min(PANEL / VIEW.width, 630 / VIEW.height);
	const x = 1200 - PANEL / 2 - (VIEW.x + VIEW.width / 2) * scale;
	const y = 630 - (VIEW.y + VIEW.height) * scale;
	return `<g transform="translate(${x} ${y}) scale(${scale})">${drawing}</g>`;
}

/**
 * `condition` is the scene's: it already weighs the rain gauge, lightning and air quality,
 * and has a value when there is no forecast.
 */
export function cardSvg(
	snapshot: Snapshot | null,
	sceneSvg: string,
	dayPart: DayPart,
	timeZone: string,
	condition: Condition | undefined = snapshot?.forecast?.condition
): string {
	const [top, bottom] = BACKGROUNDS[dayPart];
	const current = snapshot?.current;
	const today = snapshot?.forecast?.daily[0];

	const text = (y: number, size: number, value: string, weight = 400, opacity = 1) =>
		`<text x="72" y="${y}" font-family="Poppins" font-size="${size}" font-weight="${weight}" fill="#fff" fill-opacity="${opacity}">${escape(value)}</text>`;

	const lines = [text(96, 34, 'Duffy WX', 600)];
	if (current) {
		const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(current.time);
		lines.push(
			text(330, 220, f(current.airTemp), 600),
			text(410, 46, condition ? CONDITIONS[condition] : 'Right now', 600),
			text(466, 30, [
				current.feelsLike === null ? '' : `Feels like ${f(current.feelsLike)}`,
				today ? `High ${f(today.high)}  Low ${f(today.low)}` : ''
			].filter(Boolean).join('  ·  ')),
			text(562, 24, `wx.duffy.xyz  ·  ${snapshot.mock ? 'sample data' : `as of ${time}`}`, 400, 0.85)
		);
	} else {
		lines.push(text(330, 56, 'Live backyard weather', 600), text(562, 24, 'wx.duffy.xyz', 400, 0.85));
	}

	return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<defs><linearGradient id="card-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>
${placeScene(sceneSvg)}
<rect width="${1200 - PANEL}" height="630" fill="url(#card-bg)"/>
${lines.join('\n')}
</svg>`;
}
