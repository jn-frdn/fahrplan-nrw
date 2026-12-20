<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import LanguagePicker from '#lib/components/LanguagePicker.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import {
		clearAll,
		exportJson,
		importJson,
		movePlace,
		moveStop,
		moveTrip,
		removePlace,
		removeRecent,
		removeStop,
		removeTrip,
		renamePlace,
		savePlace,
		storageStatus,
		stored,
		LIMITS
	} from '#lib/state/storage.svelte.ts';
	import { stopHash, tripHash } from '#lib/state/url.ts';
	import type { Place } from '#lib/efa/types.ts';

	let editing: { kind: 'place' | 'recent'; i: number } | null = $state(null);
	let draft = $state('');
	let note = $state('');
	let fileInput: HTMLInputElement | undefined = $state();

	function startEdit(kind: 'place' | 'recent', i: number) {
		editing = { kind, i };
		draft = kind === 'place' ? stored.savedPlaces[i].label : stored.recentPlaces[i].name;
		note = '';
	}

	function commit() {
		if (!editing) return;
		const { kind, i } = editing;
		if (kind === 'place') {
			if (!renamePlace(i, draft)) return void (note = m.save_invalid());
		} else {
			const r = savePlace(draft, stored.recentPlaces[i]);
			if (!r.ok) {
				return void (note =
					r.reason === 'full' ? m.saved_full({ count: LIMITS.savedPlaces }) : m.save_invalid());
			}
		}
		editing = null;
		note = '';
	}

	function confirmDelete(name: string, remove: () => void) {
		if (confirm(m.saved_delete_confirm({ name }))) remove();
	}

	const tripLink = (from: Place, to: Place) =>
		tripHash({
			from,
			to,
			when: new Date(),
			mode: 'dep',
			options: $state.snapshot(stored.options)
		});

	function download() {
		const url = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' }));
		const a = document.createElement('a');
		a.href = url;
		a.download = 'fahrplan-backup.json';
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	async function onImport(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		let raw: string;
		try {
			raw = await file.text();
		} catch {
			return void (note = m.import_unreadable());
		}
		if (!confirm(m.import_confirm())) return;
		const r = importJson(raw);
		note = r.ok
			? m.import_done()
			: r.reason === 'version'
				? m.import_version()
				: m.import_invalid();
	}

	function wipe() {
		if (!confirm(m.delete_confirm())) return;
		clearAll();
		editing = null;
		note = m.delete_done();
	}
</script>

<svelte:head><title>{m.nav_saved()} · {m.app_name()}</title></svelte:head>

{#snippet controls(
	i: number,
	len: number,
	name: string,
	move: (a: number, b: number) => void,
	remove: () => void,
	extra?: () => void,
	extraLabel?: string
)}
	{#if extra && extraLabel}
		<button type="button" class="icon-btn" aria-label="{extraLabel}: {name}" onclick={extra}>
			<Icon name="edit" />
		</button>
	{/if}
	<button
		type="button"
		class="icon-btn"
		aria-label="{m.action_move_up()}: {name}"
		disabled={i === 0}
		onclick={() => move(i, i - 1)}
	>
		<span class="up"><Icon name="chevron" /></span>
	</button>
	<button
		type="button"
		class="icon-btn"
		aria-label="{m.action_move_down()}: {name}"
		disabled={i === len - 1}
		onclick={() => move(i, i + 1)}
	>
		<Icon name="chevron" />
	</button>
	<button
		type="button"
		class="icon-btn"
		aria-label="{m.action_delete()}: {name}"
		onclick={() => confirmDelete(name, remove)}
	>
		<Icon name="trash" />
	</button>
{/snippet}

{#snippet editor()}
	<form
		class="edit"
		onsubmit={(e) => {
			e.preventDefault();
			commit();
		}}
	>
		<label>
			{m.saved_name()}
			<input bind:value={draft} maxlength="100" required />
		</label>
		<button type="submit" class="btn">{m.action_save()}</button>
		<button type="button" class="btn" onclick={() => (editing = null)}>{m.action_cancel()}</button>
	</form>
{/snippet}

<div class="page">
	<h1>{m.nav_saved()}</h1>
	{#if !storageStatus.works}<p class="card" role="alert">{m.storage_unavailable()}</p>{/if}
	<p role="status" class="muted">{note}</p>

	<section aria-labelledby="h-places">
		<h2 id="h-places">{m.saved_places()}</h2>
		{#if stored.savedPlaces.length === 0}
			<p class="muted">{m.saved_empty_places()}</p>
		{:else}
			<ul class="rows">
				{#each stored.savedPlaces as p, i (i)}
					<li>
						{#if editing?.kind === 'place' && editing.i === i}
							{@render editor()}
						{:else}
							<span class="label">
								<strong>{p.label}</strong> <small lang="de">{p.place.name}</small>
							</span>
							{@render controls(
								i,
								stored.savedPlaces.length,
								p.label,
								movePlace,
								() => removePlace(i),
								() => startEdit('place', i),
								m.action_rename()
							)}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section aria-labelledby="h-recent">
		<h2 id="h-recent">{m.saved_recent()}</h2>
		{#if stored.recentPlaces.length === 0}
			<p class="muted">{m.saved_empty_recent()}</p>
		{:else}
			<ul class="rows">
				{#each stored.recentPlaces as p, i (i)}
					<li>
						{#if editing?.kind === 'recent' && editing.i === i}
							{@render editor()}
						{:else}
							<span class="label" lang="de">{p.name}</span>
							<button
								type="button"
								class="icon-btn"
								aria-label="{m.action_save()}: {p.name}"
								onclick={() => startEdit('recent', i)}
							>
								<Icon name="saved" />
							</button>
							<button
								type="button"
								class="icon-btn"
								aria-label="{m.action_remove()}: {p.name}"
								onclick={() => removeRecent(i)}
							>
								<Icon name="trash" />
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section aria-labelledby="h-stops">
		<h2 id="h-stops">{m.saved_stops()}</h2>
		{#if stored.savedStops.length === 0}
			<p class="muted">{m.saved_empty_stops()}</p>
		{:else}
			<ul class="rows">
				{#each stored.savedStops as s, i (i)}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- stopHash: the app's own #/ route -->
						<a class="label" href={stopHash(s.id, s.name)} lang="de">{s.name}</a>
						{@render controls(i, stored.savedStops.length, s.name, moveStop, () => removeStop(i))}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section aria-labelledby="h-trips">
		<h2 id="h-trips">{m.saved_trips()}</h2>
		{#if stored.savedTrips.length === 0}
			<p class="muted">{m.saved_empty_trips()}</p>
		{:else}
			<ul class="rows">
				{#each stored.savedTrips as t, i (i)}
					{@const name = `${t.from.name} → ${t.to.name}`}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- tripHash: the app's own #/ route -->
						<a class="label" href={tripLink(t.from, t.to)} lang="de" dir="auto">{name}</a>
						{@render controls(i, stored.savedTrips.length, name, moveTrip, () => removeTrip(i))}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section aria-labelledby="h-settings">
		<h2 id="h-settings">{m.saved_settings()}</h2>
		<LanguagePicker />
		<p><a class="link" href="#/disruptions">{m.nav_disruptions()}</a></p>
		<p><a class="link" href="#/about">{m.nav_about()}</a></p>

		<h3>{m.saved_backup()}</h3>
		<p class="muted">{m.saved_export_hint()}</p>
		<button type="button" class="btn" onclick={download}>{m.saved_export()}</button>
		<p class="muted">{m.saved_import_hint()}</p>
		<input
			bind:this={fileInput}
			type="file"
			accept="application/json,.json"
			class="sr-only"
			tabindex="-1"
			data-testid="import-file"
			aria-label={m.saved_import()}
			onchange={onImport}
		/>
		<button type="button" class="btn" onclick={() => fileInput?.click()}>{m.saved_import()}</button>

		<h3>{m.delete_heading()}</h3>
		<p class="muted">{m.delete_text()}</p>
		<button type="button" class="btn" onclick={wipe}>{m.delete_button()}</button>
	</section>
</div>

<style>
	.muted {
		color: var(--text-muted);
		margin: 0;
	}

	section {
		display: grid;
		gap: 0.5rem;
	}

	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.rows li {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		min-block-size: 2.75rem;
	}

	.label {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: anywhere;
		color: inherit;
		display: flex;
		flex-direction: column;
	}

	.edit {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.5rem;
		inline-size: 100%;
	}

	.edit label {
		flex: 1;
		display: grid;
		gap: 0.25rem;
	}

	.edit input {
		min-block-size: 2.75rem;
		padding-inline: 0.75rem;
		font: inherit;
	}

	.up {
		display: inline-flex;
		transform: rotate(180deg);
	}

	.link {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
	}
</style>
