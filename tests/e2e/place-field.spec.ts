import AxeBuilder from '@axe-core/playwright';
import { expect, fixture, mockEfa, test, type Page } from './helpers';

const STORAGE_KEY = 'fahrplan:v1';
const nameSf = (url: URL) => url.searchParams.get('name_sf');

async function seriousA11yProblems(page: Page): Promise<string[]> {
	const { violations } = await new AxeBuilder({ page }).analyze();
	return violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`);
}

// A synthetic answer that only the stale "Ja" request gets.
const HBF_ONLY = {
	locations: [
		{
			id: 'de:05711:5500',
			name: 'Bielefeld, Hauptbahnhof',
			coord: [52.0293, 8.5327],
			type: 'stop',
			matchQuality: 900
		}
	]
};

test('typing shows suggestions with their kind; keyboard picks one', async ({ page }) => {
	await mockEfa(page, { stopfinder: 'stopfinder-jahnplatz' });
	await page.goto('/');
	const from = page.getByRole('combobox', { name: 'From' });
	await from.fill('Jahn');
	const list = page.getByRole('listbox', { name: 'Suggestions' });
	await expect(list.getByRole('option')).toHaveText([
		/Bielefeld, Jahnplatz\s*Stop/,
		/Bad Sassendorf, Sassendorf, Jahnplatz\s*Stop/
	]);
	await expect(from).toHaveAttribute('aria-expanded', 'true');
	expect(await seriousA11yProblems(page)).toEqual([]);

	await from.press('ArrowDown');
	const first = list.getByRole('option').first();
	await expect(first).toHaveAttribute('aria-selected', 'true');
	await expect(from).toHaveAttribute('aria-activedescendant', (await first.getAttribute('id'))!);
	await from.press('Escape');
	await expect(list).toBeHidden();
	await expect(from).toHaveAttribute('aria-expanded', 'false');

	await from.press('ArrowDown');
	await from.press('ArrowDown');
	await from.press('Enter');
	await expect(from).toHaveValue('Bielefeld, Jahnplatz');
	await expect(list).toBeHidden();
});

test('an older answer arriving after a newer one never replaces it', async ({ page }) => {
	await mockEfa(
		page,
		{ stopfinder: (url) => (nameSf(url) === 'Ja' ? HBF_ONLY : fixture('stopfinder-jahnplatz')) },
		{ delayMs: { 'name_sf=Ja': 800, 'name_sf=Jahn': 50 } }
	);
	await page.goto('/');
	const from = page.getByRole('combobox', { name: 'From' });
	const sentJa = page.waitForRequest((r) => nameSf(new URL(r.url())) === 'Ja');
	await from.pressSequentially('Ja');
	await sentJa;
	const sentJahn = page.waitForRequest((r) => nameSf(new URL(r.url())) === 'Jahn');
	await from.pressSequentially('hn');
	await sentJahn;
	const options = page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option');
	await expect(options.first()).toContainText('Bielefeld, Jahnplatz');
	await page.waitForTimeout(1200); // well past the 800 ms the "Ja" answer takes
	await expect(options).toHaveCount(2);
	await expect(options.first()).toContainText('Bielefeld, Jahnplatz');
	await expect(page.getByText('Bielefeld, Hauptbahnhof')).toHaveCount(0);
});

test('recent places show as chips in an empty field', async ({ page }) => {
	await mockEfa(page, { stopfinder: 'stopfinder-jahnplatz' });
	await page.goto('/');
	const from = page.getByRole('combobox', { name: 'From' });
	await from.fill('Jahn');
	await page.getByRole('option', { name: /Bielefeld, Jahnplatz/ }).click();
	await expect(from).toHaveValue('Bielefeld, Jahnplatz');

	const to = page.getByRole('combobox', { name: 'To' });
	await to.focus();
	const recent = page.getByRole('group', { name: 'Recent' });
	await expect(recent.getByRole('option')).toHaveText(['Bielefeld, Jahnplatz']);
	expect(await seriousA11yProblems(page)).toEqual([]);
	await recent.getByRole('option').click();
	await expect(to).toHaveValue('Bielefeld, Jahnplatz');
});

test('📍 with location allowed picks "My location" and stores no coordinate', async ({
	page,
	context
}) => {
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 52.0293, longitude: 8.5327 });
	await page.goto('/');
	await page.getByRole('button', { name: 'Use my location' }).first().click();
	await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('My location');
	const saved = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
	expect(saved ?? '').not.toContain('8.5327');
});

test('📍 with location blocked shows why, and the field still works', async ({ page, context }) => {
	await context.clearPermissions();
	await mockEfa(page, { stopfinder: 'stopfinder-jahnplatz' });
	await page.goto('/');
	await page.getByRole('button', { name: 'Use my location' }).first().click();
	await expect(page.getByRole('alert')).toContainText('Location access is blocked.');
	const from = page.getByRole('combobox', { name: 'From' });
	await expect(from).toHaveValue('');
	await from.fill('Jahn');
	await expect(page.getByRole('option', { name: /Bielefeld, Jahnplatz/ })).toBeVisible();
});
