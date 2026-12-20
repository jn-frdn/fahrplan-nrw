import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './helpers';

const HBF = { id: 'de:05711:5500', name: 'Bielefeld Hbf', lat: 52.0292, lon: 8.5333, kind: 'stop' };
const JAHN = { id: 'de:05711:5501', name: 'Jahnplatz', lat: 52.0206, lon: 8.5348, kind: 'stop' };
const KOELN = { id: 'de:05315:11201', name: 'Köln Hbf', lat: 50.943, lon: 6.9587, kind: 'stop' };
const PB = { id: 'de:05774:6000', name: 'Paderborn Hbf', lat: 51.7, lon: 8.74, kind: 'stop' };

const seed = (page: Page) =>
	page.addInitScript(
		(s) => {
			if (!localStorage.getItem('fahrplan:v1'))
				localStorage.setItem('fahrplan:v1', JSON.stringify(s));
		},
		{
			v: 1,
			savedPlaces: [
				{ label: 'A', place: HBF },
				{ label: 'B', place: JAHN }
			],
			recentPlaces: [KOELN],
			savedStops: [{ ...PB, lat: 0, lon: 0 }, HBF],
			savedTrips: [{ from: HBF, to: JAHN }]
		}
	);
const state = (page: Page) =>
	page.evaluate(
		() => JSON.parse(localStorage.getItem('fahrplan:v1') ?? '{}') as Record<string, unknown[]>
	);

test.beforeEach(async ({ page }) => {
	await seed(page);
	await page.goto('/#/saved');
});

test('rename, reorder with buttons, delete', async ({ page }) => {
	await page.getByRole('button', { name: 'Rename: A' }).click();
	await page.getByRole('textbox', { name: 'Name' }).fill('Home');
	await page.keyboard.press('Enter');
	await expect(page.getByText('Home')).toBeVisible();
	await page.getByRole('button', { name: 'Move down: Home' }).focus();
	await page.keyboard.press('Enter');
	expect(((await state(page)).savedPlaces as { label: string }[]).map((p) => p.label)).toEqual([
		'B',
		'Home'
	]);
	page.once('dialog', (d) => void d.accept());
	await page.getByRole('button', { name: 'Delete: B', exact: true }).click();
	expect((await state(page)).savedPlaces).toHaveLength(1);
	page.once('dialog', (d) => void d.accept());
	await page.getByRole('button', { name: /Delete: Bielefeld Hbf → Jahnplatz/ }).click();
	expect((await state(page)).savedTrips).toHaveLength(0);
	await page.getByRole('button', { name: 'Move up: Bielefeld Hbf' }).click();
	expect(((await state(page)).savedStops as { id: string }[])[0].id).toBe(HBF.id);
});

test('save a recent place under a label', async ({ page }) => {
	await page.getByRole('button', { name: 'Save: Köln Hbf' }).click();
	await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Köln Hbf');
	await page.getByRole('textbox', { name: 'Name' }).fill('Cologne');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	expect(((await state(page)).savedPlaces as { label: string }[]).map((p) => p.label)).toContain(
		'Cologne'
	);
});

test('export, then import restores; a bad file changes nothing', async ({ page }) => {
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Export to a file' }).click()
	]);
	const path = await download.path();
	const backup = readFileSync(path, 'utf8');
	page.on('dialog', (d) => void d.accept());
	await page.getByRole('button', { name: 'Delete all my data' }).click();
	expect((await state(page)).savedPlaces ?? []).toHaveLength(0);
	await page
		.getByTestId('import-file')
		.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
	await expect(page.getByText('Imported.')).toBeVisible();
	expect((await state(page)).savedPlaces).toHaveLength(2);
	await page
		.getByTestId('import-file')
		.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{nope') });
	await expect(page.getByText(/isn't a backup/)).toBeVisible();
	expect((await state(page)).savedPlaces).toHaveLength(2);
});

test('language picker is in settings', async ({ page }) => {
	await page.getByLabel('Language').last().selectOption('de');
	await expect(page.getByRole('heading', { level: 1, name: 'Gespeichert' })).toBeVisible();
});
