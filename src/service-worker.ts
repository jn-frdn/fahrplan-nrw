/// <reference types="@sveltejs/kit" />
// App-shell cache only: the app's own files, nothing else. Requests to other origins (EFA,
// tiles) and the map glyphs/sprites (static/map/, ~14 MB) are never touched, so no journey data
// or tile ever lands in a cache. The lazy map chunks (listed in /precache-exclude.json) are
// not precached; they are cached at runtime on first use like any other immutable app file.
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `fahrplan-${version}`;
// $app/manifest paths come without the leading slash.
const abs = (f: { path: string }) => `/${f.path.replace(/^\//, '')}`;
// '/' is the SPA fallback page (hash routing: every screen is this one document).
const SHELL = new Set([
	'/',
	...immutable.map(abs),
	...assets.map(abs).filter((f) => !f.startsWith('/map/'))
]);

async function precache(): Promise<void> {
	const exclude = new Set((await (await fetch('/precache-exclude.json')).json()) as string[]);
	const cache = await caches.open(CACHE);
	await cache.addAll([...SHELL].filter((f) => !exclude.has(f)));
}

sw.addEventListener('install', (event) => {
	event.waitUntil(precache().then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;
	const path = request.mode === 'navigate' ? '/' : url.pathname;
	const runtime = path.startsWith('/_app/immutable/');
	if (!SHELL.has(path) && !runtime) return;
	event.respondWith(
		caches.open(CACHE).then(async (cache) => {
			const hit = await cache.match(path);
			if (hit) return hit;
			const response = await fetch(request);
			if (runtime && response.ok) await cache.put(path, response.clone());
			return response;
		})
	);
});
