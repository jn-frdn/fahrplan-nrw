import { expect, test } from './helpers';
import { SCREENS, setupScreens } from './screens';

// The service worker is on here (playwright.config blocks it everywhere else).
test.use({ serviceWorkers: 'allow' });

test('manifest is valid', async ({ page, request }) => {
	await page.goto('/');
	const href = await page.locator('link[rel="manifest"]').getAttribute('href');
	await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
		'crossorigin',
		'use-credentials'
	);
	const manifest = (await (await request.get(href!)).json()) as {
		icons: { sizes: string; purpose?: string; src: string }[];
	};
	expect(manifest).toMatchObject({ name: 'Fahrplan', start_url: '/', display: 'standalone' });
	const icons = manifest.icons;
	expect(icons.some((i) => i.sizes === '192x192')).toBe(true);
	expect(icons.some((i) => i.sizes === '512x512' && !i.purpose)).toBe(true);
	expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
	for (const icon of icons) expect((await request.get(icon.src)).ok()).toBe(true);
});

test('service worker caches only same-origin app files and the shell works offline', async ({
	page,
	context
}) => {
	await setupScreens(page);
	await page.goto('/');
	await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
	await page.reload();
	await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
	// a search, so journey data has passed through the page
	await page.goto('about:blank');
	await SCREENS[1].open(page);
	const urls = await page.evaluate(async () => {
		const out: string[] = [];
		for (const name of await caches.keys()) {
			for (const req of await (await caches.open(name)).keys()) out.push(req.url);
		}
		return out;
	});
	expect(urls.length).toBeGreaterThan(5);
	const origin = new URL(page.url()).origin;
	expect(urls.filter((u) => !u.startsWith(origin))).toEqual([]);
	expect(urls.filter((u) => /westfalenfahrplan|XML_|\/map\//.test(u))).toEqual([]);

	await context.setOffline(true);
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(page.getByText("You're offline")).toBeVisible();
	await context.setOffline(false);
});

test('an open app reloads onto the new version when a new worker takes over, on the same screen', async ({
	page
}) => {
	await page.goto('/');
	await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
	await page.reload();
	await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
	await page.goto('about:blank');
	await page.goto('/#/about');
	const about = page.getByRole('heading', { level: 1, name: 'About & privacy' });
	await expect(about).toBeVisible();
	await page.evaluate(() => ((window as unknown as { old: boolean }).old = true));
	// what the browser fires when a newly deployed worker activates and claims the page
	const reloaded = page.waitForEvent('load');
	await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
	await reloaded;
	expect(await page.evaluate(() => (window as unknown as { old?: boolean }).old ?? false)).toBe(
		false
	);
	await expect(about).toBeVisible();
	expect(await page.evaluate(() => location.hash)).toBe('#/about');
});
