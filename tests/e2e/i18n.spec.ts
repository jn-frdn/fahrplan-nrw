import { mkdirSync } from 'node:fs';
import { expect, test } from './helpers';
import { SCREENS, setupScreens } from './screens';

// Every screen in ar and ru: no horizontal overflow at 390 px; screenshots are kept in
// test-results/screens for review by eye.
mkdirSync('test-results/screens', { recursive: true });
for (const locale of ['ar', 'ru', 'de']) {
	for (const screen of SCREENS) {
		test(`${screen.name} (${locale}): no horizontal overflow`, async ({ page }, info) => {
			test.skip(info.project.name !== 'phone-light', 'one project is enough');
			await setupScreens(page);
			await screen.open(page);
			await page
				.getByLabel(/^(Language|اللغة)$/)
				.first()
				.selectOption(locale);
			await expect(page.locator('html')).toHaveAttribute('lang', locale);
			const over = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			);
			expect(over).toBeLessThanOrEqual(0);
			await page.screenshot({ path: `test-results/screens/${locale}-${screen.name}.png` });
		});
	}
}
