import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './helpers';
import { SCREENS, setupScreens } from './screens';

// WCAG 2.2 AA on every screen in en and ar (light/dark comes from the Playwright projects), and
// touch targets of at least 44 x 44 px.
const LANGUAGE = /^(Language|اللغة)$/;

for (const locale of ['en', 'ar']) {
	for (const screen of SCREENS) {
		test(`${screen.name} (${locale}): no serious violations, targets >= 44 px`, async ({
			page
		}) => {
			test.slow();
			await setupScreens(page);
			await screen.open(page);
			if (locale !== 'en') {
				await page.getByLabel(LANGUAGE).first().selectOption(locale);
				await expect(page.locator('html')).toHaveAttribute('lang', locale);
			}
			const { violations } = await new AxeBuilder({ page })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
				.analyze();
			const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
			expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);

			const small = await page.evaluate(() => {
				const out: string[] = [];
				const sel =
					'a[href], button, input, select, textarea, summary, [role="button"], [role="tab"]';
				for (const el of document.querySelectorAll<HTMLElement>(sel)) {
					const r = el.getBoundingClientRect();
					const style = getComputedStyle(el);
					if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
					// inline links inside running text are exempt (WCAG 2.5.8 inline exception)
					if (style.display === 'inline' && el.closest('p, li')?.textContent !== el.textContent)
						continue;
					if (el.matches('.skip, .sr-only')) continue;
					if (r.width < 43.5 || r.height < 43.5)
						out.push(
							`${el.tagName} ${el.className} "${(el.textContent ?? '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`
						);
				}
				return out;
			});
			expect(small).toEqual([]);
		});
	}
}
