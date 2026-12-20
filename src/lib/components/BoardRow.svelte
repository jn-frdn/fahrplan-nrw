<script lang="ts">
	import type { Departure } from '#lib/efa/board.ts';
	import { isShortPlatform } from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { rideHash } from '#lib/state/url.ts';
	import DelayBadge from './DelayBadge.svelte';
	import LineBadge from './LineBadge.svelte';
	import NoteBlock from './NoteBlock.svelte';
	import Time from './Time.svelte';

	/** One departure: time, delay, line, direction (German), platform; opens the ride view. */
	let { dep }: { dep: Departure } = $props();

	const platform = $derived(dep.platformName || dep.platform);
	const late = $derived(dep.live !== undefined && dep.live.getTime() !== dep.planned.getTime());
	const href = $derived(
		rideHash({
			lineId: dep.lineId,
			stopPointId: dep.stopPointId,
			tripCode: dep.tripCode,
			planned: dep.planned,
			line: dep.line,
			productClass: dep.productClass
		})
	);
</script>

<li class="row" class:cancelled={dep.cancelled}>
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- rideHash: the app's own #/ route -->
	<a {href}>
		<span class="when num">
			<Time date={dep.live ?? dep.planned} />
			{#if late && !dep.cancelled}<span class="was"><Time date={dep.planned} struck /></span>{/if}
		</span>
		<span class="what">
			<span class="top">
				<LineBadge line={dep.line} mode={dep.mode} productClass={dep.productClass} />
				<DelayBadge planned={dep.planned} live={dep.live} cancelled={dep.cancelled} />
			</span>
			<span class="dir" lang="de">{dep.direction}</span>
		</span>
		{#if platform}
			<span class="plat num">
				{#if isShortPlatform(platform)}{m.platform_short({ platform })}{:else}<bdi lang="de">
						{platform}
					</bdi>{/if}
			</span>
		{/if}
	</a>
	{#each dep.notes as note (note.id)}
		<NoteBlock {note} />
	{/each}
</li>

<style>
	.row {
		list-style: none;
		border-block-end: 1px solid var(--border);
	}

	a {
		display: grid;
		grid-template-columns: 4.5rem 1fr auto;
		gap: 0.75rem;
		align-items: center;
		min-block-size: 2.75rem;
		padding-block: 0.625rem;
		color: inherit;
		text-decoration: none;
	}

	.when {
		display: flex;
		flex-direction: column;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.was {
		font-size: 0.8125rem;
		font-weight: 400;
		color: var(--text-muted);
	}

	.what {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		min-inline-size: 0;
	}

	.top {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		flex-wrap: wrap;
	}

	.dir {
		overflow-wrap: anywhere;
	}

	.plat {
		color: var(--text-muted);
		font-size: 0.875rem;
		text-align: end;
		max-inline-size: 6rem;
	}

	.cancelled .dir,
	.cancelled .when {
		text-decoration: line-through;
		color: var(--text-muted);
	}

	a:focus-visible {
		outline-offset: 2px;
	}
</style>
