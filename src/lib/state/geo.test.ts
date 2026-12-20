// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { locate, locationAlreadyGranted } from './geo';

const setNav = (props: object) => vi.stubGlobal('navigator', props);
afterEach(() => vi.unstubAllGlobals());

describe('locate', () => {
	it('resolves the position and asks with the agreed options', async () => {
		const getCurrentPosition = vi.fn(function (...args: unknown[]) {
			(args[0] as (p: unknown) => void)({ coords: { latitude: 52.03, longitude: 8.53 } });
		});
		setNav({ geolocation: { getCurrentPosition } });
		expect(await locate()).toEqual({ lat: 52.03, lon: 8.53 });
		expect(getCurrentPosition.mock.calls[0]?.[2]).toEqual({
			enableHighAccuracy: true,
			timeout: 10000,
			maximumAge: 60000
		});
	});
	it.each([
		[1, 'denied'],
		[2, 'unavailable'],
		[3, 'timeout']
	])('maps error code %i to %s', async (code, error) => {
		setNav({
			geolocation: { getCurrentPosition: (_: unknown, bad: (e: unknown) => void) => bad({ code }) }
		});
		expect(await locate()).toEqual({ error });
	});
	it('is unavailable without the API', async () => {
		setNav({});
		expect(await locate()).toEqual({ error: 'unavailable' });
	});
});

describe('locationAlreadyGranted', () => {
	it('is true only for "granted", and uses the Permissions API, not a position request', async () => {
		const getCurrentPosition = vi.fn();
		const query = vi.fn().mockResolvedValue({ state: 'granted' });
		setNav({ permissions: { query }, geolocation: { getCurrentPosition } });
		expect(await locationAlreadyGranted()).toBe(true);
		query.mockResolvedValue({ state: 'prompt' });
		expect(await locationAlreadyGranted()).toBe(false);
		expect(getCurrentPosition).not.toHaveBeenCalled();
	});
	it('is false when unsupported or failing', async () => {
		setNav({});
		expect(await locationAlreadyGranted()).toBe(false);
		setNav({ permissions: { query: () => Promise.reject(new Error('x')) } });
		expect(await locationAlreadyGranted()).toBe(false);
	});
});
