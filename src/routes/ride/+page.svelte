<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import DelayBadge from '#lib/components/DelayBadge.svelte';
	import ErrorBox from '#lib/components/ErrorBox.svelte';
	import LineBadge from '#lib/components/LineBadge.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import Time from '#lib/components/Time.svelte';
	import { ride } from '#lib/efa/api.ts';
	import { EfaError } from '#lib/efa/client.ts';
	import { modeOfClass } from '#lib/efa/options.ts';
	import type { Stop } from '#lib/efa/types.ts';
	import MapView from '#lib/map/MapView.svelte';
	import type { MapMarker } from '#lib/map/style.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { autoRefresh } from '#lib/state/refresh.ts';
	import { hashQuery, parseRideHash } from '#lib/state/url.ts';

	const REFRESH_MS = 30_000;

	const query = $derived.by(() => {
		void page.url.href;
		return hashQuery(location.hash).toString();
	});
	const link = $derived(parseRideHash(new URLSearchParams(query)));

	type Answer = { stops: Stop[]; path: [number, number][]; currentIndex: number };
	let answer: Answer | null = $state.raw(null);
	let phase: 'loading' | 'ready' | 'gone' | 'failed' = $state('loading');
	let problem = $state('');

	let session: AbortController | null = null;
	let stopRefresh: (() => void) | null = null;

	function stop() {
		session?.abort();
		session = null;
		stopRefresh?.();
		stopRefresh = null;
	}

	$effect(() => {
		const l = link;
		if (l) untrack(() => void load(l));
		return stop;
	});

	function problemText(e: unknown): string {
		if (!navigator.onLine) return m.error_offline();
		return e instanceof EfaError ? m.error_no_answer() : m.error_generic();
	}

	async function load(l: NonNullable<typeof link>) {
		stop();
		const ctrl = new AbortController();
		session = ctrl;
		phase = 'loading';
		answer = null;
		try {
			const a = await ride(l, ctrl.signal);
			if (ctrl.signal.aborted) return;
			if (a.stops.length === 0) {
				phase = 'gone';
				return;
			}
			answer = a;
			phase = 'ready';
			stopRefresh = autoRefresh(() => void refresh(l), REFRESH_MS);
		} catch (e) {
			if (ctrl.signal.aborted) return;
			problem = problemText(e);
			phase = 'failed';
		}
	}

	async function refresh(l: NonNullable<typeof link>) {
		const ctrl = session;
		if (!ctrl || phase !== 'ready') return;
		try {
			const a = await ride(l, ctrl.signal);
			if (!ctrl.signal.aborted && a.stops.length > 0) answer = a;
		} catch {
			// keep the last times
		}
	}

	function colour(): string {
		const name = `--mode-${modeOfClass(link?.productClass ?? -1)}`;
		return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#5a6270';
	}

	const markers = $derived.by<MapMarker[]>(() => {
		if (!answer) return [];
		return answer.stops.flatMap((s, i) =>
			s.lat === undefined || s.lon === undefined
				? []
				: [
						{
							lat: s.lat,
							lon: s.lon,
							kind: i === answer!.currentIndex ? ('change' as const) : ('stop' as const),
							label: i === answer!.currentIndex ? s.name : undefined
						}
					]
		);
	});
	const lines = $derived.by(() => {
		const a = answer;
		return a && a.path.length >= 2 ? [{ path: a.path, colour: colour(), dashed: false }] : [];
	});
</script>

<svelte:head><title>{link?.line ?? m.ride_stops()} · {m.app_name()}</title></svelte:head>

<div class="page">
	{#if !link}
		<p class="card">{m.error_bad_link()}</p>
	{:else}
		<div class="head">
			{#if link.line}<LineBadge line={link.line} productClass={link.productClass} />{/if}
			{#if answer}<h1 lang="de">{answer.stops[answer.stops.length - 1].name}</h1>{/if}
		</div>
		{#if phase === 'loading'}
			<p class="muted" role="status">{m.loading()}</p>
			<Skeleton />
		{:else if phase === 'failed'}
			<ErrorBox message={problem} onretry={() => void load(link)} />
		{:else if phase === 'gone'}
			<p class="card" role="status">{m.ride_gone()}</p>
		{:else if answer}
			{@const current = answer.currentIndex}
			<MapView {lines} {markers} fit large />
			<h2>{m.ride_stops()}</h2>
			<ol class="stops">
				{#each answer.stops as s, i (i)}
					<li class:here={i === current} class:past={current >= 0 && i < current}>
						<span class="time num">
							<Time date={s.depLive ?? s.depPlanned ?? s.arrLive ?? s.arrPlanned ?? link.planned} />
						</span>
						<span class="name">
							<span lang="de">{s.name}</span>
							{#if i === current}<strong>{m.ride_your_stop()}</strong>{/if}
							{#if current >= 0 && i < current}<span class="sr-only">{m.ride_passed()}</span>{/if}
						</span>
						{#if s.depPlanned ?? s.arrPlanned}
							<DelayBadge
								planned={(s.depPlanned ?? s.arrPlanned)!}
								live={s.depLive ?? s.arrLive}
								cancelled={s.cancelled}
							/>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	{/if}
</div>

<style>
	.head {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	h1,
	h2 {
		margin: 0;
	}

	.muted {
		color: var(--text-muted);
	}

	.stops {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: grid;
		grid-template-columns: 3.5rem 1fr auto;
		gap: 0.75rem;
		align-items: center;
		min-block-size: 2.75rem;
		padding-block: 0.25rem;
		border-block-end: 1px solid var(--border);
	}

	.time {
		font-variant-numeric: tabular-nums;
	}

	.past {
		color: var(--text-muted);
	}

	.here {
		background: var(--surface);
		border-inline-start: 4px solid var(--mode-regional, currentColor);
		padding-inline-start: 0.5rem;
		font-weight: 700;
	}

	.name {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}
</style>
