import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place } from '../efa/types';
import type { LocateResult } from '../state/geo';
import { applyLocale } from '../i18n/locale';
import { clearAll } from '../state/storage.svelte';
import PlaceField from './PlaceField.svelte';

// Neither mock looks at the abort signal, so only PlaceField's own bookkeeping can drop late answers.
const searchPlaces = vi.fn<(q: string) => Promise<Place[]>>();
const locate = vi.fn<() => Promise<LocateResult>>();
vi.mock('../efa/api', () => ({ searchPlaces: (q: string) => searchPlaces(q) }));
vi.mock('../state/geo', () => ({ locate: () => locate() }));

const stop = (id: string, name: string): Place => ({
	id,
	name,
	lat: 52.02,
	lon: 8.53,
	kind: 'stop'
});
const JAHNPLATZ = stop('de:05711:5272', 'Bielefeld, Jahnplatz');
const HBF = stop('de:05711:5500', 'Bielefeld, Hauptbahnhof');

function deferred<T>() {
	let resolve!: (v: T) => void;
	const promise = new Promise<T>((r) => (resolve = r));
	return { promise, resolve };
}

let app: ReturnType<typeof mount> | null = null;
let target: HTMLElement;
const onpick = vi.fn();

function render() {
	target = document.createElement('div');
	document.body.append(target);
	app = mount(PlaceField, { target, props: { label: 'From', value: null, onpick } });
	flushSync();
}

const input = () => target.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...target.querySelectorAll('[role="option"]')].map((o) => o.textContent);

function type(text: string) {
	input().focus();
	input().value = text;
	input().dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
}

/** Let resolved promises run their continuations, then render. */
async function settle() {
	await vi.advanceTimersByTimeAsync(0);
	flushSync();
}

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	clearAll();
	applyLocale('en');
	searchPlaces.mockReset();
	locate.mockReset();
	onpick.mockReset();
	render();
});

afterEach(() => {
	if (app) void unmount(app);
	app = null;
	document.body.innerHTML = '';
	vi.useRealTimers();
});

describe('PlaceField', () => {
	it('drops an older answer that arrives after a newer one, even if not aborted', async () => {
		const late = deferred<Place[]>();
		searchPlaces.mockImplementation((q) =>
			q === 'Ja' ? late.promise : Promise.resolve([JAHNPLATZ])
		);

		type('Ja');
		await vi.advanceTimersByTimeAsync(250);
		type('Jahn');
		await vi.advanceTimersByTimeAsync(250);
		await settle();
		expect(searchPlaces.mock.calls.map((c) => c[0])).toEqual(['Ja', 'Jahn']);
		expect(options()).toEqual([expect.stringContaining('Bielefeld, Jahnplatz')]);

		late.resolve([HBF]);
		await settle();
		expect(options()).toEqual([expect.stringContaining('Bielefeld, Jahnplatz')]);
	});

	it('debounces: quick typing sends one search', async () => {
		searchPlaces.mockResolvedValue([JAHNPLATZ]);
		type('Ja');
		await vi.advanceTimersByTimeAsync(100);
		type('Jah');
		await vi.advanceTimersByTimeAsync(100);
		type('Jahn');
		await vi.advanceTimersByTimeAsync(250);
		expect(searchPlaces.mock.calls.map((c) => c[0])).toEqual(['Jahn']);
	});

	it('ignores a location that arrives after the user typed', async () => {
		const fix = deferred<LocateResult>();
		locate.mockReturnValue(fix.promise);
		searchPlaces.mockResolvedValue([JAHNPLATZ]);

		target.querySelector<HTMLButtonElement>('button[aria-label="Use my location"]')!.click();
		flushSync();
		type('Jahn');
		fix.resolve({ lat: 52.03, lon: 8.53 });
		await settle();

		expect(onpick).not.toHaveBeenCalled();
		expect(input().value).toBe('Jahn');
	});

	it('ignores a location that arrives after a suggestion was picked', async () => {
		const fix = deferred<LocateResult>();
		locate.mockReturnValue(fix.promise);
		searchPlaces.mockResolvedValue([JAHNPLATZ]);

		target.querySelector<HTMLButtonElement>('button[aria-label="Use my location"]')!.click();
		flushSync();
		type('Jahn');
		await vi.advanceTimersByTimeAsync(250);
		await settle();
		target.querySelector<HTMLElement>('[role="option"]')!.click();
		flushSync();
		fix.resolve({ lat: 52.03, lon: 8.53 });
		await settle();

		expect(onpick.mock.calls.map((c) => (c[0] as Place).id)).toEqual([JAHNPLATZ.id]);
		expect(input().value).toBe('Bielefeld, Jahnplatz');
	});

	it('does not pick a location after it was unmounted', async () => {
		const fix = deferred<LocateResult>();
		locate.mockReturnValue(fix.promise);
		target.querySelector<HTMLButtonElement>('button[aria-label="Use my location"]')!.click();
		flushSync();
		void unmount(app!);
		app = null;
		fix.resolve({ lat: 52.03, lon: 8.53 });
		await settle();
		expect(onpick).not.toHaveBeenCalled();
	});

	it('picks "My location" when the fix comes back in time', async () => {
		locate.mockResolvedValue({ lat: 52.03, lon: 8.53 });
		target.querySelector<HTMLButtonElement>('button[aria-label="Use my location"]')!.click();
		await settle();
		expect(onpick).toHaveBeenCalledOnce();
		expect((onpick.mock.calls[0][0] as Place).kind).toBe('coord');
		expect(input().value).toBe('My location');
	});
});
