<script lang="ts">
	import { onMount } from 'svelte';
	import type { Map as MapLibreMap } from 'maplibre-gl';
	import { currentLocale } from '#lib/i18n/locale.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { MapLine, MapMarker, RouteColours } from './style.ts';

	/**
	 * A route map. MapLibre, the basemap style and its worker load only when a map mounts (one
	 * lazy chunk), never with the app. The map is decorative next to the timeline: it has a
	 * name, stays out of the tab order, never moves by itself (no fly animations) and lets the
	 * page scroll (one finger scrolls the page, two move the map; Ctrl/⌘ + wheel zooms).
	 * If MapLibre or WebGL fails, a short note replaces it; without tiles the route still draws.
	 * A corner button shows the map full screen (the browser's own full screen, else filling the
	 * window); there one finger moves the map and the route is fitted to the new size.
	 * `large`: 4:3 instead of a wide strip, for a route above its timeline.
	 */
	let {
		lines,
		markers,
		fit = true,
		large = false,
		label = m.map_route()
	}: {
		lines: MapLine[];
		markers: MapMarker[];
		fit?: boolean;
		large?: boolean;
		label?: string;
	} = $props();

	type Engine = { map: MapLibreMap; style: typeof import('./style.ts') };

	let box: HTMLDivElement;
	let frame: HTMLElement;
	let engine: Engine | null = $state.raw(null);
	let status: 'loading' | 'ready' | 'failed' = $state('loading');
	let basemapFailed = $state(false);
	let scheme: 'light' | 'dark' = $state('light');
	let fitted = '';

	// Room for the status note at the top and the credit line at the bottom.
	const PADDING = { top: 52, bottom: 44, left: 36, right: 36 };
	const MAX_ZOOM = 15;
	const NRW: [number, number] = [7.6, 51.5];

	/** Route colours from the app's tokens, so the map follows light and dark like the page. */
	function colours(): RouteColours {
		const css = getComputedStyle(box);
		const v = (name: string) => css.getPropertyValue(name).trim();
		return {
			casing: v('--surface'),
			start: v('--accent'),
			end: v('--text'),
			change: v('--surface'),
			stop: v('--surface'),
			you: v('--accent'),
			outline: v('--text'),
			text: v('--text'),
			halo: v('--surface')
		};
	}

	function styleFor(s: Engine['style']) {
		return s.withRoute(s.mapStyle(scheme, currentLocale()), lines, markers, colours());
	}

	async function start(gone: () => boolean) {
		try {
			const [ml, style, worker] = await Promise.all([
				import('maplibre-gl'),
				import('./style.ts'),
				import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
				import('maplibre-gl/dist/maplibre-gl.css')
			]);
			if (gone()) return;
			ml.setWorkerUrl(worker.default);
			const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
			const bounds = style.boundsOf(lines, markers);
			const map = new ml.Map({
				container: box,
				style: styleFor(style),
				...(bounds
					? { bounds, fitBoundsOptions: { padding: PADDING, maxZoom: MAX_ZOOM } }
					: { center: NRW, zoom: 7 }),
				transformRequest: (url) => style.requestFor(url),
				attributionControl: { compact: false, customAttribution: style.ATTRIBUTION },
				cooperativeGestures: true,
				keyboard: false,
				dragRotate: false,
				pitchWithRotate: false,
				touchPitch: false,
				fadeDuration: reduce ? 0 : 300,
				locale: {
					'Map.Title': label,
					'FullscreenControl.Enter': m.map_fullscreen_enter(),
					'FullscreenControl.Exit': m.map_fullscreen_exit(),
					'CooperativeGesturesHandler.WindowsHelpText': m.map_gesture_ctrl(),
					'CooperativeGesturesHandler.MacHelpText': m.map_gesture_cmd(),
					'CooperativeGesturesHandler.MobileHelpText': m.map_gesture_touch()
				}
			});
			map.touchZoomRotate.disableRotation();
			// Full screen takes the whole figure, so the notes and the credit line come along.
			// Without the Fullscreen API on elements (iPhone Safari) fill the window, both ways:
			// MapLibre would otherwise try the API's exit and leave the map stuck full screen.
			const native = 'requestFullscreen' in frame || 'webkitRequestFullscreen' in frame;
			const full = new ml.FullscreenControl({ container: frame, pseudo: !native });
			const rtl = getComputedStyle(frame).direction === 'rtl';
			map.addControl(full, rtl ? 'top-left' : 'top-right');
			const refit = () => {
				const b = style.boundsOf(lines, markers);
				if (b) map.fitBounds(b, { padding: PADDING, maxZoom: MAX_ZOOM, animate: false });
			};
			// MapLibre turns cooperative gestures off in full screen and back on after.
			full.on('fullscreenstart', () => map.once('resize', refit));
			full.on('fullscreenend', () => map.once('resize', refit));
			// The figure carries the name; the canvas itself is decorative and not a tab stop.
			const canvas = map.getCanvas();
			canvas.tabIndex = -1;
			canvas.setAttribute('aria-hidden', 'true');
			map.on('error', (e) => {
				// Tiles, glyphs or sprites failed (offline, blocked): the route still draws. Only a
				// basemap that never arrived (its TileJSON) is worth a note.
				const at = e as unknown as { sourceId?: string; tile?: unknown; error?: unknown };
				if (import.meta.env.DEV) console.warn('map:', at.error ?? e);
				if (at.sourceId === 'protomaps' && !at.tile) basemapFailed = true;
			});
			map.once('load', () => (status = 'ready'));
			fitted = JSON.stringify(bounds);
			engine = { map, style };
		} catch (e) {
			if (import.meta.env.DEV) console.warn('map:', e);
			if (!gone()) status = 'failed';
		}
	}

	onMount(() => {
		const dark = matchMedia('(prefers-color-scheme: dark)');
		const onScheme = () => (scheme = dark.matches ? 'dark' : 'light');
		onScheme();
		dark.addEventListener('change', onScheme);
		let gone = false;
		void start(() => gone);
		return () => {
			gone = true;
			dark.removeEventListener('change', onScheme);
			engine?.map.remove();
			engine = null;
		};
	});

	// New data, language or colour scheme: MapLibre diffs the style and changes only what differs
	// (a refresh with the same route changes nothing). A new route is fitted, without animation.
	$effect(() => {
		if (!engine || status !== 'ready') return;
		const { map, style } = engine;
		map.setStyle(styleFor(style), { diff: true });
		const bounds = style.boundsOf(lines, markers);
		const key = JSON.stringify(bounds);
		if (fit && bounds && key !== fitted) {
			fitted = key;
			map.fitBounds(bounds, { padding: PADDING, maxZoom: MAX_ZOOM, animate: false });
		}
	});
</script>

<figure class="map" class:large aria-label={label} bind:this={frame}>
	<div class="canvas" bind:this={box}></div>
	{#if status === 'failed' || basemapFailed}
		<p class="state">{m.map_unavailable()}</p>
	{:else if status === 'loading'}
		<p class="state">{m.map_loading()}</p>
	{/if}
</figure>

<style>
	.map {
		position: relative;
		overflow: hidden;
		block-size: 14rem;
		margin: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface-2);
	}

	.canvas {
		position: absolute;
		inset: 0;
	}

	.state {
		position: absolute;
		inset-block-start: 0.5rem;
		inset-inline-start: 0.5rem;
		max-inline-size: calc(100% - 1rem);
		padding: 0.25rem 0.625rem;
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font-size: 0.8125rem;
		pointer-events: none;
	}

	/* MapLibre's credit line: readable in both schemes, small but kept on the map. */
	.map :global(.maplibregl-ctrl-attrib) {
		direction: ltr; /* "© OpenStreetMap" keeps its order in Arabic */
		background: color-mix(in srgb, var(--surface) 85%, transparent);
		color: var(--text-muted);
		font-size: 0.6875rem;
	}

	.map :global(.maplibregl-ctrl-attrib a) {
		color: var(--text);
	}

	@media (min-width: 40rem) {
		.map {
			block-size: 20rem;
		}
	}

	.map.large {
		block-size: auto;
		max-block-size: 60svh;
		aspect-ratio: 4 / 3;
	}

	/* Full screen: native, or MapLibre's fallback that fills the window (iPhone Safari). */
	.map:fullscreen,
	.map:global(.maplibregl-pseudo-fullscreen) {
		max-block-size: none;
		border: 0;
		border-radius: 0;
		aspect-ratio: auto;
	}

	.map :global(.maplibregl-ctrl-group button) {
		inline-size: 2.75rem;
		block-size: 2.75rem;
	}

	@media (prefers-color-scheme: dark) {
		.map :global(.maplibregl-ctrl-group) {
			background: var(--surface);
		}

		.map :global(.maplibregl-ctrl-group .maplibregl-ctrl-icon) {
			filter: invert(1);
		}
	}
</style>
