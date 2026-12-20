import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { PSEUDO_BUILD_DIR, pseudoPlugin, writePseudoProject } from './scripts/pseudo-locale.ts';

// PSEUDO=1 compiles accented, ~40 % longer messages for the e2e pseudo-locale run into their own
// Paraglide folder and writes the site to build-pseudo/; build/ and the normal messages stay as
// they are, so a pseudo build can never be deployed.
const pseudo = process.env.PSEUDO === '1';
const root = import.meta.dirname;
const site = pseudo ? PSEUDO_BUILD_DIR : 'build';

export default defineConfig({
	// PUBLIC_TILES_URL (map/style.ts) may point development at a local tile server.
	envPrefix: ['VITE_', 'PUBLIC_'],
	// MapLibre is one lazy chunk of ~1 MB (270 KB gzipped), loaded only where a map mounts.
	build: {
		chunkSizeWarningLimit: 1100,
		// One chunk for all UI messages: they compress far better together than as per-route slices.
		rolldownOptions: {
			output: { codeSplitting: { groups: [{ name: 'messages', test: /src\/lib\/paraglide\// }] } }
		}
	},
	plugins: [
		// Options (outdir, strategy, output layout) live in project.inlang/paraglide.config.js.
		...(pseudo ? [pseudoPlugin(root)] : []),
		paraglideVitePlugin({ project: pseudo ? writePseudoProject(root) : './project.inlang' }),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ pages: site, assets: site, fallback: 'index.html' }),
			router: { type: 'hash' },
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['none'],
					'script-src': ['self'],
					'style-src': ['self'],
					// SvelteKit's route announcer carries one fixed inline style attribute; allow exactly
					// that string by hash instead of 'unsafe-inline'.
					'style-src-attr': [
						'unsafe-hashes',
						'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='
					],
					'img-src': ['self', 'data:', 'blob:'],
					'font-src': ['self'],
					'worker-src': ['self', 'blob:'],
					'manifest-src': ['self'],
					'connect-src': [
						'self',
						'https://www.westfalenfahrplan.de',
						'https://fahrplan-tiles.01j.uk'
					],
					'base-uri': ['self'],
					'form-action': ['none']
				}
			}
		})
	],
	test: {
		expect: { requireAssertions: true },
		passWithNoTests: true,
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.test.ts'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			},
			{
				// Rune reactivity ($effect) only runs in Svelte's browser build.
				extends: './vite.config.ts',
				resolve: { conditions: ['browser'] },
				test: {
					name: 'client',
					environment: 'jsdom',
					include: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
