<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { modeOfClass } from '#lib/efa/options.ts';
	import { dayOffset, minutesBetween } from '#lib/efa/time.ts';
	import { departure, steps, tightChanges } from '#lib/efa/trips.ts';
	import type { Journey, Leg, Stop } from '#lib/efa/types.ts';
	import {
		dayMark,
		formatDistance,
		formatDuration,
		formatTime,
		isolate,
		isShortPlatform
	} from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { stopHash } from '#lib/state/url.ts';
	import DelayBadge from './DelayBadge.svelte';
	import Icon from './Icon.svelte';
	import LineBadge from './LineBadge.svelte';
	import NoteBlock from './NoteBlock.svelte';
	import Time from './Time.svelte';

	/**
	 * The steps of one connection: rides (line, direction, from/to with platform, planned and
	 * live times, the stops passed on request, notes), walks, stay-on-board points and the time
	 * to change, flagged when live times make it too tight. Every stop links to its
	 * departures board. Times update in place when `journey` is refreshed.
	 */
	let { journey }: { journey: Journey } = $props();

	const id = $props.id();
	const list = $derived(steps(journey));
	const tight = $derived(new Set(tightChanges(journey)));
	const start = $derived(departure(journey));
	// Rides whose passed stops are shown (by step index: stable across refreshes).
	const open = new SvelteSet<number>();

	const moved = (planned: Date, live: Date | undefined) =>
		live !== undefined && formatTime(live) !== formatTime(planned);

	/** The next ride after ride `i` you change to (across one walk), unless you stay on board. */
	function changeAfter(i: number): { minutes: number; tight: boolean } | null {
		const leg = list[i];
		let k = i + 1;
		if (list[k]?.kind === 'walk') k++;
		const next = list[k];
		// A cancelled ride has no change to time: its own row says it is cancelled.
		if (next?.kind !== 'ride' || leg.cancelled || next.cancelled) return null;
		const arr = leg.to.arrLive ?? leg.to.arrPlanned;
		const dep = next.from.depLive ?? next.from.depPlanned;
		if (!arr || !dep) return null;
		return { minutes: Math.max(0, minutesBetween(arr, dep)), tight: tight.has(i) };
	}

	/** The ride after a stay-on-board point: what the vehicle continues as. */
	const continuesAs = (i: number): Leg | undefined => list[i + 1];

	const walkMinutes = (leg: Leg) =>
		leg.from.depPlanned && leg.to.arrPlanned
			? minutesBetween(leg.from.depPlanned, leg.to.arrPlanned)
			: 0;

	function toggle(i: number) {
		if (open.has(i)) open.delete(i);
		else open.add(i);
	}
</script>

{#snippet when(planned: Date | undefined, live: Date | undefined, cancelled: boolean)}
	{#if planned}
		<span class="when">
			{#if cancelled}
				<Time date={planned} struck />
			{:else if moved(planned, live)}
				<span class="live"><Time date={live as Date} /></span>
				<span class="was"><Time date={planned} struck /></span>
			{:else}
				<Time date={planned} />
			{/if}
			{#if dayOffset(start, live ?? planned) > 0}
				<span class="day num">{dayMark(dayOffset(start, live ?? planned))}</span>
			{/if}
		</span>
	{/if}
{/snippet}

{#snippet here(stop: Stop)}
	{#if stop.stopId}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- stopHash: the app's own #/ route -->
		<a class="here" href={stopHash(stop.stopId, stop.name)}>
			<Icon name="departures" size={18} />
			{m.departures_here()}<span class="sr-only">: <bdi lang="de">{stop.name}</bdi></span>
		</a>
	{/if}
{/snippet}

{#snippet end(stop: Stop, which: 'dep' | 'arr', cancelled: boolean)}
	{@const planned = which === 'dep' ? stop.depPlanned : stop.arrPlanned}
	{@const live = which === 'dep' ? stop.depLive : stop.arrLive}
	<div class="end">
		<span class="sr-only">
			{planned
				? (which === 'dep' ? m.leg_departs : m.leg_arrives)({
						time: formatTime(cancelled ? planned : (live ?? planned)),
						stop: isolate(stop.name)
					})
				: stop.name}
		</span>
		<span class="end-time" aria-hidden="true">{@render when(planned, live, cancelled)}</span>
		<div class="end-body">
			<span class="name" aria-hidden="true"><bdi lang="de">{stop.name}</bdi></span>
			<span class="facts">
				{#if stop.platform}
					{#if isShortPlatform(stop.platform)}
						<span class="platform num" aria-hidden="true">
							{m.platform_short({ platform: stop.platform })}
						</span>
						<span class="sr-only">{m.platform({ platform: isolate(stop.platform) })}</span>
					{:else}
						<span class="platform" lang="de"><bdi>{stop.platform}</bdi></span>
					{/if}
				{/if}
				{#if planned}<DelayBadge {planned} {live} {cancelled} />{/if}
			</span>
			{@render here(stop)}
		</div>
	</div>
{/snippet}

<ol class="timeline" aria-label={m.connection_steps()}>
	{#each list as leg, i (i)}
		{#if leg.kind === 'ride'}
			{@const passed = leg.stops.slice(1, -1)}
			{@const change = changeAfter(i)}
			<li class="step ride" data-mode={modeOfClass(leg.productClass)}>
				<div class="ride-head">
					<LineBadge line={leg.line} mode={leg.mode} productClass={leg.productClass} />
					<span class="towards">{m.leg_towards({ direction: isolate(leg.direction) })}</span>
				</div>
				{@render end(leg.from, 'dep', leg.cancelled)}
				{#if passed.length > 0}
					<button
						type="button"
						class="toggle"
						aria-expanded={open.has(i)}
						aria-controls="{id}-stops-{i}"
						onclick={() => toggle(i)}
					>
						<span class="chevron" class:up={open.has(i)}><Icon name="chevron" size={18} /></span>
						{open.has(i) ? m.leg_hide_stops() : m.leg_show_stops({ count: passed.length })}
					</button>
					<ol class="passed" id="{id}-stops-{i}" hidden={!open.has(i)}>
						{#each passed as stop, n (n)}
							{@const time = stop.depLive ?? stop.arrLive ?? stop.depPlanned ?? stop.arrPlanned}
							<li>
								<span class="passed-time" aria-hidden="true">
									{@render when(
										stop.depPlanned ?? stop.arrPlanned,
										stop.depLive ?? stop.arrLive,
										stop.cancelled
									)}
								</span>
								{#if time}<span class="sr-only">{formatTime(time)}</span>{/if}
								{#if stop.stopId}
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- stopHash: the app's own #/ route -->
									<a href={stopHash(stop.stopId, stop.name)}>
										<bdi lang="de">{stop.name}</bdi><span class="sr-only">
											: {m.departures_here()}
										</span>
									</a>
								{:else}
									<bdi lang="de">{stop.name}</bdi>
								{/if}
							</li>
						{/each}
					</ol>
				{/if}
				{@render end(leg.to, 'arr', leg.cancelled)}
				{#if leg.notes.length > 0}
					<div class="notes">
						{#each leg.notes as note (note.id)}<NoteBlock {note} />{/each}
					</div>
				{/if}
			</li>
			{#if leg.cancelled}
				<li class="step change tight">
					<Icon name="alert" size={20} />
					<span>{m.leg_cancelled_note()}</span>
				</li>
			{:else if change}
				<li class="step change" class:tight={change.tight}>
					{#if change.tight}
						<Icon name="alert" size={20} />
						<span>{m.change_tight()}</span>
					{:else}
						<span>{m.change_minutes({ count: change.minutes })}</span>
					{/if}
				</li>
			{/if}
		{:else if leg.kind === 'walk'}
			<li class="step walk">
				<Icon name="walk" size={20} />
				<span>
					{leg.walkMetres !== undefined
						? m.walk_step({
								duration: formatDuration(walkMinutes(leg)),
								distance: formatDistance(leg.walkMetres)
							})
						: m.walk_step_no_distance({ duration: formatDuration(walkMinutes(leg)) })}
				</span>
			</li>
		{:else if leg.kind === 'stay'}
			{@const next = continuesAs(i)}
			<li class="step stay">
				<Icon name="refresh" size={20} />
				<span class="stay-text">
					<strong>{m.stay_on_board()}</strong>
					{#if next}
						<span>
							{m.stay_on_board_detail({
								line: isolate(next.line),
								direction: isolate(next.direction)
							})}
						</span>
					{/if}
				</span>
			</li>
		{/if}
	{/each}
</ol>

<style>
	.timeline {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0;
		list-style: none;
	}

	.step {
		border-radius: var(--radius);
	}

	/* A ride: a card with a bar in the mode's colour along its start edge. */
	.ride {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
		padding: 0.875rem 1rem;
		border: 1px solid var(--border);
		border-inline-start: 0.3125rem solid var(--mode-other);
		background: var(--surface);
	}

	[data-mode='regional'] {
		border-inline-start-color: var(--mode-regional);
	}

	[data-mode='longDistance'] {
		border-inline-start-color: var(--mode-longDistance);
	}

	[data-mode='sbahn'] {
		border-inline-start-color: var(--mode-sbahn);
	}

	[data-mode='tram'] {
		border-inline-start-color: var(--mode-tram);
	}

	[data-mode='bus'] {
		border-inline-start-color: var(--mode-bus);
	}

	[data-mode='onDemand'] {
		border-inline-start-color: var(--mode-onDemand);
	}

	.ride-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-weight: 600;
	}

	.end {
		display: grid;
		grid-template-columns: 3.25rem minmax(0, 1fr);
		column-gap: 0.75rem;
		align-items: start;
	}

	.end-time {
		font-size: 1.0625rem;
		font-weight: 700;
		line-height: 1.4;
	}

	.when {
		display: inline-flex;
		flex-direction: column;
	}

	.was {
		font-size: 0.8125rem;
		line-height: 1.3;
	}

	.day {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--tone-minor);
	}

	.end-body {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.25rem;
		min-inline-size: 0;
	}

	.name {
		font-weight: 600;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}

	.facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.875rem;
		color: var(--text-muted);
	}

	.here {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		min-block-size: var(--tap);
		font-size: 0.875rem;
		font-weight: 600;
	}

	.toggle {
		display: inline-flex;
		align-items: center;
		align-self: flex-start;
		gap: 0.375rem;
		min-block-size: var(--tap);
		margin-inline-start: 4rem;
		padding: 0 0.25rem;
		border: 0;
		background: none;
		color: var(--accent);
		font: inherit;
		font-size: 0.9375rem;
		font-weight: 600;
		cursor: pointer;
	}

	.chevron {
		display: grid;
		transition: transform 0.2s var(--ease);
	}

	.chevron.up {
		transform: rotate(180deg);
	}

	.passed {
		display: flex;
		flex-direction: column;
		margin-inline-start: 1.5rem;
		padding-inline-start: 1.25rem;
		border-inline-start: 2px dotted var(--border-strong);
		list-style: none;
	}

	.passed[hidden] {
		display: none;
	}

	.passed li {
		display: grid;
		grid-template-columns: 3.25rem minmax(0, 1fr);
		column-gap: 0.5rem;
		align-items: center;
		min-block-size: var(--tap);
		font-size: 0.9375rem;
	}

	.passed a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap);
		color: var(--text);
		text-decoration-color: var(--border-strong);
	}

	.passed-time {
		color: var(--text-muted);
	}

	.notes {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.walk,
	.stay,
	.change {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		padding: 0.5rem 1rem;
		color: var(--text-muted);
	}

	.stay {
		border: 1px dashed var(--border-strong);
		color: var(--text);
	}

	.stay-text {
		display: flex;
		flex-direction: column;
	}

	.change.tight {
		background: var(--tone-major-bg);
		color: var(--tone-major);
		font-weight: 600;
	}

	@media (prefers-reduced-motion: reduce) {
		.chevron {
			transition: none;
		}
	}
</style>
