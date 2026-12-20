<script lang="ts">
	import { onMount } from 'svelte';
	import ErrorBox from '#lib/components/ErrorBox.svelte';
	import NoteBlock from '#lib/components/NoteBlock.svelte';
	import Skeleton from '#lib/components/Skeleton.svelte';
	import { alerts } from '#lib/efa/api.ts';
	import { filterAlerts, type Alert } from '#lib/efa/alerts.ts';
	import { EfaError } from '#lib/efa/client.ts';
	import { currentLocale } from '#lib/i18n/locale.ts';
	import { formatDate, formatTime } from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { stored } from '#lib/state/storage.svelte.ts';

	let all: Alert[] = $state.raw([]);
	let phase: 'loading' | 'ready' | 'failed' = $state('loading');
	let problem = $state('');
	let query = $state('');
	let ctrl: AbortController | null = null;

	// Fetched only when this page opens.
	async function load() {
		ctrl?.abort();
		const mine = new AbortController();
		ctrl = mine;
		phase = 'loading';
		try {
			all = await alerts(mine.signal);
			if (mine.signal.aborted) return;
			phase = 'ready';
		} catch (e) {
			if (mine.signal.aborted) return;
			problem = !navigator.onLine
				? m.error_offline()
				: e instanceof EfaError
					? m.error_no_answer()
					: m.error_generic();
			phase = 'failed';
		}
	}

	onMount(() => {
		void load();
		return () => ctrl?.abort();
	});

	const q = $derived(query.trim());
	const shown = $derived(
		q
			? filterAlerts(all, [], q)
			: stored.recentLines.length === 0
				? []
				: filterAlerts(all, $state.snapshot(stored.recentLines))
	);

	const stamp = (d: Date) => `${formatDate(d, currentLocale())} ${formatTime(d)}`;
	function validity(a: Alert): string {
		if (a.validFrom && a.validTo)
			return m.disruptions_valid({ from: stamp(a.validFrom), to: stamp(a.validTo) });
		if (a.validFrom) return m.disruptions_valid_from({ from: stamp(a.validFrom) });
		if (a.validTo) return m.disruptions_valid_until({ to: stamp(a.validTo) });
		return '';
	}
</script>

<svelte:head><title>{m.nav_disruptions()} · {m.app_name()}</title></svelte:head>

<div class="page">
	<h1>{m.nav_disruptions()}</h1>
	<p class="muted">{m.disruptions_intro()}</p>
	<div class="field">
		<label for="line-search">{m.disruptions_search()}</label>
		<input
			id="line-search"
			type="search"
			bind:value={query}
			placeholder={m.disruptions_search_placeholder()}
			autocomplete="off"
		/>
	</div>

	{#if phase === 'loading'}
		<p class="muted" role="status">{m.disruptions_loading()}</p>
		<Skeleton />
	{:else if phase === 'failed'}
		<ErrorBox message={problem} onretry={() => void load()} />
	{:else if shown.length === 0}
		<p class="card" role="status">
			{q
				? m.disruptions_no_match({ query: q })
				: stored.recentLines.length === 0
					? m.disruptions_no_lines()
					: m.disruptions_none()}
		</p>
	{:else}
		<ul class="alerts">
			{#each shown as a, i (a.id + ':' + i)}
				<li class="card">
					<NoteBlock note={{ id: a.id, title: a.title, html: a.html, url: a.url }} />
					{#if a.lines.length > 0}
						<p class="muted">{m.disruptions_lines({ lines: a.lines.join(', ') })}</p>
					{/if}
					{#if validity(a)}<p class="muted">{validity(a)}</p>{/if}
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

	.field {
		display: grid;
		gap: 0.375rem;
	}

	input {
		min-block-size: 2.75rem;
		padding-inline: 0.75rem;
		font: inherit;
	}

	.alerts {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.75rem;
	}
</style>
