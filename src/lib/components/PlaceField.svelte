<script lang="ts">
	import { untrack } from 'svelte';
	import { searchPlaces } from '#lib/efa/api.ts';
	import { coordPlace } from '#lib/efa/places.ts';
	import type { Place } from '#lib/efa/types.ts';
	import { isolate } from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { locate } from '#lib/state/geo.ts';
	import { addRecent, stored } from '#lib/state/storage.svelte.ts';
	import Icon from './Icon.svelte';

	/**
	 * A place search field (combobox with a listbox popup): suggestions while typing, saved and
	 * recent places when empty, and 📍 for the device location (asked only on tap).
	 * onclear: the user edited or cleared the text, so the picked place no longer applies.
	 */
	let {
		label,
		value,
		near = undefined,
		onpick,
		onclear = undefined
	}: {
		label: string;
		value: Place | null;
		near?: { lat: number; lon: number };
		onpick: (p: Place) => void;
		onclear?: () => void;
	} = $props();

	const DEBOUNCE_MS = 250;
	const MIN_CHARS = 2;

	const id = $props.id();
	const inputId = `${id}-input`;
	const listId = `${id}-list`;
	const optionId = (i: number) => `${id}-opt-${i}`;

	let root: HTMLDivElement;
	let query = $state(untrack(() => value?.name ?? ''));
	let results: Place[] = $state([]);
	let status: 'idle' | 'searching' | 'done' | 'error' = $state('idle');
	let open = $state(false);
	let active = $state(-1);
	let locating = $state(false);
	let geoError: 'denied' | 'unavailable' | 'timeout' | null = $state(null);

	// Not reactive: request bookkeeping. `seq` grows with every keystroke; an answer is used only
	// if no newer search started meanwhile (the abort alone would race with a late answer).
	let seq = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | null = null;
	let shown: Place | null = untrack(() => value);

	// Follow the place from outside (swap, chip on the page). If it is cleared, empty the text
	// only when it still shows the old place, not when the user is typing.
	$effect.pre(() => {
		const v = value;
		untrack(() => {
			if (v === shown) return;
			if (v) query = v.name;
			else if (shown && query === shown.name) query = '';
			shown = v;
		});
	});

	$effect(() => () => cancel());

	const typed = $derived(query.trim());
	const searching = $derived(typed.length >= MIN_CHARS);

	type Item = { place: Place; text: string; remember: boolean };
	const savedItems: Item[] = $derived(
		stored.savedPlaces.map((s) => ({ place: s.place, text: s.label, remember: false }))
	);
	const recentItems: Item[] = $derived(
		stored.recentPlaces.map((p) => ({ place: p, text: p.name, remember: true }))
	);
	const items: Item[] = $derived(
		searching
			? results.map((p) => ({ place: p, text: p.name, remember: true }))
			: typed === ''
				? [...savedItems, ...recentItems]
				: []
	);
	const expanded = $derived(open && items.length > 0);

	const statusText = $derived.by(() => {
		if (locating) return m.geo_locating();
		if (!searching) return '';
		if (status === 'searching') return m.place_searching();
		if (status === 'error') return m.error_no_answer();
		if (status === 'done' && results.length === 0) {
			return m.place_nothing_found({ query: isolate(typed) });
		}
		return '';
	});

	const geoText = $derived(
		geoError === 'denied'
			? m.geo_denied()
			: geoError === 'timeout'
				? m.geo_timeout()
				: geoError === 'unavailable'
					? m.geo_unavailable()
					: ''
	);

	const KIND_LABEL: Record<Place['kind'], () => string> = {
		stop: m.place_kind_stop,
		address: m.place_kind_address,
		poi: m.place_kind_poi,
		street: m.place_kind_street,
		coord: m.place_kind_coord,
		other: m.place_kind_other
	};

	function cancel() {
		seq++;
		clearTimeout(timer);
		controller?.abort();
		controller = null;
	}

	function search(text: string) {
		cancel();
		active = -1;
		const q = text.trim();
		if (q.length < MIN_CHARS) {
			results = [];
			status = 'idle';
			return;
		}
		status = 'searching';
		const mine = seq;
		timer = setTimeout(() => void run(q, mine), DEBOUNCE_MS);
	}

	async function run(q: string, mine: number) {
		const ctrl = new AbortController();
		controller = ctrl;
		try {
			const found = await searchPlaces(q, near, ctrl.signal);
			if (mine !== seq) return;
			results = found;
			status = 'done';
			active = -1;
		} catch {
			if (mine !== seq) return; // superseded or aborted: a newer search owns the list
			results = [];
			status = 'error';
		}
	}

	function oninput(e: Event & { currentTarget: HTMLInputElement }) {
		query = e.currentTarget.value;
		geoError = null;
		open = true;
		if (shown) {
			shown = null;
			onclear?.();
		}
		search(query);
	}

	function pick(item: Item) {
		cancel();
		query = item.place.name;
		shown = item.place;
		results = [];
		status = 'idle';
		open = false;
		active = -1;
		geoError = null;
		if (item.remember) addRecent(item.place);
		onpick(item.place);
	}

	function clear() {
		cancel();
		query = '';
		results = [];
		status = 'idle';
		geoError = null;
		active = -1;
		if (shown) {
			shown = null;
			onclear?.();
		}
		root.querySelector('input')?.focus();
		open = true;
	}

	async function useLocation() {
		cancel();
		const mine = seq;
		geoError = null;
		open = false;
		locating = true;
		const r = await locate();
		locating = false;
		// The user typed or picked something meanwhile, or the field is gone: that wins.
		if (mine !== seq) return;
		if ('error' in r) {
			geoError = r.error;
			return;
		}
		pick({ place: coordPlace(r.lat, r.lon, m.place_my_location()), text: '', remember: false });
	}

	function onkeydown(e: KeyboardEvent) {
		const n = items.length;
		switch (e.key) {
			case 'ArrowDown':
				e.preventDefault();
				if (!expanded) open = true;
				else if (n) active = (active + 1) % n;
				break;
			case 'ArrowUp':
				e.preventDefault();
				if (!expanded) open = true;
				else if (n) active = active <= 0 ? n - 1 : active - 1;
				break;
			case 'Enter':
				if (expanded && active >= 0 && active < n) {
					e.preventDefault();
					pick(items[active]);
				}
				break;
			case 'Escape':
				if (expanded) {
					e.preventDefault();
					open = false;
					active = -1;
				}
				break;
		}
	}

	function onfocusout(e: FocusEvent) {
		if (!root.contains(e.relatedTarget as Node | null)) {
			open = false;
			active = -1;
		}
	}

	// Keep the active option in view while moving with the arrow keys.
	$effect(() => {
		if (active >= 0)
			document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
	});
</script>

{#snippet option(item: Item, i: number, chip: boolean)}
	<!-- Options are picked with the mouse/touch here and with the keyboard on the input (combobox pattern). -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		role="option"
		id={optionId(i)}
		tabindex="-1"
		class={chip ? 'chip' : 'suggestion'}
		aria-selected={i === active}
		onmousedown={(e) => e.preventDefault()}
		onclick={() => pick(item)}
	>
		{#if chip}
			<Icon name={item.remember ? 'recent' : 'saved'} size={18} />
			<bdi>{item.text}</bdi>
		{:else}
			<span class="kind-icon"><Icon name={item.place.kind} size={20} /></span>
			<span class="text">
				<span class="name" lang="de" dir="auto">{item.text}</span>
				<span class="kind">{KIND_LABEL[item.place.kind]()}</span>
			</span>
		{/if}
	</div>
{/snippet}

<div class="field" bind:this={root} {onfocusout}>
	<label for={inputId}>{label}</label>
	<div class="anchor">
		<div class="control" class:expanded>
			<input
				id={inputId}
				type="text"
				role="combobox"
				aria-expanded={expanded}
				aria-controls={listId}
				aria-autocomplete="list"
				aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				enterkeyhint="search"
				placeholder={m.place_placeholder()}
				value={query}
				{oninput}
				{onkeydown}
				onfocus={() => (open = true)}
				onclick={() => (open = true)}
			/>
			{#if query}
				<button type="button" class="icon-btn" aria-label={m.place_clear()} onclick={clear}>
					<Icon name="close" size={20} />
				</button>
			{/if}
			<button
				type="button"
				class="icon-btn locate"
				aria-label={m.place_use_location()}
				disabled={locating}
				onclick={useLocation}
			>
				<Icon name="locate" />
			</button>
		</div>

		<div
			id={listId}
			role="listbox"
			class="popup"
			aria-label={m.place_suggestions()}
			hidden={!expanded}
		>
			{#if searching}
				{#each items as item, i (item.place.id)}
					{@render option(item, i, false)}
				{/each}
			{:else}
				{#if savedItems.length}
					<div role="group" class="group" aria-label={m.chips_saved()}>
						<div class="group-label" aria-hidden="true">{m.chips_saved()}</div>
						<div class="chips">
							{#each savedItems as item, i (i)}
								{@render option(item, i, true)}
							{/each}
						</div>
					</div>
				{/if}
				{#if recentItems.length}
					<div role="group" class="group" aria-label={m.chips_recent()}>
						<div class="group-label" aria-hidden="true">{m.chips_recent()}</div>
						<div class="chips">
							{#each recentItems as item, i (item.place.id)}
								{@render option(item, savedItems.length + i, true)}
							{/each}
						</div>
					</div>
				{/if}
			{/if}
		</div>
	</div>

	<p class="status" role="status">{statusText}</p>
	{#if geoText}
		<p class="geo-error" role="alert">{geoText}</p>
	{/if}
</div>

<style>
	.field {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	.anchor {
		position: relative;
	}

	label {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.control {
		display: flex;
		align-items: center;
		gap: 0.125rem;
		padding-inline: 0.875rem 0.25rem;
		min-block-size: 3.25rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
		background: var(--surface);
		transition:
			border-color 0.15s var(--ease),
			box-shadow 0.15s var(--ease);
	}

	.control:focus-within {
		border-color: var(--focus);
		box-shadow: 0 0 0 1px var(--focus);
	}

	input {
		flex: 1;
		min-inline-size: 0;
		min-block-size: var(--tap);
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 1.0625rem;
		text-overflow: ellipsis;
	}

	input:focus-visible {
		outline: none; /* the whole control shows the focus */
	}

	input::placeholder {
		color: var(--text-muted);
		opacity: 1;
	}

	.locate {
		color: var(--accent);
	}

	.popup {
		position: absolute;
		z-index: 30;
		inset-inline: 0;
		inset-block-start: calc(100% + 0.25rem);
		max-block-size: min(60vh, 26rem);
		overflow: auto;
		padding: 0.375rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow);
	}

	.popup[hidden] {
		display: none;
	}

	.suggestion {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-block-size: 3.25rem;
		padding: 0.375rem 0.625rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
	}

	.suggestion:hover,
	.chip:hover {
		background: var(--surface-2);
	}

	.suggestion[aria-selected='true'],
	.chip[aria-selected='true'] {
		background: var(--accent-soft);
		box-shadow: inset 0 0 0 2px var(--focus);
	}

	.kind-icon {
		flex-shrink: 0;
		display: grid;
		place-items: center;
		inline-size: 2.25rem;
		block-size: 2.25rem;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--text-muted);
	}

	.text {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
	}

	.name {
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.kind {
		font-size: 0.8125rem;
		color: var(--text-muted);
	}

	.group + .group {
		margin-block-start: 0.375rem;
	}

	.group-label {
		padding: 0.25rem 0.5rem;
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		padding: 0.125rem 0.25rem 0.25rem;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		max-inline-size: 100%;
		min-block-size: var(--tap);
		padding-inline: 0.75rem 0.875rem;
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		cursor: pointer;
		font-weight: 550;
	}

	.chip :global(svg) {
		color: var(--text-muted);
	}

	.chip bdi {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.status {
		font-size: 0.875rem;
		color: var(--text-muted);
	}

	.geo-error {
		padding: 0.625rem 0.75rem;
		border-radius: var(--radius-sm);
		background: var(--tone-minor-bg);
		color: var(--tone-minor);
		font-size: 0.9375rem;
	}
</style>
