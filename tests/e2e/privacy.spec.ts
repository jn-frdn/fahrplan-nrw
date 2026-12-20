import { expect, test } from './helpers';
import { SCREENS, setupScreens } from './screens';

// Across a full flow every request goes to the app, westfalenfahrplan.de or the tile host, and
// nothing that reaches the app or tile host carries a place id, search text or coordinate.
const ALLOWED = new Set([
	'http://localhost:4183',
	'https://www.westfalenfahrplan.de',
	'https://fahrplan-tiles.01j.uk'
]);

test('requests stay on three hosts and the app and tile hosts see no place data', async ({
	page
}) => {
	const urls: string[] = [];
	page.on('request', (r) => urls.push(r.url()));
	await setupScreens(page);
	await page.goto('/');
	await page.getByRole('combobox', { name: 'From' }).fill('Jahnplatz');
	for (const screen of SCREENS) await screen.open(page);
	expect(urls.length).toBeGreaterThan(10);
	for (const u of urls) {
		const url = new URL(u);
		if (url.protocol === 'data:' || url.protocol === 'blob:') continue;
		expect(ALLOWED.has(url.origin), u).toBe(true);
		if (url.origin !== 'https://www.westfalenfahrplan.de') {
			expect(u, u).not.toMatch(/de(%3A|:)\d{5}|Jahnplatz|Bielefeld|Paderborn|52\.0\d|8\.53\d/i);
		}
	}
});
