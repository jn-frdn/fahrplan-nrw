// The short "What's new" list on the about page, newest first. Each item is a message key, so
// it is translated like the rest of the app; dates are Berlin calendar days.
import { m } from './paraglide/messages.js';

export interface ChangeDay {
	day: string; // YYYY-MM-DD
	items: (() => string)[];
}

export const CHANGES: ChangeDay[] = [
	{
		day: '2026-12-20',
		items: [m.changelog_map_walks, m.changelog_map_bigger, m.changelog_first_release]
	}
];
