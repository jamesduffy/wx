import { dev } from '$app/env';
import { error } from '@sveltejs/kit';

// Art preview grid: local development only.
export const load = () => {
	if (!dev) error(404, 'Not found');
};
