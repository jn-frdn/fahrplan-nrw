<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ErrorBox from '#lib/components/ErrorBox.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import JourneyCard from '#lib/components/JourneyCard.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import { earlierTrips, laterTrips, refreshTrips, trips } from '#lib/efa/api.ts';
	import { EfaError } from '#lib/efa/client.ts';
	import { activeOptionKeys, DEFAULT_OPTIONS } from '#lib/efa/options.ts';
	import { dayOffset } from '#lib/efa/time.ts';
	import {
		departure,
		journeyKey,
		mergeJourneys,
		plannedDeparture,
		replaceShown
	} from '#lib/efa/trips.ts';
	import type { Journey, TripRequest } from '#lib/efa/types.ts';
	import { formatDate, formatTime, isolate, optionsSummary } from '#lib/i18n/format.ts';
	import { currentLocale } from '#lib/i18n/locale.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { autoRefresh } from '#lib/state/refresh.ts';
	import { connectionHash, hashQuery, parseTripHash, planHash, tripHash } from '#lib/state/url.ts';

	const REFRESH_MS = 60_000;

	// The trip comes from location.hash (see hashQuery); page.url only says when it changed.
	const query = $derived.by(() => {
		void page.url.href;
		return hashQuery(location.hash).toString();
	});
	const req = $derived(parseTripHash(new URLSearchParams(query)));

	let journeys: Journey[] = $state.raw([]);
	let phase: 'loading' | 'ready' | 'failed' = $state('loading');
	let problem = $state('');
	let paging: 'earlier' | 'later' | null = $state(null);
	/** What Earlier/Later found (or why not), announced next to the button that was used. */
	let note: { at: 'earlier' | 'later'; text: string; quiet: boolean } | null = $state(null);
	let refreshing = $state(false);
	let refreshProblem = $state('');
	let now = $state(Date.now());
	// When each shown card's times were fetched (journeyKey → ms). A refresh may not cover every
	// card (its request cap, a trip the planner no longer returns), so "Updated N ago" gives the
	// age of the oldest card, never "just now" for times that weren't renewed.
	const fetchedAt = new SvelteMap<string, number>();
	const updatedAt = $derived.by(() => {
		let oldest = Infinity;
		for (const j of journeys) oldest = Math.min(oldest, fetchedAt.get(journeyKey(j)) ?? 0);
		return oldest === Infinity ? 0 : oldest;
	});

	// Every request of one search shares this controller: a new search or leaving the page
	// aborts whatever is still running, and nothing from an old search is applied.
	let session: AbortController | null = null;
	let stopRefresh: (() => void) | null = null;

	function stop() {
		session?.abort();
		session = null;
		stopRefresh?.();
		stopRefresh = null;
	}

	$effect(() => {
		const r = req;
		if (r) untrack(() => void load(r));
		return stop;
	});

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 10_000);
		return () => clearInterval(timer);
	});

	/** Remember that these trips' times are fresh as of now. */
	function fetched(js: Journey[]) {
		now = Date.now();
		for (const j of js) fetchedAt.set(journeyKey(j), now);
	}

	/** Plain words for a failure; never the error's own text. */
	function problemText(e: unknown): string {
		if (!navigator.onLine) return m.error_offline();
		return e instanceof EfaError ? m.error_no_answer() : m.error_generic();
	}

	async function load(r: TripRequest) {
		stop();
		const ctrl = new AbortController();
		session = ctrl;
		phase = 'loading';
		journeys = [];
		fetchedAt.clear();
		note = null;
		paging = null;
		refreshing = false;
		refreshProblem = '';
		try {
			const found = await trips(r, ctrl.signal);
			if (ctrl.signal.aborted) return;
			fetched(found);
			// mergeJourneys also drops a trip the answer repeats (the list is keyed by journeyKey).
			journeys = mergeJourneys([], found);
			phase = 'ready';
			if (found.length > 0) stopRefresh = autoRefresh(() => void refresh(), REFRESH_MS);
		} catch (e) {
			if (ctrl.signal.aborted) return;
			problem = problemText(e);
			phase = 'failed';
		}
	}

	async function more(which: 'earlier' | 'later') {
		const r = req;
		const ctrl = session;
		if (!r || !ctrl || paging || phase !== 'ready') return;
		paging = which;
		note = null;
		try {
			const found =
				which === 'later'
					? await laterTrips(r, journeys, ctrl.signal)
					: await earlierTrips(r, journeys, ctrl.signal);
			if (ctrl.signal.aborted) return;
			fetched(found);
			const before = journeys.length;
			journeys = mergeJourneys(journeys, found);
			const added = journeys.length - before;
			const none = which === 'later' ? m.results_no_later() : m.results_no_earlier();
			note = {
				at: which,
				text: added > 0 ? m.results_added({ count: added }) : none,
				quiet: added > 0
			};
		} catch (e) {
			if (ctrl.signal.aborted) return;
			note = { at: which, text: problemText(e), quiet: false };
		} finally {
			if (!ctrl.signal.aborted) paging = null;
		}
	}

	/** New live times for the shown cards; paged cards stay, none move or appear. */
	async function refresh() {
		const r = req;
		const ctrl = session;
		if (!r || !ctrl || refreshing || paging || phase !== 'ready' || journeys.length === 0) return;
		refreshing = true;
		try {
			const fresh = await refreshTrips(r, journeys, ctrl.signal);
			if (ctrl.signal.aborted) return;
			fetched(fresh);
			journeys = replaceShown(journeys, fresh);
			refreshProblem = '';
		} catch (e) {
			if (ctrl.signal.aborted) return;
			// The shown times stay, and "Updated N ago" keeps saying how old they are.
			refreshProblem = problemText(e);
			now = Date.now();
		} finally {
			if (!ctrl.signal.aborted) refreshing = false;
		}
	}

	function withoutOptions() {
		if (!req) return;
		const options = { ...DEFAULT_OPTIONS, modes: { ...DEFAULT_OPTIONS.modes } };
		const hash = tripHash({ ...req, options });
		// tripHash builds the app's own #/results route (hash routing): nothing to resolve.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(hash);
	}

	/** The date of a card leaving on another Berlin day than the search (paged past midnight). */
	const dayCue = (r: TripRequest, j: Journey) =>
		dayOffset(r.when, departure(j)) !== 0 ? formatDate(departure(j), currentLocale()) : '';

	/** Details open at the trip's own departure, so they can be found again by a new search. */
	const cardHref = (r: TripRequest, j: Journey) =>
		connectionHash({ ...r, mode: 'dep', when: plannedDeparture(j) }, journeyKey(j));

	const hasOptions = $derived(req ? activeOptionKeys(req.options).length > 0 : false);
	const summary = $derived(req ? optionsSummary(req.options).join(' · ') : '');
	const whenText = $derived(
		req
			? (req.mode === 'arr' ? m.results_arrive_by : m.results_leave_at)({
					time: formatTime(req.when)
				})
			: ''
	);
	const dateText = $derived(
		req && dayOffset(new Date(now), req.when) !== 0 ? formatDate(req.when, currentLocale()) : ''
	);
	const updated = $derived.by(() => {
		const s = Math.max(0, Math.floor((now - updatedAt) / 1000));
		if (s < 5) return m.updated_just_now();
		if (s < 60) return m.updated_seconds_ago({ count: s });
		return m.updated_minutes_ago({ count: Math.floor(s / 60) });
	});
</script>

<svelte:head><title>{m.results_title()} · {m.app_name()}</title></svelte:head>

{#if !req}
	<div class="page">
		<h1>{m.results_title()}</h1>
		<p>{m.error_bad_link()}</p>
		<p><a class="btn btn-primary" href={resolve('/')}>{m.error_go_plan()}</a></p>
	</div>
{:else}
	<div class="page">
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
			<p class="when muted">
				{#if dateText}<span>{dateText}</span><span aria-hidden="true"> · </span>{/if}<span
					class="num"
				>
					{whenText}
				</span>
			</p>
			{#if summary}
				<p class="summary">
					<span class="sr-only">{m.options_summary_label()}:</span>
					<span class="summary-text">{summary}</span>
				</p>
			{/if}
			<!-- planHash builds the app's own #/ route (hash routing): nothing to resolve. -->
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a class="btn edit" href={planHash(req)}>
				<Icon name="edit" size={18} />
				{m.results_edit()}
			</a>
		</header>

		{#if phase === 'loading'}
			<Skeleton rows={4} label={m.loading_connections()} />
		{:else if phase === 'failed'}
			<ErrorBox message={problem} onretry={() => req && void load(req)} />
		{:else if journeys.length === 0}
			<div class="card empty">
				{#if hasOptions}
					<p>{m.results_none_options()}</p>
					<button type="button" class="btn btn-primary" onclick={withoutOptions}>
						{m.results_without_options()}
					</button>
				{:else}
					<p>{m.results_none()}</p>
					<p class="muted">{m.results_none_hint()}</p>
				{/if}
			</div>
		{:else}
			<div class="updated">
				<div>
					<p class="muted">{updated}</p>
					<!-- Polite, and said once: a repeated failure leaves the text as it is. -->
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

			<div class="list">
				<button
					type="button"
					class="btn more"
					aria-disabled={paging !== null}
					aria-busy={paging === 'earlier'}
					onclick={() => void more('earlier')}
				>
					{m.list_earlier()}
				</button>
				<p role="status" class="note" class:sr-only={note?.quiet}>
					{note?.at === 'earlier' ? note.text : ''}
				</p>

				<ol class="journeys" aria-label={m.results_title()}>
					{#each journeys as j (journeyKey(j))}
						<li><JourneyCard journey={j} href={cardHref(req, j)} day={dayCue(req, j)} /></li>
					{/each}
				</ol>

				<p role="status" class="note" class:sr-only={note?.quiet}>
					{note?.at === 'later' ? note.text : ''}
				</p>
				<button
					type="button"
					class="btn more"
					aria-disabled={paging !== null}
					aria-busy={paging === 'later'}
					onclick={() => void more('later')}
				>
					{m.list_later()}
				</button>
			</div>
		{/if}
	</div>
{/if}

<style>
	.head {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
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

	.summary {
		color: var(--text-muted);
		font-size: 0.9375rem;
	}

	.summary-text {
		display: inline-block;
	}

	.summary-text::first-letter {
		text-transform: uppercase;
	}

	.edit {
		margin-block-start: 0.375rem;
		padding-inline: 0.875rem 1rem;
	}

	.edit :global(svg) {
		color: var(--text-muted);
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

	.list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.more {
		align-self: center;
		min-inline-size: 9rem;
	}

	.more[aria-disabled='true'] {
		cursor: progress;
		opacity: 0.7;
	}

	/* An empty live region stays in place (so it is announced when filled) but takes no room. */
	.note:empty {
		margin-block-start: -0.75rem;
	}

	.note {
		text-align: center;
		color: var(--text-muted);
	}

	.journeys {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
		padding: 0;
		list-style: none;
	}

	.empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75rem;
	}
</style>
