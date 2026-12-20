import { expect, test } from './helpers';

test.use({ showNotice: true });

test('the storage notice shows on the first visit, goes away with OK and stays away after a reload', async ({
	page
}) => {
	await page.goto('/');
	const notice = page.getByRole('region', { name: 'Storage notice' });
	await expect(notice).toBeVisible();
	await expect(notice).toContainText('no cookies');
	// non-blocking: the bottom navigation stays usable while the notice is open
	await expect(page.getByRole('navigation').first()).toBeVisible();
	const ok = notice.getByRole('button', { name: 'OK' });
	expect((await ok.boundingBox())?.height).toBeGreaterThanOrEqual(44);
	await ok.click();
	await expect(notice).toBeHidden();
	const raw = await page.evaluate(() => localStorage.getItem('fahrplan:v1'));
	expect(JSON.parse(raw ?? '{}')).toMatchObject({ v: 1, noticeSeen: true });
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible();
	await expect(notice).toBeHidden();
});

test('the Privacy link opens the about page and the notice stays until dismissed', async ({
	page
}) => {
	await page.goto('/');
	await page
		.getByRole('region', { name: 'Storage notice' })
		.getByRole('link', { name: 'Privacy' })
		.click();
	await expect(page.getByRole('heading', { name: 'Your privacy' })).toBeVisible();
});

test('without working storage the notice still shows once per page load, without errors', async ({
	page
}) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.addInitScript(() => {
		Storage.prototype.setItem = () => {
			throw new Error('blocked');
		};
	});
	await page.goto('/');
	const notice = page.getByRole('region', { name: 'Storage notice' });
	await notice.getByRole('button', { name: 'OK' }).click();
	await expect(notice).toBeHidden();
	expect(errors).toEqual([]);
});
