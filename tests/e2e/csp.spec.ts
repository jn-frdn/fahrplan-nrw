import { expect, test } from './helpers';
import { SCREENS, setupScreens } from './screens';

// The CSP in index.html (and build/_headers) must not be violated by the app itself: no inline
// style or script is blocked on any screen.
for (const screen of SCREENS) {
	test(`${screen.name}: no CSP violations`, async ({ page }) => {
		const problems: string[] = [];
		await page.addInitScript(() => {
			document.addEventListener('securitypolicyviolation', (e) => {
				console.error(`CSPV ${e.violatedDirective} ${e.blockedURI} ${e.sample}`);
			});
		});
		page.on('console', (msg) => {
			if (/CSPV|Content[- ]Security[- ]Policy/i.test(msg.text())) problems.push(msg.text());
		});
		await setupScreens(page);
		await screen.open(page);
		expect(problems).toEqual([]);
	});
}

test('the server sends the CSP and Referrer-Policy headers from _headers', async ({ request }) => {
	const response = await request.get('/');
	const headers = response.headers();
	expect(headers['referrer-policy']).toBe('no-referrer');
	expect(headers['content-security-policy']).toContain(
		"connect-src 'self' https://www.westfalenfahrplan.de https://fahrplan-tiles.01j.uk"
	);
	expect((await request.get('/_app/immutable/nope.js')).status()).toBe(404);
});
