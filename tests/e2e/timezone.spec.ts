import { expect, test } from '@playwright/test';
import { SCREENS, setupScreens } from './screens';

// Review focus 1: a phone on another time zone still shows Berlin times everywhere.
const ZONES = ['Europe/Berlin', 'Europe/Istanbul', 'America/New_York'];
const screens = ['results', 'departures'].map((n) => SCREENS.find((s) => s.name === n)!);

for (const screen of screens) {
	test(`${screen.name} shows the same Berlin times in every time zone`, async ({ browser }) => {
		const texts: string[] = [];
		for (const timezoneId of ZONES) {
			const context = await browser.newContext({
				timezoneId,
				baseURL: 'http://localhost:4183',
				serviceWorkers: 'block',
				viewport: { width: 390, height: 844 }
			});
			const page = await context.newPage();
			await setupScreens(page);
			await screen.open(page);
			texts.push((await page.locator('main').innerText()).replace(/\s+/g, ' '));
			await context.close();
		}
		expect(texts[0]).toMatch(/\d{2}:\d{2}/);
		expect(texts[1]).toBe(texts[0]);
		expect(texts[2]).toBe(texts[0]);
	});
}
