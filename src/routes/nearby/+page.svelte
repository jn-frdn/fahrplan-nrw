<script lang="ts">
	import { onMount } from 'svelte';
	import MapView from '#lib/map/MapView.svelte';
	import type { MapMarker } from '#lib/map/style.ts';
	import { autoRefresh } from '#lib/state/refresh.ts';
	import BoardRow from '#lib/components/BoardRow.svelte';
	import ErrorBox from '#lib/components/ErrorBox.svelte';
	import PlaceField from '#lib/components/PlaceField.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import { departures, nearbyStops } from '#lib/efa/api.ts';
	import type { Departure } from '#lib/efa/board.ts';
	import { EfaError } from '#lib/efa/client.ts';
	import type { NearbyStop } from '#lib/efa/types.ts';
	import { formatDistance, formatDuration } from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { locate, locationAlreadyGranted } from '#lib/state/geo.ts';
	import { stopHash } from '#lib/state/url.ts';

	const MAX_STOPS = 5;
	const PER_STOP = 3;

	interface Row {
		stop: NearbyStop;
		next: Departure[];
		failed: boolean;
	}

	let phase: 'ask' | 'locating' | 'loading' | 'ready' | 'failed' = $state('ask');
	let message = $state('');
	let denied = $state(false);
	let rows: Row[] = $state.raw([]);
	let ctrl: AbortController | null = null;
	// Kept in memory for the map only; never stored, never logged.
	let here = $state.raw<{ lat: number; lon: number } | null>(null);
	let stopRefresh: (() => void) | null = null;

	const markers = $derived<MapMarker[]>([
		...(here ? [{ lat: here.lat, lon: here.lon, kind: 'you' as const }] : []),
		...rows
			.filter((r) => r.stop.place.lat !== 0 || r.stop.place.lon !== 0)
			.map((r) => ({
				lat: r.stop.place.lat,
				lon: r.stop.place.lon,
				kind: 'stop' as const,
				label: r.stop.place.name
			}))
	]);

	/** Live departures for the stops shown; the position and the stop lookup are not repeated. */
	async function refresh(mine: AbortController) {
		const next = await Promise.all(
			rows.map(async (row): Promise<Row> => {
				try {
					const d = await departures(row.stop.place.id, undefined, mine.signal);
					return { ...row, next: d.slice(0, PER_STOP), failed: false };
				} catch {
					return row;
				}
			})
		);
		if (!mine.signal.aborted) rows = next;
	}

	// The position is used for this one request only: never stored, never logged.
	async function run() {
		ctrl?.abort();
		const mine = new AbortController();
		ctrl = mine;
		denied = false;
		message = '';
		phase = 'locating';
		const r = await locate();
		if (mine.signal.aborted) return;
		if ('error' in r) {
			message =
				r.error === 'denied'
					? m.geo_denied()
					: r.error === 'timeout'
						? m.geo_timeout()
						: m.geo_unavailable();
			denied = true;
			phase = 'ask';
			return;
		}
		stopRefresh?.();
		stopRefresh = null;
		here = { lat: r.lat, lon: r.lon };
		phase = 'loading';
		try {
			const stops = (await nearbyStops(r, mine.signal)).slice(0, MAX_STOPS);
			if (mine.signal.aborted) return;
			rows = await Promise.all(
				stops.map(async (stop): Promise<Row> => {
					try {
						const d = await departures(stop.place.id, undefined, mine.signal);
						return { stop, next: d.slice(0, PER_STOP), failed: false };
					} catch {
						return { stop, next: [], failed: true };
					}
				})
			);
			if (mine.signal.aborted) return;
			phase = 'ready';
			stopRefresh = autoRefresh(() => void refresh(mine), 30_000);
		} catch (e) {
			if (mine.signal.aborted) return;
			message = !navigator.onLine
				? m.error_offline()
				: e instanceof EfaError
					? m.error_no_answer()
					: m.error_generic();
			phase = 'failed';
		}
	}

	onMount(() => {
		void locationAlreadyGranted().then((ok) => {
			if (ok && phase === 'ask') void run();
		});
		return () => {
			ctrl?.abort();
			stopRefresh?.();
		};
	});

	function choose(p: { id: string; name: string }) {
		location.hash = stopHash(p.id, p.name).slice(1);
	}
</script>

<svelte:head><title>{m.nav_nearby()} · {m.app_name()}</title></svelte:head>

<div class="page">
	<h1>{m.nav_nearby()}</h1>

	{#if phase === 'ask' || phase === 'locating'}
		<p>{m.geo_explain()}</p>
		<button type="button" class="btn" disabled={phase === 'locating'} onclick={() => void run()}>
			{phase === 'locating' ? m.geo_locating() : m.geo_allow()}
		</button>
		{#if denied}
			<p role="alert" class="problem">{message}</p>
			<PlaceField label={m.geo_search_instead()} value={null} onpick={choose} />
		{/if}
	{:else if phase === 'loading'}
		<p class="muted" role="status">{m.geo_locating()}</p>
		<Skeleton />
	{:else if phase === 'failed'}
		<ErrorBox {message} onretry={() => void run()} />
	{:else if rows.length === 0}
		{#if here}<MapView lines={[]} {markers} fit label={m.map_nearby()} />{/if}
		<p class="card">{m.nearby_none()}</p>
		<PlaceField label={m.geo_search_instead()} value={null} onpick={choose} />
	{:else}
		<MapView lines={[]} {markers} fit label={m.map_nearby()} />
		<h2 class="sr-only">{m.nearby_list()}</h2>
		<ul class="stops">
			{#each rows as row (row.stop.place.id)}
				<li class="card">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- stopHash: the app's own #/ route -->
					<a class="stop" href={stopHash(row.stop.place.id, row.stop.place.name)}>
						<strong lang="de">{row.stop.place.name}</strong>
						<span class="muted">
							{m.nearby_distance({
								distance: formatDistance(row.stop.metres),
								duration: formatDuration(row.stop.walkMinutes)
							})}
						</span>
					</a>
					{#if row.next.length === 0}
						<p class="muted">{row.failed ? m.error_no_answer() : m.nearby_no_departures()}</p>
					{:else}
						<ul class="board" aria-label={m.nearby_next()}>
							{#each row.next as dep, i (i)}
								<BoardRow {dep} />
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.muted {
		color: var(--text-muted);
		margin: 0;
	}

	.problem {
		color: var(--danger, inherit);
	}

	.stops,
	.board {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.stops {
		display: grid;
		gap: 0.75rem;
	}

	.stop {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-block-size: 2.75rem;
		color: inherit;
		text-decoration: none;
	}
</style>
