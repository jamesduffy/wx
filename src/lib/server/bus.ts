import { EventEmitter } from 'node:events';
import type { LiveEvents } from '../types';

type Map_ = { [K in keyof LiveEvents]: [LiveEvents[K]] };
export const bus = new EventEmitter<Map_>();
bus.setMaxListeners(0);
