import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { watch } from '../../../tests/unit/watch.svelte';
import { m } from '../paraglide/messages.js';
import { clearAll } from '../state/storage.svelte';
import { applyLocale } from './locale';

beforeEach(() => {
	localStorage.clear();
	clearAll();
});

describe('language switch in the browser build', () => {
	it('re-renders reactive message reads when the language changes', () => {
		applyLocale('en');
		const seen = watch(() => m.nav_saved());
		flushSync();
		applyLocale('tr');
		flushSync();
		applyLocale('ar');
		flushSync();
		seen.stop();
		expect(seen.values).toEqual(['Saved', 'Kaydedilenler', 'المحفوظات']);
	});
	it('falls back to the browser language after delete-all', () => {
		applyLocale('de');
		const seen = watch(() => m.nav_saved());
		flushSync();
		clearAll();
		flushSync();
		seen.stop();
		expect(seen.values).toEqual(['Gespeichert', 'Saved']);
	});
});
