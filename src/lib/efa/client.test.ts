import { afterEach, describe, expect, it, vi } from 'vitest';
import { EFA_BASE, EfaError, efaGet, efaUrl } from './client';

afterEach(() => vi.unstubAllGlobals());

const stub = (impl: () => Response | Promise<Response>) => {
	const fn = vi.fn(impl);
	vi.stubGlobal('fetch', fn);
	return fn;
};
const kindOf = async (p: Promise<unknown>) => ((await p.catch((e: unknown) => e)) as EfaError).kind;

describe('efaGet', () => {
	it('adds the common params and sends no headers or credentials', async () => {
		const fn = stub(() => new Response('{"ok":1}', { status: 200 }));
		expect(await efaGet('XML_DM_REQUEST', { name_dm: 'x' })).toEqual({ ok: 1 });
		const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
		const u = new URL(url);
		expect(u.origin + u.pathname).toBe(EFA_BASE + 'XML_DM_REQUEST');
		expect(u.searchParams.get('outputFormat')).toBe('rapidJSON');
		expect(u.searchParams.get('coordOutputFormat')).toBe('WGS84[dd.ddddd]');
		expect(u.searchParams.get('locationServerActive')).toBe('1');
		expect(u.searchParams.get('name_dm')).toBe('x');
		expect(init.headers).toBeUndefined();
		expect(init.credentials).toBe('omit');
		expect(init.referrerPolicy).toBe('no-referrer');
		expect(init.mode).toBe('cors');
	});

	it('network failure -> network', async () => {
		stub(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await kindOf(efaGet('X', {}))).toBe('network');
	});

	it('non-200 -> http', async () => {
		stub(() => new Response('nope', { status: 503 }));
		expect(await kindOf(efaGet('X', {}))).toBe('http');
	});

	it('HTML with status 200 -> format', async () => {
		stub(() => new Response('<html>error</html>', { status: 200 }));
		expect(await kindOf(efaGet('X', {}))).toBe('format');
	});

	it('an abort is rethrown, not turned into a network error', async () => {
		const ctrl = new AbortController();
		stub(() => {
			ctrl.abort();
			throw new DOMException('aborted', 'AbortError');
		});
		const e = await efaGet('X', {}, ctrl.signal).catch((x: unknown) => x);
		expect(e).not.toBeInstanceOf(EfaError);
		expect((e as Error).name).toBe('AbortError');
	});
});

describe('efaUrl', () => {
	it('encodes params', () => {
		expect(efaUrl('A', { q: 'a b&c' })).toContain('q=a+b%26c');
	});
});
