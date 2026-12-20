import { expect, fixture, mockEfa, test } from './helpers';

const seed = (lines: string[]) => (page: import('@playwright/test').Page) =>
	page.addInitScript((l) => {
		localStorage.setItem('fahrplan:v1', JSON.stringify({ v: 1, recentLines: l }));
	}, lines);

test('fetched only when opened; shows alerts for remembered lines', async ({ page }) => {
	let calls = 0;
	await seed(['bgs:34370: :R:'])(page);
	await mockEfa(page, {
		addinfo: () => {
			calls++;
			return structuredClone(require_fixture());
		}
	});
	await page.goto('/#/saved');
	await expect(page.getByRole('heading', { level: 1, name: 'Saved' })).toBeVisible();
	expect(calls).toBe(0);
	await page.getByRole('link', { name: 'Disruptions' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Disruptions' })).toBeVisible();
	await expect(page.locator('ul.alerts > li')).toHaveCount(1);
	expect(calls).toBe(1);
});

test('line search filters all alerts', async ({ page }) => {
	await seed([])(page);
	await mockEfa(page, { addinfo: () => require_fixture() });
	await page.goto('/#/disruptions');
	await expect(page.getByText(/Lines you look at/)).toBeVisible();
	await page.getByLabel('Search for a line').fill('NE14');
	await expect(page.locator('ul.alerts > li')).toHaveCount(1);
	await page.getByLabel('Search for a line').fill('zzzz');
	await expect(page.getByText(/No disruptions for/)).toBeVisible();
});

test('script in an alert is sanitised', async ({ page }) => {
	await seed(['bgs:34370: :R:'])(page);
	await mockEfa(page, {
		addinfo: () => {
			const d = require_fixture() as {
				infos: { current: { id: string; infoLinks: { content: string }[] }[] };
			};
			const a = d.infos.current.find((i) => i.id === 'BGS-ems-47585')!;
			a.infoLinks[0].content =
				'Hallo <script>window.__x=1</script><img src=x onerror="window.__x=1">';
			return d;
		}
	});
	await page.goto('/#/disruptions');
	await expect(page.locator('ul.alerts > li')).toHaveCount(1);
	expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
	await expect(page.locator('ul.alerts script, ul.alerts [onerror]')).toHaveCount(0);
});

function require_fixture(): unknown {
	return fixture('addinfo-trimmed');
}
