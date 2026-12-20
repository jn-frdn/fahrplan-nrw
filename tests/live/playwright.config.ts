import { defineConfig, devices } from '@playwright/test';

// Opt-in (npm run test:live): real network. The page is served from another origin
// than westfalenfahrplan.de so every fetch is genuinely cross-origin.
export default defineConfig({
	testDir: '.',
	testMatch: '**/*.spec.ts',
	webServer: {
		command: `node -e "require('http').createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<!doctype html><title>cors</title>')}).listen(4179,'127.0.0.1')"`,
		url: 'http://127.0.0.1:4179',
		reuseExistingServer: true
	},
	use: { baseURL: 'http://127.0.0.1:4179' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
