import { defineConfig, devices } from '@playwright/test';

// Chromium runs on the host. WebKit needs host libraries that are not installed here, so its
// project exists only with WEBKIT=1 (see scripts/e2e-webkit.sh, run via `npm run test:e2e:webkit`).
// The pseudo-locale project runs only pseudo.spec.ts, against build-pseudo/ on its own port.
const phone = { viewport: { width: 390, height: 844 } };
// Service workers are blocked so the no-network guard (helpers.ts) has no hole; pwa.spec.ts opts in.
const use = { baseURL: 'http://localhost:4183', serviceWorkers: 'block' as const };

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.spec.ts',
	webServer: [
		{ command: 'node scripts/serve-static.mjs build 4183', port: 4183 },
		{ command: 'node scripts/serve-static.mjs build-pseudo 4184', port: 4184 }
	],
	use,
	projects: [
		{
			name: 'phone-light',
			testIgnore: ['**/pseudo.spec.ts', '**/webkit-only*'],
			use: { ...devices['Pixel 7'], ...phone }
		},
		{
			name: 'phone-dark',
			testIgnore: ['**/pseudo.spec.ts', '**/pwa.spec.ts'],
			use: { ...devices['Pixel 7'], ...phone, colorScheme: 'dark' }
		},
		{
			name: 'desktop',
			testIgnore: ['**/pseudo.spec.ts', '**/pwa.spec.ts'],
			use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }
		},
		{
			name: 'pseudo',
			testMatch: '**/pseudo.spec.ts',
			use: { ...devices['Pixel 7'], ...phone, baseURL: 'http://localhost:4184' }
		},
		...(process.env.WEBKIT
			? [
					{
						name: 'webkit-phone',
						testIgnore: ['**/pseudo.spec.ts', '**/pwa.spec.ts'],
						use: { ...devices['iPhone 14'] }
					}
				]
			: [])
	]
});
