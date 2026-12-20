import { expect, test } from '@playwright/test';

test('page loads with lang and dir on <html>', async ({ page }) => {
	await page.goto('/');
	const html = page.locator('html');
	await expect(html).toHaveAttribute('lang', 'en');
	await expect(html).toHaveAttribute('dir', 'ltr');
	await expect(page.locator('h1')).toBeVisible();
});
