import type { Metric } from '../types';

export const tiles: Record<string, { title: string; metrics: Metric[]; note: string }> = {
	temperature: {
		title: 'Temperature',
		metrics: ['airTemp', 'feelsLike'],
		note: 'Air temperature is measured by the station. “Feels like” blends in wind chill when it is cold and windy, and heat index when it is hot and humid.'
	},
	wind: {
		title: 'Wind',
		metrics: ['windAvg', 'windGust'],
		note: 'The station uses ultrasonic sensors with no moving parts. A live reading arrives every few seconds; the average and gust describe the last minute. Direction is where the wind comes from.'
	},
	rain: {
		title: 'Rain',
		metrics: ['rain'],
		note: 'A haptic sensor on top of the station feels individual drops. It is an estimate, and can differ from a manual rain gauge, especially in drizzle or fog.'
	},
	humidity: {
		title: 'Humidity and dew point',
		metrics: ['humidity', 'dewPoint'],
		note: 'Relative humidity shifts with temperature. Dew point is a steadier measure of moisture: below about 55°F (13°C) feels comfortable, above 65°F (18°C) feels muggy. When air cools to the dew point, fog or dew forms.'
	},
	pressure: {
		title: 'Pressure',
		metrics: ['pressure'],
		note: 'Corrected to sea level. Falling pressure often comes before unsettled weather; rising pressure tends to mean it is clearing.'
	},
	uv: {
		title: 'UV and solar',
		metrics: ['uv', 'solarRadiation'],
		note: 'The UV index measures sunburn risk; 3 and above calls for sun protection. Solar radiation is the sun’s power arriving on each square meter.'
	},
	lightning: {
		title: 'Lightning',
		metrics: ['strikes'],
		note: 'The station picks up the radio pulse from lightning up to roughly 25 miles (40 km) away. Distances are estimates. If you can hear thunder, go indoors.'
	},
	air: {
		title: 'Air quality',
		metrics: ['aqi'],
		note: 'US Air Quality Index from fine particles (PM2.5), measured by a PurpleAir sensor and adjusted with the EPA correction. 0 to 50 is good; above 100 sensitive groups should ease off; above 150 everyone should.'
	},
	sun: {
		title: 'Sun and moon',
		metrics: [],
		note: 'Sun and moon positions are calculated for the station, not measured. Golden hour is the warm, low-angle light just after sunrise and before sunset.'
	}
};
