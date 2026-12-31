import { error } from '@sveltejs/kit';
import { tiles } from '#lib/ui/tiles.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ params }) => {
	if (!Object.hasOwn(tiles, params.tile)) error(404, 'There is no such reading.');
	return { tile: params.tile };
};
