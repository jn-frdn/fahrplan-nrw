<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ErrorBox from '#lib/components/ErrorBox.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import StepTimeline from '#lib/components/StepTimeline.svelte';
	import Time from '#lib/components/Time.svelte';
	import { trips } from '#lib/efa/api.ts';
	import { EfaError } from '#lib/efa/client.ts';
	import { modeOfClass } from '#lib/efa/options.ts';
	import { dayOffset, minutesBetween } from '#lib/efa/time.ts';
	import { arrival, departure, journeyKey } from '#lib/efa/trips.ts';
	import type { Journey, Leg, Place } from '#lib/efa/types.ts';
	import {
		dayMark,
		formatDate,
		formatDuration,
		formatDurationShort,
		formatTime,
		isolate
	} from '#lib/i18n/format.ts';
	import { currentLocale } from '#lib/i18n/locale.ts';
	import MapView from '#lib/map/MapView.svelte';
	import { routeOf } from '#lib/map/route.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { autoRefresh } from '#lib/state/refresh.ts';
	import {
		LIMITS,
		savePlace,
		saveTrip,
		stored,
		type SaveResult
	} from '#lib/state/storage.svelte.ts';
	import { connectionHash, hashQuery, parseConnectionHash, tripHash } from '#lib/state/url.ts';

	const REFRESH_MS = 60_000;

	// The link comes from location.hash (see hashQuery in url.ts); page.url only says when it changed.
	const query = $derived.by(() => {
		void page.url.href;
		return hashQuery(location.hash).toString();
	});
	const link = $derived(parseConnectionHash(new URLSearchParams(query)));

	let journey: Journey | null = $state.raw(null);
	let phase: 'loading' | 'ready' | 'gone' | 'failed' = $state('loading');
	let problem = $state('');
	let refreshing = $state(false);
	let refreshProblem = $state('');
	/** A refresh no longer found the connection: its last times stay, with a note. */
	let missing = $state(false);
	let updatedAt = $state(0);
	let now = $state(Date.now());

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

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(timer);
	});

	function problemText(e: unknown): string {
		if (!navigator.onLine) return m.error_offline();
		return e instanceof EfaError ? m.error_no_answer() : m.error_generic();
	}

	/** The connection in a fresh answer. The link asks "leave at" its own planned departure. */
	async function find(l: NonNullable<typeof link>, signal: AbortSignal): Promise<Journey | null> {
		const found = await trips(l.req, signal);
		return found.find((j) => journeyKey(j) === l.key) ?? null;
	}

	async function load(l: NonNullable<typeof link>) {
		stop();
		const ctrl = new AbortController();
		session = ctrl;
		phase = 'loading';
		journey = null;
		missing = false;
		refreshing = false;
		refreshProblem = '';
		try {
			const j = await find(l, ctrl.signal);
			if (ctrl.signal.aborted) return;
			if (!j) {
				phase = 'gone';
				return;
			}
			journey = j;
			updatedAt = now = Date.now();
			phase = 'ready';
			stopRefresh = autoRefresh(() => void refresh(), REFRESH_MS);
		} catch (e) {
			if (ctrl.signal.aborted) return;
			problem = problemText(e);
			phase = 'failed';
		}
	}

	/** New live times, applied in place (open stop lists and focus stay). */
	async function refresh() {
		const l = link;
		const ctrl = session;
		if (!l || !ctrl || refreshing || phase !== 'ready') return;
		refreshing = true;
		try {
			const j = await find(l, ctrl.signal);
			if (ctrl.signal.aborted) return;
			missing = !j;
			if (j) {
				journey = j;
				updatedAt = Date.now();
			}
			now = Date.now();
			refreshProblem = '';
		} catch (e) {
			if (ctrl.signal.aborted) return;
			refreshProblem = problemText(e);
			now = Date.now();
		} finally {
			if (!ctrl.signal.aborted) refreshing = false;
		}
	}

	// ---- map ----------------------------------------------------------------------------------

	/** The line colour of a ride's mode (the badge colours), walks in the muted text colour. */
	function colourOf(leg: Leg): string {
		const css = getComputedStyle(document.documentElement);
		const name = leg.kind === 'walk' ? '--text-muted' : `--mode-${modeOfClass(leg.productClass)}`;
		return css.getPropertyValue(name).trim() || '#5a6270';
	}

	const route = $derived(journey ? routeOf(journey, colourOf) : null);

	// ---- share and save -----------------------------------------------------------------------

	let canShare = $state(false);
	let shareNote = $state('');
	onMount(() => (canShare = typeof navigator.share === 'function'));

	/** The link holds only #/connection?…: places stay in the fragment, never sent to a server. */
	async function share() {
		if (!link) return;
		const url = `${location.origin}${location.pathname}${connectionHash(link.req, link.key)}`;
		shareNote = '';
		if (canShare) {
			try {
				await navigator.share({
					title: m.share_title({
						from: isolate(link.req.from.name),
						to: isolate(link.req.to.name)
					}),
					url
				});
				return;
			} catch (e) {
				if (e instanceof DOMException && e.name === 'AbortError') return; // closed the sheet
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			shareNote = m.link_copied();
		} catch {
			shareNote = m.copy_failed();
		}
	}

	let saveOpen = $state(false);
	let tripNote = $state('');
	let labels = $state(['', '']);
	let placeNotes = $state(['', '']);
	/** The trip waits for names: an end is the device location, not yet a saved place. */
	let naming = $state(false);
	const ends = $derived(link ? [link.req.from, link.req.to] : []);
	const formId = $props.id();
	let tripNoteEl: HTMLElement | undefined = $state();

	/** "My location" may be kept only as a place the user names (privacy promise). */
	const unnamed = (p: Place) =>
		p.kind === 'coord' && !stored.savedPlaces.some((s) => s.place.id === p.id);
	const toName = $derived(ends.map(unnamed));

	function resultText(r: SaveResult, limit: number, ok: string): string {
		if (r.ok) return ok;
		return r.reason === 'full' ? m.saved_full({ count: limit }) : m.save_invalid();
	}

	/**
	 * Save From/To as a trip, then offer each stop or address end as a named place. An end that
	 * is the device location is stored only once the user names it and confirms (nameAndSave).
	 */
	function openSave() {
		if (!link) return;
		const { from, to } = link.req;
		naming = toName.some(Boolean);
		labels = naming ? ['', ''] : [from.name, to.name];
		placeNotes = ['', ''];
		tripNote = naming ? '' : resultText(saveTrip(from, to), LIMITS.savedTrips, m.trip_saved());
		saveOpen = true;
	}

	async function nameAndSave(e: SubmitEvent) {
		e.preventDefault();
		if (!link) return;
		const { from, to } = link.req;
		const named = ends.filter((_, i) => toName[i]);
		if (stored.savedPlaces.length + named.length > LIMITS.savedPlaces) {
			tripNote = m.saved_full({ count: LIMITS.savedPlaces });
			return;
		}
		for (const [i, place] of ends.entries()) {
			if (!toName[i]) continue;
			const r = savePlace(labels[i], place);
			if (!r.ok) {
				tripNote = resultText(r, LIMITS.savedPlaces, '');
				return;
			}
		}
		const r = saveTrip(from, to);
		tripNote = resultText(r, LIMITS.savedTrips, m.trip_saved());
		naming = false;
		labels = [from.name, to.name];
		await tick();
		tripNoteEl?.focus();
	}

	function saveEnd(e: SubmitEvent, i: number, place: Place) {
		e.preventDefault();
		placeNotes[i] = resultText(savePlace(labels[i], place), LIMITS.savedPlaces, m.place_saved());
	}

	// ---- header -------------------------------------------------------------------------------

	const summary = $derived.by(() => {
		if (!journey) return null;
		const dep = departure(journey);
		const arr = arrival(journey);
		const minutes = minutesBetween(dep, arr);
		return {
			dep,
			arr,
			days: dayOffset(dep, arr),
			minutes,
			date: dayOffset(new Date(now), dep) !== 0 ? formatDate(dep, currentLocale()) : '',
			spoken: m.journey_spoken({
				departure: formatTime(dep),
				arrival: formatTime(arr),
				duration: formatDuration(minutes),
				changes: m.changes_count({ count: journey.interchanges })
			})
		};
	});

	const updated = $derived.by(() => {
		const s = Math.max(0, Math.floor((now - updatedAt) / 1000));
		if (s < 5) return m.updated_just_now();
		if (s < 60) return m.updated_seconds_ago({ count: s });
		return m.updated_minutes_ago({ count: Math.floor(s / 60) });
	});
</script>

<svelte:head><title>{m.connection_title()} · {m.app_name()}</title></svelte:head>

{#if !link}
	<div class="page">
		<h1>{m.connection_title()}</h1>
		<p>{m.error_bad_link()}</p>
		<p><a class="btn btn-primary" href={resolve('/')}>{m.error_go_plan()}</a></p>
	</div>
{:else}
	{@const req = link.req}
	<div class="page">
		<!-- tripHash builds the app's own #/results route (hash routing): nothing to resolve. -->
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
		<a class="back" href={tripHash(req)}>
			<Icon name="back" size={18} mirror />
			{m.connection_back()}
		</a>

		<header class="head">
			<h1 class="route">
				<span class="sr-only">
					{m.results_route({ from: isolate(req.from.name), to: isolate(req.to.name) })}
				</span>
				<span class="route-visual" aria-hidden="true">
					<bdi lang="de">{req.from.name}</bdi>
					<span class="arrow"><Icon name="arrow" size={20} mirror /></span>
					<bdi lang="de">{req.to.name}</bdi>
				</span>
			</h1>
			{#if summary}
				<p class="summary">
					<span class="sr-only">{summary.date ? `${summary.date}. ` : ''}{summary.spoken}</span>
					<span class="summary-visual" aria-hidden="true">
						{#if summary.date}<span class="muted">{summary.date}</span>{/if}
						<span class="times">
							<Time date={summary.dep} />
							<Icon name="arrow" size={16} mirror />
							<Time date={summary.arr} />
							{#if summary.days > 0}<span class="day num">{dayMark(summary.days)}</span>{/if}
						</span>
						<span class="muted num">{formatDurationShort(summary.minutes)}</span>
						<span class="muted">{m.changes_count({ count: journey?.interchanges ?? 0 })}</span>
					</span>
				</p>
			{/if}
		</header>

		{#if phase === 'loading'}
			<Skeleton rows={3} label={m.loading()} />
		{:else if phase === 'failed'}
			<ErrorBox message={problem} onretry={() => void load(link)} />
		{:else if phase === 'gone'}
			<div class="card gone">
				<p>{m.connection_gone()}</p>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- tripHash: the app's own #/ route -->
				<a class="btn btn-primary" href={tripHash(req)}>{m.connection_back()}</a>
			</div>
		{:else if journey && route}
			<div class="updated">
				<div>
					<p class="muted">{updated}</p>
					<p role="status" class="problem">{refreshProblem}</p>
				</div>
				<button
					type="button"
					class="icon-btn"
					class:spinning={refreshing}
					aria-label={m.action_refresh()}
					title={m.action_refresh()}
					aria-disabled={refreshing}
					onclick={() => void refresh()}
				>
					<Icon name="refresh" />
				</button>
			</div>

			{#if missing}
				<div class="card gone" role="status">
					<p>{m.connection_gone()}</p>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- tripHash: the app's own #/ route -->
					<a class="btn" href={tripHash(req)}>{m.connection_back()}</a>
				</div>
			{/if}

			{#key currentLocale()}
				<MapView lines={route.lines} markers={route.markers} fit large />
			{/key}

			<StepTimeline {journey} />

			<div class="actions">
				<button type="button" class="btn" onclick={() => void share()}>
					<Icon name="link" size={18} />
					{canShare ? m.share() : m.copy_link()}
				</button>
				<button type="button" class="btn" onclick={openSave}>
					<Icon name="saved" size={18} />
					{m.trip_save()}
				</button>
			</div>
			<p role="status" class="share-note muted">{shareNote}</p>
		{/if}
	</div>

	<Sheet bind:open={saveOpen} title={m.trip_save()}>
		<p role="status" class="trip-note" tabindex="-1" bind:this={tripNoteEl}>{tripNote}</p>
		{#if naming}
			<form class="name-ends" onsubmit={nameAndSave}>
				{#each ends as place, i (i)}
					{#if toName[i]}
						<fieldset>
							<legend>{i === 0 ? m.place_from() : m.place_to()}</legend>
							<label for="{formId}-name-{i}">{m.save_name_place()}</label>
							<input
								id="{formId}-name-{i}"
								type="text"
								required
								maxlength="80"
								autocomplete="off"
								dir="auto"
								placeholder={m.save_name_place_example()}
								aria-describedby="{formId}-local"
								bind:value={labels[i]}
							/>
							<span class="muted place-name" lang="de" dir="auto">{place.name}</span>
						</fieldset>
					{/if}
				{/each}
				<p id="{formId}-local" class="muted">{m.save_place_on_device()}</p>
				<button
					type="submit"
					class="btn btn-primary"
					disabled={ends.some((_, i) => toName[i] && labels[i].trim() === '')}
				>
					{m.trip_save()}
				</button>
			</form>
		{:else if ends.some((p) => p.kind !== 'coord')}
			<h3>{m.connection_save_places()}</h3>
			{#each ends as place, i (i)}
				{#if place.kind !== 'coord'}
					<form class="save-place" onsubmit={(e) => saveEnd(e, i, place)}>
						<label for="{formId}-{i}">{i === 0 ? m.place_from() : m.place_to()}</label>
						<div class="row">
							<input
								id="{formId}-{i}"
								type="text"
								required
								maxlength="80"
								autocomplete="off"
								dir="auto"
								bind:value={labels[i]}
							/>
							<button type="submit" class="btn" disabled={labels[i].trim() === ''}>
								{m.place_save()}
							</button>
						</div>
						<p role="status" class="muted">{placeNotes[i]}</p>
					</form>
				{/if}
			{/each}
		{/if}
	</Sheet>
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		align-self: flex-start;
		gap: 0.375rem;
		min-block-size: var(--tap);
		font-weight: 600;
	}

	.head {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	.route-visual {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 0.5rem;
		font-size: 1.375rem;
	}

	.arrow {
		display: grid;
		color: var(--text-muted);
	}

	.summary-visual {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 0.75rem;
	}

	.times {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 1.1875rem;
		font-weight: 700;
	}

	.times :global(svg) {
		color: var(--text-muted);
	}

	.day {
		align-self: flex-start;
		font-size: 0.75rem;
		color: var(--tone-minor);
	}

	.updated {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-block: -0.5rem;
		font-size: 0.875rem;
	}

	.problem {
		color: var(--tone-major);
	}

	.spinning :global(svg) {
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.gone {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.share-note:empty,
	.trip-note:empty {
		display: none;
	}

	.trip-note {
		margin-block-end: 1rem;
		font-weight: 600;
	}

	h3 {
		margin-block-end: 0.5rem;
		font-size: 1rem;
	}

	.save-place {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin-block-end: 0.75rem;
	}

	.save-place label {
		font-weight: 600;
	}

	.trip-note:focus {
		outline: none;
	}

	.name-ends {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75rem;
	}

	fieldset {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		align-self: stretch;
		margin: 0;
		padding: 0;
		border: 0;
	}

	legend {
		margin-block-end: 0.25rem;
		font-weight: 600;
	}

	.place-name {
		font-size: 0.875rem;
	}

	.row {
		display: flex;
		gap: 0.5rem;
	}

	.row input,
	fieldset input {
		flex: 1;
		min-inline-size: 0;
		min-block-size: var(--tap);
		padding: 0 0.75rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
	}

	.row input:focus-visible,
	fieldset input:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
	}

	.row button:disabled,
	.name-ends button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	@media (prefers-reduced-motion: reduce) {
		.spinning :global(svg) {
			animation: none;
		}
	}
</style>
