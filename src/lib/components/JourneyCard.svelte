<script lang="ts">
	import { dayOffset, minutesBetween } from '#lib/efa/time.ts';
	import { arrival, departure, steps, tightChanges } from '#lib/efa/trips.ts';
	import type { Journey } from '#lib/efa/types.ts';
	import {
		dayMark,
		delayText,
		formatDuration,
		formatDurationShort,
		formatTime,
		isolate,
		isShortPlatform
	} from '#lib/i18n/format.ts';
	import { currentLocale } from '#lib/i18n/locale.ts';
	import { m } from '#lib/paraglide/messages.js';
	import DelayBadge from './DelayBadge.svelte';
	import Icon from './Icon.svelte';
	import LineBadge from './LineBadge.svelte';
	import Time from './Time.svelte';

	/**
	 * One connection in the results list: the whole card is one link to its details. day: the
	 * departure date, given when it isn't the search's day (e.g. after paging past midnight).
	 */
	let { journey, href, day = '' }: { journey: Journey; href: string; day?: string } = $props();

	const list = $derived(steps(journey));
	const rides = $derived(list.filter((l) => l.kind === 'ride'));
	const firstLeg = $derived(journey.legs[0]);
	const lastLeg = $derived(journey.legs[journey.legs.length - 1]);
	// The delay badge, platform and stop are where the first ride starts (a walk to it has no
	// platform); a walk-only trip shows where the walk starts.
	const firstRide = $derived(rides[0] ?? firstLeg);

	const depPlanned = $derived(firstLeg.from.depPlanned as Date);
	const arrPlanned = $derived(lastLeg.to.arrPlanned as Date);
	const depLive = $derived(firstLeg.from.depLive);
	const arrLive = $derived(lastLeg.to.arrLive);
	const moved = (planned: Date, live: Date | undefined) =>
		live !== undefined && formatTime(live) !== formatTime(planned);

	const cancelled = $derived(journey.legs.some((l) => l.cancelled));
	const minutes = $derived(minutesBetween(departure(journey), arrival(journey)));
	const days = $derived(dayOffset(departure(journey), arrival(journey)));
	const tight = $derived(!cancelled && tightChanges(journey).length > 0);
	const hasNotes = $derived(journey.legs.some((l) => l.notes.length > 0));
	const delay = $derived(
		delayText(firstRide.from.depPlanned ?? depPlanned, firstRide.from.depLive, cancelled)
	);

	const platform = $derived(rides[0]?.from.platform ?? '');
	const shortPlatform = $derived(isShortPlatform(platform));

	const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase(currentLocale()) + s.slice(1);

	/** The link's name: times, duration, changes, lines, platform and status in one go. */
	const label = $derived(
		[
			day,
			m.journey_spoken({
				departure: formatTime(departure(journey)),
				arrival: formatTime(arrival(journey)),
				duration: formatDuration(minutes),
				changes: m.changes_count({ count: journey.interchanges })
			}),
			days > 0 ? m.time_day_offset({ count: days }) : '',
			rides.length ? m.journey_lines({ lines: rides.map((r) => isolate(r.line)).join(', ') }) : '',
			platform ? m.platform({ platform: isolate(platform) }) : '',
			delay.spoken,
			tight ? m.change_tight() : '',
			hasNotes ? m.results_has_notes() : ''
		]
			.filter(Boolean)
			.map((part) => capitalise(part.replace(/[.\s]+$/, '')))
			.join('. ')
	);
</script>

<!-- The name comes from the sr-only summary; the visual layout is hidden from screen readers. -->
<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- href: connectionHash, the app's own #/ route -->
<a class="journey" class:cancelled {href}>
	<span class="sr-only">{label}</span>
	<span class="visual" aria-hidden="true">
		{#if day}<span class="date">{day}</span>{/if}
		<span class="top">
			<span class="times">
				<span class="time-col">
					{#if cancelled}
						<Time date={depPlanned} struck />
					{:else if moved(depPlanned, depLive)}
						<Time date={depLive as Date} />
						<span class="was"><Time date={depPlanned} struck /></span>
					{:else}
						<Time date={depPlanned} />
					{/if}
				</span>
				<span class="arrow"><Icon name="arrow" size={18} mirror /></span>
				<span class="time-col">
					<span class="arr">
						{#if cancelled}
							<Time date={arrPlanned} struck />
						{:else}
							<Time date={moved(arrPlanned, arrLive) ? (arrLive as Date) : arrPlanned} />
						{/if}
						{#if days > 0}<span class="day num">{dayMark(days)}</span>{/if}
					</span>
					{#if !cancelled && moved(arrPlanned, arrLive)}
						<span class="was"><Time date={arrPlanned} struck /></span>
					{/if}
				</span>
			</span>
			<span class="meta">
				<span class="num">{formatDurationShort(minutes)}</span>
				<span class="changes">{m.changes_count({ count: journey.interchanges })}</span>
			</span>
		</span>

		<span class="middle">
			<span class="legs">
				{#each list as leg, i (i)}
					{#if leg.kind === 'walk'}
						<span class="walk"><Icon name="walk" size={18} /></span>
					{:else if leg.kind === 'ride'}
						<LineBadge line={leg.line} mode={leg.mode} productClass={leg.productClass} />
					{/if}
				{/each}
			</span>
			<span class="status">
				{#if hasNotes}<span class="notes"><Icon name="disruptions" size={20} /></span>{/if}
				<DelayBadge
					planned={firstRide.from.depPlanned ?? depPlanned}
					live={firstRide.from.depLive}
					{cancelled}
				/>
			</span>
		</span>

		{#if platform || firstRide.from.name}
			<span class="where">
				{#if platform}
					<span class="num" lang={shortPlatform ? undefined : 'de'}>
						{#if shortPlatform}{m.platform_short({ platform })}{:else}<bdi>{platform}</bdi>{/if}
					</span>
				{/if}
				{#if platform && firstRide.from.name}<span aria-hidden="true">·</span>{/if}
				{#if firstRide.from.name}<bdi lang="de">{firstRide.from.name}</bdi>{/if}
			</span>
		{/if}

		{#if tight}
			<span class="tight"><Icon name="alert" size={18} />{m.results_tight_change()}</span>
		{/if}
	</span>
</a>

<style>
	.journey {
		display: block;
		padding: 0.875rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text);
		text-decoration: none;
		transition: border-color 0.15s var(--ease);
	}

	.journey:hover {
		border-color: var(--border-strong);
	}

	.visual {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.date {
		font-size: 0.875rem;
		font-weight: 650;
		color: var(--accent);
	}

	.top,
	.middle {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.middle {
		align-items: center;
	}

	.times {
		display: flex;
		flex-shrink: 0;
		align-items: flex-start;
		gap: 0.375rem;
		font-size: 1.3125rem;
		font-weight: 700;
		line-height: 1.2;
	}

	.time-col {
		display: flex;
		flex-direction: column;
	}

	.arr {
		display: inline-flex;
		align-items: baseline;
		gap: 0.125rem;
	}

	.was {
		font-size: 0.875rem;
		line-height: 1.3;
	}

	/* Level with the big times, also when a struck planned time sits below them. */
	.arrow {
		display: grid;
		place-items: center;
		block-size: 1.2em;
		color: var(--text-muted);
	}

	.day {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--tone-minor);
		align-self: flex-start;
	}

	/* May wrap (long duration words in some languages); never pushes out of the card. */
	.meta {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		min-inline-size: 0;
		overflow-wrap: anywhere;
		font-weight: 600;
		line-height: 1.3;
		text-align: end;
	}

	.changes {
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--text-muted);
	}

	.legs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.375rem;
		min-inline-size: 0;
	}

	.walk {
		display: grid;
		color: var(--text-muted);
	}

	.status {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		flex-shrink: 0;
	}

	.notes {
		display: grid;
		color: var(--tone-minor);
	}

	.where {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		font-size: 0.875rem;
		color: var(--text-muted);
	}

	.tight {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--tone-major);
	}

	.cancelled .times {
		color: var(--text-muted);
	}
</style>
