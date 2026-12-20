import { defineConfig } from '@inlang/paraglide-js';

// Shared by the Vite plugin and `paraglide-js compile` (npm run check).
// getLocale/setLocale are replaced in src/lib/i18n/locale.ts (device storage first, then the
// browser's languages), so the only built-in strategy needed is the fallback. No cookie, no
// URL strategy (hash routing), no extra localStorage key.
export default defineConfig({
	outdir: './src/lib/paraglide',
	strategy: ['baseLocale'],
	outputStructure: 'message-modules',
	emitTsDeclarations: true,
	emitReadme: false
});
