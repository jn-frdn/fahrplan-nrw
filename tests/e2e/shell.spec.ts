import AxeBuilder from '@axe-core/playwright';
import { expect, mockEfa, test } from './helpers';

// Spec §6: four tabs; Disruptions is reached from Saved and from alerts.
const TABS = ['Plan', 'Departures', 'Nearby', 'Saved'];
const STORAGE_KEY = 'fahrplan:v1';

const box = async (l: {
	boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
}) => {
	const b = await l.boundingBox();
	if (!b) throw new Error('element has no box');
	return b;
};

test('navigation: bottom bar on phones, side rail on wide screens', async ({ page }) => {
	await page.goto('/');
	const nav = page.getByRole('navigation', { name: 'Main navigation' });
	const links = nav.getByRole('link');
	await expect(links).toHaveText(TABS);
	const vp = page.viewportSize()!;
	const bar = await box(nav);
	const first = await box(links.nth(0));
	const second = await box(links.nth(1));
	if (vp.width < 700) {
		expect(Math.round(bar.y + bar.height)).toBe(vp.height);
		expect(Math.round(bar.width)).toBe(vp.width);
		expect(second.x).toBeGreaterThan(first.x);
		expect(Math.round(second.y)).toBe(Math.round(first.y));
	} else {
		expect(Math.round(bar.x)).toBe(0);
		expect(Math.round(bar.height)).toBe(vp.height);
		expect(second.y).toBeGreaterThan(first.y);
		expect(Math.round(second.x)).toBe(Math.round(first.x));
	}
	for (const link of await links.all()) {
		const b = await box(link);
		expect(b.height).toBeGreaterThanOrEqual(44);
		expect(b.width).toBeGreaterThanOrEqual(44);
	}
});

test('every tab and About open their screen', async ({ page }) => {
	await page.goto('/');
	const nav = page.getByRole('navigation', { name: 'Main navigation' });
	await expect(nav.getByRole('link', { name: 'Plan' })).toHaveAttribute('aria-current', 'page');
	for (const [tab, path] of [
		['Departures', '#/departures'],
		['Nearby', '#/nearby'],
		['Saved', '#/saved'],
		['Plan', '#/']
	]) {
		await nav.getByRole('link', { name: tab }).click();
		await expect(page).toHaveURL(new RegExp(`${path.replace('/', '\\/')}$`));
		await expect(nav.getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page');
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	}
	await page.getByRole('link', { name: 'About & privacy' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'About & privacy' })).toBeVisible();
});

test('Disruptions has its own screen, under the Saved tab', async ({ page }) => {
	await mockEfa(page, { addinfo: 'addinfo-trimmed' });
	await page.goto('/#/disruptions');
	await expect(page.getByRole('heading', { level: 1, name: 'Disruptions' })).toBeVisible();
	const nav = page.getByRole('navigation', { name: 'Main navigation' });
	await expect(nav.getByRole('link', { name: 'Saved' })).toHaveAttribute('aria-current', 'page');
});

test('nav labels never break inside a word', async ({ page }) => {
	await page.goto('/');
	for (const locale of ['de', 'ru', 'uk', 'tr', 'ar', 'el', 'en']) {
		await page
			.getByLabel(/^(Language|Sprache|Язык|Мова|Dil|اللغة|Γλώσσα)$/)
			.first()
			.selectOption(locale);
		await expect(page.locator('html')).toHaveAttribute('lang', locale);
		const split = await page.evaluate(() =>
			[...document.querySelectorAll('nav a .label')].flatMap((label) => {
				const node = label.firstChild;
				if (!node?.textContent) return [];
				const text = node.textContent;
				return [...text.matchAll(/\S+/g)]
					.filter((w) => {
						const range = document.createRange();
						range.setStart(node, w.index);
						range.setEnd(node, w.index + w[0].length);
						return range.getClientRects().length > 1;
					})
					.map((w) => w[0]);
			})
		);
		expect(split, locale).toEqual([]);
	}
});

test('language picker switches to Arabic: rtl, mirrored nav, kept after reload', async ({
	page
}) => {
	await page.goto('/');
	await page.getByLabel('Language').first().selectOption('ar');
	const html = page.locator('html');
	await expect(html).toHaveAttribute('lang', 'ar');
	await expect(html).toHaveAttribute('dir', 'rtl');
	const nav = page.getByRole('navigation', { name: 'التنقل الرئيسي' });
	const links = nav.getByRole('link');
	await expect(links.first()).toHaveText('تخطيط');
	const vp = page.viewportSize()!;
	const first = await box(links.nth(0));
	const second = await box(links.nth(1));
	if (vp.width < 700) {
		expect(second.x).toBeLessThan(first.x); // Plan sits at the right in RTL
	} else {
		const bar = await box(nav);
		expect(Math.round(bar.x + bar.width)).toBe(vp.width); // the rail moves to the right edge
	}
	await page.reload();
	await expect(html).toHaveAttribute('dir', 'rtl');
	await expect(links.first()).toHaveText('تخطيط');
});

/** Relative luminance (0 black … 1 white) of a computed `rgb(...)` colour. */
const luminance = (rgb: string): number => {
	const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => Number(v) / 255);
	const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

test('light and dark tokens follow the system setting', async ({ page }) => {
	await page.goto('/');
	const colours = () =>
		page.evaluate(() => {
			const s = getComputedStyle(document.body);
			return { bg: s.backgroundColor, fg: s.color };
		});
	await page.emulateMedia({ colorScheme: 'light' });
	const light = await colours();
	expect(luminance(light.bg)).toBeGreaterThan(0.8);
	expect(luminance(light.fg)).toBeLessThan(0.1);
	await page.emulateMedia({ colorScheme: 'dark' });
	const dark = await colours();
	expect(luminance(dark.bg)).toBeLessThan(0.05);
	expect(luminance(dark.fg)).toBeGreaterThan(0.6);
});

test('About shows the privacy text, credit and contact', async ({ page }) => {
	await page.goto('/#/about');
	await expect(page.getByRole('heading', { level: 1, name: 'About & privacy' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Your privacy' })).toBeVisible();
	await expect(
		page.getByText('No accounts, no analytics, no ads. The app itself sets no cookies.')
	).toBeVisible();
	await expect(page.getByText(/Your location is used only when you tap 📍/)).toBeVisible();
	await expect(
		page.getByText(/go directly from your browser to westfalenfahrplan\.de/)
	).toBeVisible();
	await expect(
		page.getByText('This app is not affiliated with any transport company.')
	).toBeVisible();
	await expect(page.getByRole('link', { name: 'westfalenfahrplan.de' })).toHaveAttribute(
		'href',
		'https://www.westfalenfahrplan.de/'
	);
	await expect(page.getByRole('link', { name: 'ogle-dish-observer@duck.com' })).toHaveAttribute(
		'href',
		'mailto:ogle-dish-observer@duck.com'
	);
});

test('About lists recent changes under a dated heading, in the UI language', async ({ page }) => {
	await page.goto('/#/about');
	const section = page.getByRole('region', { name: "What's new" });
	await expect(section.getByRole('heading', { level: 3 })).toHaveText(['20 December 2026']);
	await expect(section.getByRole('listitem').first()).toHaveText(
		'The map now also shows the walk when you change between stops.'
	);
	await page.getByLabel('Language').first().selectOption('de');
	const de = page.getByRole('region', { name: 'Neuigkeiten' });
	await expect(de.getByRole('heading', { level: 3 }).first()).toHaveText('20. Dezember 2026');
});

test('delete-all empties the device storage', async ({ page }) => {
	await page.goto('/#/about');
	await page.evaluate((key) => {
		localStorage.setItem(
			key,
			JSON.stringify({
				v: 1,
				savedPlaces: [
					{
						label: 'Bahnhof',
						place: {
							id: 'de:05711:5500',
							name: 'Bielefeld, Hbf',
							lat: 52.0293,
							lon: 8.5327,
							kind: 'stop'
						}
					}
				],
				locale: 'de'
			})
		);
	}, STORAGE_KEY);
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await page.getByLabel('Sprache').first().selectOption('en');
	await page.getByRole('button', { name: 'Delete all my data' }).click();
	await expect(
		page.getByText("Delete everything saved on this device? This can't be undone.")
	).toBeVisible();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText('All data on this device has been deleted.');
	expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test('delete-all can be cancelled', async ({ page }) => {
	await page.goto('/#/about');
	await page.getByLabel('Language').first().selectOption('de');
	await page.getByRole('button', { name: 'Alle meine Daten löschen' }).click();
	await page.getByRole('button', { name: 'Abbrechen' }).click();
	await expect(page.getByRole('button', { name: 'Alle meine Daten löschen' })).toBeFocused();
	expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toContain('"de"');
});

for (const [name, path] of [
	['Plan', '/'],
	['About', '/#/about']
]) {
	test(`no serious accessibility problems on ${name} (en and ar)`, async ({ page }) => {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		for (const locale of ['en', 'ar']) {
			await page
				.getByLabel(/^(Language|اللغة)$/)
				.first()
				.selectOption(locale);
			const { violations } = await new AxeBuilder({ page }).analyze();
			const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
			expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
		}
	});
}
