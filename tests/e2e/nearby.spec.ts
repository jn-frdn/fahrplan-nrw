import { blockTiles, expect, fixture, mockEfa, pinClock, test } from './helpers';

test.beforeEach(async ({ page }) => {
	await pinClock(page, '2026-12-18T23:10:00Z');
	await blockTiles(page);
});

test('with permission already granted lists stops with their next departures', async ({
	page,
	context
}) => {
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 52.0292, longitude: 8.5325 });
	const seen: string[] = [];
	await mockEfa(page, {
		stopfinder: 'coord-bielefeld',
		dm: (url) => {
			seen.push(url.search);
			return fixture('dm-bielefeld-hbf');
		}
	});
	await page.goto('/#/nearby');
	await expect(page.getByRole('link', { name: /Bielefeld Hbf/ }).first()).toBeVisible();
	await expect(page.getByRole('figure', { name: 'Map of stops near you' })).toBeVisible();
	await expect(page.locator('ul.board').first().locator('> li')).toHaveCount(3);
	expect(seen.length).toBeGreaterThan(0);
	expect(seen.length).toBeLessThanOrEqual(5);
});

test('denied permission offers the stop search', async ({ page, context }) => {
	await context.clearPermissions();
	await mockEfa(page, { stopfinder: 'stopfinder-jahnplatz' });
	await page.addInitScript(() => {
		navigator.geolocation.getCurrentPosition = (_ok, err) =>
			err?.({ code: 1, message: '', PERMISSION_DENIED: 1 } as GeolocationPositionError);
	});
	await page.goto('/#/nearby');
	await expect(page.getByText(/asks your browser for your location/i)).toBeVisible();
	await page.getByRole('button', { name: 'Show stops near me' }).click();
	await expect(page.getByRole('alert')).toContainText('blocked');
	await expect(page.getByLabel('Search for a stop instead')).toBeVisible();
});
