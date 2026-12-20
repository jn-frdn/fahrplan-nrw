import AxeBuilder from '@axe-core/playwright';
import { expect, fixture, mockEfa, pinClock, test, type Page } from './helpers';
import type { Locator } from '@playwright/test';

interface Stored {
	savedPlaces: { label: string; place: { id: string } }[];
	recentPlaces: { id: string }[];
}

const STORAGE_KEY = 'fahrplan:v1';
// 10:00 in Berlin (winter time, UTC+1).
const NOW = '2026-12-19T09:00:00Z';

const HBF = {
	id: 'de:05711:5500',
	name: 'Bielefeld, Hauptbahnhof',
	lat: 52.0293,
	lon: 8.5327,
	kind: 'stop'
};
const JAHNPLATZ = {
	id: 'de:05711:5272',
	name: 'Bielefeld, Jahnplatz',
	lat: 52.023695,
	lon: 8.534112,
	kind: 'stop'
};
const PADERBORN = {
	id: 'de:05774:3207',
	name: 'Paderborn, Hauptbahnhof',
	lat: 51.7134,
	lon: 8.743,
	kind: 'stop'
};

// A synthetic stop finder answer: Köln Hbf matches a little better, Bielefeld Hbf is within
// 30 points, so a reference point near Bielefeld puts Bielefeld first.
const HAUPTBAHNHOF = {
	locations: [
		{
			id: 'de:05315:11201',
			name: 'Köln, Hauptbahnhof',
			coord: [50.943, 6.9589],
			type: 'stop',
			matchQuality: 950
		},
		{
			id: HBF.id,
			name: HBF.name,
			coord: [HBF.lat, HBF.lon],
			type: 'stop',
			matchQuality: 940
		}
	]
};

const PADERBORN_ANSWER = {
	locations: [
		{
			id: PADERBORN.id,
			name: PADERBORN.name,
			coord: [PADERBORN.lat, PADERBORN.lon],
			type: 'stop',
			matchQuality: 960
		}
	]
};

const stopfinder = (url: URL) => {
	const q = url.searchParams.get('name_sf') ?? '';
	if (q.startsWith('Haupt')) return HAUPTBAHNHOF;
	if (q.startsWith('Pad')) return PADERBORN_ANSWER;
	return fixture('stopfinder-jahnplatz');
};

/** Put saved and recent places on the device before the app starts. */
async function seed(page: Page, data: Record<string, unknown>): Promise<void> {
	await page.goto('/');
	// Let the app finish starting: reloading mid-import makes WebKit report the cancelled
	// module load ("Importing a module script failed") as an uncaught error.
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
		STORAGE_KEY,
		JSON.stringify({ v: 1, ...data })
	] as const);
	await page.reload();
}

const stored = (page: Page): Promise<Stored> =>
	page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}') as Stored, STORAGE_KEY);

const from = (page: Page) => page.getByRole('combobox', { name: 'From' });
const to = (page: Page) => page.getByRole('combobox', { name: 'To' });
const optionsButton = (page: Page) => page.getByRole('button', { name: /^Options(?! for)/ });
const search = (page: Page) => page.getByRole('button', { name: 'Search', exact: true });
const chips = (page: Page, name: string) =>
	page.locator('.plan-chips').getByRole('group', { name });

/** A chip's ⋯ button; the chip text sits in Unicode isolates inside the label. */
const menuButton = (row: Locator, chip: string) =>
	row.getByRole('button', { name: `Options for \u2068${chip}\u2069`, exact: true });

/** The query of the results hash the app navigated to. */
async function resultsQuery(page: Page): Promise<URLSearchParams> {
	await page.waitForURL(/#\/results\?/);
	const hash = new URL(page.url()).hash;
	return new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
}

async function pick(page: Page, field: Locator, text: string, option: RegExp): Promise<void> {
	await field.fill(text);
	await page.getByRole('option', { name: option }).click();
}

async function seriousA11yProblems(page: Page): Promise<string[]> {
	const { violations } = await new AxeBuilder({ page }).analyze();
	return violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
}

/** Press Tab until `target` has focus (keyboard only), failing after 40 presses. */
async function tabTo(page: Page, target: Locator): Promise<void> {
	for (let i = 0; i < 40; i++) {
		if (await target.evaluate((el) => el === document.activeElement)) return;
		await page.keyboard.press('Tab');
	}
	await expect(target).toBeFocused();
}

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
	const errors: string[] = [];
	pageErrors.set(page, errors);
	page.on('pageerror', (e) => errors.push(e.message));
	await pinClock(page, NOW);
	// Searching opens the results screen, which asks for trips: answer with none.
	await mockEfa(page, { trip: () => ({ journeys: [] }) });
});

test.afterEach(({ page }) => {
	expect(pageErrors.get(page), 'uncaught errors in the page').toEqual([]);
});

test('fill From and To, swap swaps them, search leaves now', async ({ page }) => {
	await mockEfa(page, { stopfinder });
	await page.goto('/');
	await pick(page, from(page), 'Jahn', /Bielefeld, Jahnplatz/);
	await pick(page, to(page), 'Pader', /Paderborn, Hauptbahnhof/);
	await page.getByRole('button', { name: 'Swap start and destination' }).click();
	await expect(from(page)).toHaveValue('Paderborn, Hauptbahnhof');
	await expect(to(page)).toHaveValue('Bielefeld, Jahnplatz');

	await expect(page.getByRole('radio', { name: 'Now' })).toBeChecked();
	await search(page).click();
	const q = await resultsQuery(page);
	expect(q.get('f')).toBe(PADERBORN.id);
	expect(q.get('to')).toBe(JAHNPLATZ.id);
	expect(q.get('m')).toBe('dep');
	expect(q.get('t')).toBe('2026-12-19T10:00');
	expect(q.has('o')).toBe(false);
});

test('Arrive by and Leave at search the chosen Berlin date and time', async ({ page }) => {
	await seed(page, { recentPlaces: [JAHNPLATZ, HBF] });
	await chips(page, 'Recent')
		.getByRole('button', { name: 'Bielefeld, Hauptbahnhof', exact: true })
		.click();
	await chips(page, 'Recent')
		.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true })
		.click();

	await expect(page.getByLabel('Date')).toHaveCount(0);
	await page.getByRole('radio', { name: 'Arrive by' }).check();
	await expect(page.getByRole('radio', { name: 'Arrive by' })).toBeChecked();
	// Prefilled with the current Berlin time.
	await expect(page.getByLabel('Date')).toHaveValue('2026-12-19');
	await expect(page.getByLabel('Time')).toHaveValue('10:00');
	await page.getByLabel('Date').fill('2026-12-20');
	await page.getByLabel('Time').fill('08:30');
	expect(await seriousA11yProblems(page)).toEqual([]);
	await search(page).click();
	let q = await resultsQuery(page);
	expect(q.get('m')).toBe('arr');
	expect(q.get('t')).toBe('2026-12-20T08:30');
	expect(q.get('f')).toBe(HBF.id);
	expect(q.get('to')).toBe(JAHNPLATZ.id);

	// Back on Plan the trip is still filled in.
	await page.goBack();
	await expect(from(page)).toHaveValue('Bielefeld, Hauptbahnhof');
	await page.getByRole('radio', { name: 'Leave at' }).check();
	await page.getByLabel('Time').fill('23:45');
	await search(page).click();
	q = await resultsQuery(page);
	expect(q.get('m')).toBe('dep');
	expect(q.get('t')).toBe('2026-12-20T23:45');
});

test('Search without places says what is missing', async ({ page }) => {
	await mockEfa(page, { stopfinder });
	await page.goto('/');
	await search(page).click();
	await expect(page.getByRole('alert')).toHaveText("Choose where you're starting from.");
	await expect(from(page)).toBeFocused();
	await pick(page, from(page), 'Jahn', /Bielefeld, Jahnplatz/);
	await search(page).click();
	await expect(page.getByRole('alert')).toHaveText('Choose where you want to go.');
	await expect(to(page)).toBeFocused();
	await pick(page, to(page), 'Jahn', /Bielefeld, Jahnplatz/);
	await search(page).click();
	await expect(page.getByRole('alert')).toHaveText('Start and destination are the same.');
	expect(page.url()).not.toContain('results');
});

test('saved and recent chips fill the fields; chip menus rename and remove', async ({ page }) => {
	await seed(page, {
		savedPlaces: [{ label: 'Station', place: HBF }],
		recentPlaces: [JAHNPLATZ, PADERBORN]
	});
	const saved = chips(page, 'Saved places');
	const recent = chips(page, 'Recent');
	await saved.getByRole('button', { name: 'Station', exact: true }).click();
	await expect(from(page)).toHaveValue('Bielefeld, Hauptbahnhof');
	await recent.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true }).click();
	await expect(to(page)).toHaveValue('Bielefeld, Jahnplatz');
	expect(await seriousA11yProblems(page)).toEqual([]);

	// Rename the saved place.
	const menu = menuButton(saved, 'Station');
	await expect(menu).toHaveAttribute('aria-haspopup', 'dialog');
	await menu.click();
	const sheet = page.getByRole('dialog', { name: 'Station' });
	await expect(sheet).toBeVisible();
	expect(await seriousA11yProblems(page)).toEqual([]);
	await sheet.getByRole('button', { name: 'Rename' }).click();
	const name = sheet.getByRole('textbox', { name: 'Name' });
	await expect(name).toHaveValue('Station');
	await expect(name).toBeFocused();
	await name.fill('Main station');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(sheet).toBeHidden();
	await expect(saved.getByRole('button', { name: 'Main station', exact: true })).toBeVisible();
	expect((await stored(page)).savedPlaces[0].label).toBe('Main station');
	await expect(menuButton(saved, 'Main station')).toBeFocused();

	// Remove a recent place.
	await menuButton(recent, 'Paderborn, Hauptbahnhof').click();
	const recentSheet = page.getByRole('dialog', { name: 'Paderborn, Hauptbahnhof' });
	await expect(recentSheet.getByRole('button', { name: 'Rename' })).toHaveCount(0);
	await recentSheet.getByRole('button', { name: 'Remove' }).click();
	await expect(recentSheet).toBeHidden();
	await expect(
		recent.getByRole('button', { name: 'Paderborn, Hauptbahnhof', exact: true })
	).toHaveCount(0);
	expect((await stored(page)).recentPlaces.map((p) => p.id)).toEqual([JAHNPLATZ.id]);
	// Focus moves to the chip now in its place (the row's last).
	await expect(
		recent.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true })
	).toBeFocused();

	// Delete the saved place; the row disappears.
	await menuButton(saved, 'Main station').click();
	await page
		.getByRole('dialog', { name: 'Main station' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(chips(page, 'Saved places')).toHaveCount(0);
	await expect(
		recent.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true })
	).toBeFocused();
	expect((await stored(page)).savedPlaces).toEqual([]);
});

test('a chip fills From first, then To', async ({ page }) => {
	await seed(page, { recentPlaces: [JAHNPLATZ, PADERBORN] });
	await chips(page, 'Recent')
		.getByRole('button', { name: 'Paderborn, Hauptbahnhof', exact: true })
		.click();
	await expect(from(page)).toHaveValue('Paderborn, Hauptbahnhof');
	await expect(to(page)).toHaveValue('');
	await chips(page, 'Recent')
		.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true })
		.click();
	await expect(to(page)).toHaveValue('Bielefeld, Jahnplatz');
});

test('suggestions for To are ranked near the chosen From', async ({ page }) => {
	await mockEfa(page, { stopfinder });
	await page.goto('/');
	const options = page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option');

	// Without a From, the better match comes first.
	await to(page).fill('Hauptbahnhof');
	await expect(options).toHaveText([/Köln, Hauptbahnhof/, /Bielefeld, Hauptbahnhof/]);
	await to(page).fill('');

	await pick(page, from(page), 'Jahn', /Bielefeld, Jahnplatz/);
	await to(page).fill('Hauptbahnhof');
	await expect(options).toHaveText([/Bielefeld, Hauptbahnhof/, /Köln, Hauptbahnhof/]);
});

test('options: count on the button, carried in the link, kept after reload, reset', async ({
	page
}) => {
	await seed(page, { recentPlaces: [JAHNPLATZ, PADERBORN] });
	await expect(optionsButton(page)).toHaveAccessibleName('Options');
	await expect(optionsButton(page)).toHaveAttribute('aria-haspopup', 'dialog');

	await optionsButton(page).click();
	const sheet = page.getByRole('dialog', { name: 'Trip options' });
	await expect(sheet).toBeVisible();
	await sheet.getByRole('checkbox', { name: 'Buses' }).uncheck();
	await sheet
		.getByRole('radiogroup', { name: 'Max changes' })
		.getByRole('radio', { name: '1', exact: true })
		.check();
	await expect(sheet.getByRole('radio', { name: '1', exact: true })).toBeChecked();
	expect(await seriousA11yProblems(page)).toEqual([]);
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(sheet).toBeHidden();

	await expect(optionsButton(page)).toContainText('2');
	await expect(optionsButton(page)).toHaveAccessibleName('Options 2 options changed');
	await expect(page.getByText('Without buses · max 1 change')).toBeVisible();

	await page.reload();
	await expect(optionsButton(page)).toHaveAccessibleName('Options 2 options changed');

	await chips(page, 'Recent')
		.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true })
		.click();
	await chips(page, 'Recent')
		.getByRole('button', { name: 'Paderborn, Hauptbahnhof', exact: true })
		.click();
	await search(page).click();
	expect((await resultsQuery(page)).get('o')).toBe('m111101.c1');

	await page.goBack();
	await optionsButton(page).click();
	await sheet.getByRole('button', { name: 'Reset' }).click();
	await expect(sheet.getByRole('checkbox', { name: 'Buses' })).toBeChecked();
	await expect(sheet.getByRole('radio', { name: 'Any' })).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(optionsButton(page)).toHaveAccessibleName('Options');
	await expect(page.getByText('Without buses')).toHaveCount(0);
	await page.reload();
	await expect(optionsButton(page)).toHaveAccessibleName('Options');
});

test('the options sheet traps focus, closes on Escape and returns focus', async ({ page }) => {
	await page.goto('/');
	await optionsButton(page).click();
	const sheet = page.getByRole('dialog', { name: 'Trip options' });
	await expect(sheet).toBeVisible();
	await expect(page.locator('dialog[open]')).toHaveCount(1);
	for (let i = 0; i < 30; i++) {
		await page.keyboard.press('Tab');
		// Focus stays in the sheet (the browser may briefly park it on its own UI: body).
		const outside = await page.evaluate(() => {
			const el = document.activeElement;
			return el !== null && el !== document.body && !el.closest('dialog[open]');
		});
		expect(outside, `Tab ${i + 1} left the sheet`).toBe(false);
	}
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
	await expect(optionsButton(page)).toBeFocused();
});

test('the options sheet is a bottom sheet on phones and centred on wide screens', async ({
	page
}, testInfo) => {
	await page.goto('/');
	await optionsButton(page).click();
	const sheet = page.getByRole('dialog', { name: 'Trip options' });
	await expect(sheet).toBeVisible();
	await page.waitForTimeout(400); // let the opening transition finish
	const box = (await sheet.boundingBox())!;
	const view = page.viewportSize()!;
	if (/phone/.test(testInfo.project.name)) {
		expect(Math.abs(box.y + box.height - view.height)).toBeLessThan(2);
		expect(box.width).toBeGreaterThan(view.width - 2);
	} else {
		expect(box.width).toBeLessThan(view.width / 2);
		expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
		expect(box.y).toBeGreaterThan(0);
		expect(box.y + box.height).toBeLessThan(view.height);
	}
});

test('keyboard only: Tab, Enter and Escape complete a search', async ({ page }) => {
	await mockEfa(page, { stopfinder });
	await page.goto('/');
	await tabTo(page, from(page));
	await page.keyboard.type('Jahn');
	await expect(page.getByRole('option', { name: /Bielefeld, Jahnplatz/ })).toBeVisible();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(from(page)).toHaveValue('Bielefeld, Jahnplatz');

	await tabTo(page, to(page));
	await page.keyboard.type('Pader');
	await expect(page.getByRole('option', { name: /Paderborn, Hauptbahnhof/ })).toBeVisible();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(to(page)).toHaveValue('Paderborn, Hauptbahnhof');

	await tabTo(page, optionsButton(page));
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Trip options' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Trip options' })).toBeHidden();

	await tabTo(page, search(page));
	await page.keyboard.press('Enter');
	const q = await resultsQuery(page);
	expect(q.get('f')).toBe(JAHNPLATZ.id);
	expect(q.get('to')).toBe(PADERBORN.id);
});

test.describe('on a phone set to New York time', () => {
	test.use({ timezoneId: 'America/New_York' });

	test('the time picker and Now still use Berlin time', async ({ page }) => {
		await seed(page, { recentPlaces: [JAHNPLATZ, PADERBORN] });
		await chips(page, 'Recent')
			.getByRole('button', { name: 'Bielefeld, Jahnplatz', exact: true })
			.click();
		await chips(page, 'Recent')
			.getByRole('button', { name: 'Paderborn, Hauptbahnhof', exact: true })
			.click();
		await search(page).click();
		expect((await resultsQuery(page)).get('t')).toBe('2026-12-19T10:00');

		await page.goBack();
		await page.getByRole('radio', { name: 'Leave at' }).check();
		await expect(page.getByLabel('Date')).toHaveValue('2026-12-19');
		await expect(page.getByLabel('Time')).toHaveValue('10:00');
		await page.getByLabel('Time').fill('07:15');
		await search(page).click();
		expect((await resultsQuery(page)).get('t')).toBe('2026-12-19T07:15');
	});
});
