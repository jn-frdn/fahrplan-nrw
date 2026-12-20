<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import BoardRow from '#lib/components/BoardRow.svelte';
	import ErrorBox from '#lib/components/ErrorBox.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PlaceField from '#lib/components/PlaceField.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import { departures } from '#lib/efa/api.ts';
	import { departureKey, nextPage, type Departure } from '#lib/efa/board.ts';
	import { EfaError } from '#lib/efa/client.ts';
	import { modeOfClass } from '#lib/efa/options.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { autoRefresh } from '#lib/state/refresh.ts';
	import {
		rememberLines,
		removeStop,
		saveStop,
		stored,
		type SaveResult
	} from '#lib/state/storage.svelte.ts';
	import { hashQuery, parseStopHash, stopHash } from '#lib/state/url.ts';

	const REFRESH_MS = 30_000;

	// The link comes from location.hash (see hashQuery in url.ts); page.url only says when it changed.
	const query = $derived.by(() => {
		void page.url.href;
		return hashQuery(location.hash).toString();
	});
	const link = $derived(parseStopHash(new URLSearchParams(query)));

	let shown: Departure[] = $state.raw([]);
	let phase: 'idle' | 'loading' | 'ready' | 'failed' = $state('idle');
	let problem = $state('');
	let laterBusy = $state(false);
	let noMore = $state(false);
	let modes = $state<string[]>([]);
	let platforms = $state<string[]>([]);
	let saveNote = $state('');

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
		if (l) untrack(() => void load(l.id));
		else phase = 'idle';
		return stop;
	});

	function problemText(e: unknown): string {
		if (!navigator.onLine) return m.error_offline();
		return e instanceof EfaError ? m.error_no_answer() : m.error_generic();
	}

	async function load(id: string) {
		stop();
		const ctrl = new AbortController();
		session = ctrl;
		phase = 'loading';
		shown = [];
		noMore = false;
		modes = [];
		platforms = [];
		try {
			const found = await departures(id, undefined, ctrl.signal);
			if (ctrl.signal.aborted) return;
			shown = found;
			rememberLines(found.map((d) => d.lineId));
			phase = 'ready';
			stopRefresh = autoRefresh(() => void refresh(id), REFRESH_MS);
		} catch (e) {
			if (ctrl.signal.aborted) return;
			problem = problemText(e);
			phase = 'failed';
		}
	}

	/** Live times for what is shown; newly listed departures inside the shown span join, departed ones leave. */
	async function refresh(id: string) {
		const ctrl = session;
		if (!ctrl || phase !== 'ready' || laterBusy) return;
		try {
			const fresh = await departures(id, undefined, ctrl.signal);
			if (ctrl.signal.aborted) return;
			const byKey = new Map(fresh.map((d) => [departureKey(d), d]));
			const have = new Set(shown.map(departureKey));
			const end = Math.max(0, ...shown.map((d) => d.planned.getTime()));
			const now = Date.now();
			const kept = shown.flatMap((d) => {
				const f = byKey.get(departureKey(d));
				if (f) return [f];
				return (d.live ?? d.planned).getTime() > now ? [d] : [];
			});
			const added = fresh.filter((d) => !have.has(departureKey(d)) && d.planned.getTime() <= end);
			shown = [...kept, ...added].sort(
				(a, b) => (a.live ?? a.planned).getTime() - (b.live ?? b.planned).getTime()
			);
		} catch {
			// keep what is shown; the next tick tries again
		}
	}

	async function later() {
		const ctrl = session;
		const l = link;
		if (!ctrl || !l || laterBusy) return;
		laterBusy = true;
		problem = '';
		try {
			const { after, skip } = nextPage(shown);
			const more = await departures(l.id, after, ctrl.signal, skip);
			if (ctrl.signal.aborted) return;
			// A delayed departure shown on page 1 can be listed again here: leave it out.
			const have = new Set(shown.map(departureKey));
			const fresh = more.filter((d) => !have.has(departureKey(d)));
			if (fresh.length === 0) noMore = true;
			shown = [...shown, ...fresh];
			rememberLines(fresh.map((d) => d.lineId));
		} catch (e) {
			if (ctrl.signal.aborted) return;
			problem = problemText(e);
		} finally {
			laterBusy = false;
		}
	}

	const group = (d: Departure) => modeOfClass(d.productClass);
	const platformOf = (d: Departure) => d.platformName || d.platform;
	const modeChips = $derived([...new Set(shown.map(group))]);
	const platformChips = $derived([...new Set(shown.map(platformOf).filter(Boolean))].sort());
	const visible = $derived(
		shown.filter(
			(d) =>
				(modes.length === 0 || modes.includes(group(d))) &&
				(platforms.length === 0 || platforms.includes(platformOf(d)))
		)
	);

	function toggle(list: string[], key: string): string[] {
		return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
	}

	const savedIndex = $derived(link ? stored.savedStops.findIndex((s) => s.id === link.id) : -1);

	function toggleSave() {
		if (!link) return;
		saveNote = '';
		if (savedIndex >= 0) return removeStop(savedIndex);
		// The link carries no coordinates (never in a path); unknown here, so 0/0 with kind 'stop'.
		const r: SaveResult = saveStop({ id: link.id, name: link.name, lat: 0, lon: 0, kind: 'stop' });
		if (!r.ok && r.reason === 'full') saveNote = m.saved_full({ count: stored.savedStops.length });
	}

	function choose(p: { id: string; name: string }) {
		location.hash = stopHash(p.id, p.name).slice(1);
	}
</script>

<svelte:head><title>{m.nav_departures()} · {m.app_name()}</title></svelte:head>

<div class="page">
	{#if !link}
		<h1>{m.nav_departures()}</h1>
		<PlaceField label={m.departures_pick()} value={null} onpick={choose} />
		{#if stored.savedStops.length > 0}
			<section aria-labelledby="saved-stops">
				<h2 id="saved-stops">{m.departures_saved_stops()}</h2>
				<ul class="stops">
					{#each stored.savedStops as s (s.id)}
						<li>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- stopHash: the app's own #/ route -->
							<a href={stopHash(s.id, s.name)} lang="de">{s.name}</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{:else}
		<div class="head">
			<h1 lang="de">{link.name}</h1>
			<button
				type="button"
				class="icon-btn"
				aria-pressed={savedIndex >= 0}
				aria-label={savedIndex >= 0 ? m.stop_unsave() : m.stop_save()}
				title={savedIndex >= 0 ? m.stop_unsave() : m.stop_save()}
				onclick={toggleSave}
			>
				<Icon name="saved" />
			</button>
		</div>
		<p role="status" class="muted">{savedIndex >= 0 ? m.stop_saved() : ''}{saveNote}</p>

		{#if phase === 'loading'}
			<p class="muted" role="status">{m.loading_departures()}</p>
			<Skeleton />
		{:else if phase === 'failed'}
			<ErrorBox message={problem} onretry={() => void load(link.id)} />
		{:else if phase === 'ready'}
			{#if shown.length > 0}
				{#if modeChips.length > 1}
					<div class="chips" role="group" aria-label={m.filter_lines()}>
						{#each modeChips as g (g)}
							<button
								type="button"
								class="chip"
								data-chip="mode"
								aria-pressed={modes.includes(g)}
								onclick={() => (modes = toggle(modes, g))}
							>
								{shown.find((d) => group(d) === g)?.mode}
							</button>
						{/each}
					</div>
				{/if}
				{#if platformChips.length > 1}
					<div class="chips" role="group" aria-label={m.filter_platforms()}>
						{#each platformChips as p (p)}
							<button
								type="button"
								class="chip"
								data-chip="platform"
								aria-pressed={platforms.includes(p)}
								onclick={() => (platforms = toggle(platforms, p))}
							>
								<bdi lang="de">{p}</bdi>
							</button>
						{/each}
					</div>
				{/if}
				<p class="sr-only" role="status">{m.departures_count({ count: visible.length })}</p>
			{/if}
			{#if visible.length === 0}
				<p class="card">
					{shown.length === 0 ? m.departures_none() : m.departures_none_filtered()}
				</p>
			{:else}
				<ul class="board">
					{#each visible as dep (departureKey(dep))}
						<BoardRow {dep} />
					{/each}
				</ul>
			{/if}
			{#if shown.length > 0 && !noMore}
				<button type="button" class="btn" disabled={laterBusy} onclick={() => void later()}>
					{m.list_later()}
				</button>
			{/if}
			{#if problem}<p role="alert" class="problem">{problem}</p>{/if}
		{/if}
	{/if}
</div>

<style>
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	h1 {
		margin: 0;
	}

	.muted {
		color: var(--text-muted);
		margin: 0;
	}

	.stops,
	.board {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.stops a {
		display: flex;
		align-items: center;
		min-block-size: 2.75rem;
		color: inherit;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.chip {
		min-block-size: 2.75rem;
		padding-inline: 1rem;
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		background: var(--surface);
		color: inherit;
		font: inherit;
	}

	.chip[aria-pressed='true'] {
		background: var(--accent, var(--text));
		color: var(--surface);
	}

	.problem {
		color: var(--danger, inherit);
	}
</style>
