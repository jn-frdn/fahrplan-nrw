<script lang="ts" module>
	import type { Place, TripOptions } from '#lib/efa/types.ts';

	type When = 'now' | 'dep' | 'arr';

	// The trip being planned, kept in memory while the app is open (never stored on the device),
	// so coming back from the results shows the same trip.
	interface Plan {
		from: Place | null;
		to: Place | null;
		when: When;
		/** Berlin wall date and time (YYYY-MM-DD, HH:MM) for Leave at / Arrive by. */
		date: string;
		time: string;
		/**
		 * Options from an opened trip link, for this search only. Null: the device defaults. A
		 * link never rewrites the defaults; a change in the Options sheet does (and clears this).
		 */
		options: TripOptions | null;
	}
	const plan: Plan = $state({
		from: null,
		to: null,
		when: 'now',
		date: '',
		time: '',
		options: null
	});
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ChipRow, { type Chip } from '#lib/components/ChipRow.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import OptionsSheet from '#lib/components/OptionsSheet.svelte';
	import PlaceField from '#lib/components/PlaceField.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import { countNonDefault, encodeOptions } from '#lib/efa/options.ts';
	import { berlinParts, fromBerlin } from '#lib/efa/time.ts';
	import { optionsSummary } from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		removePlace,
		removeRecent,
		renamePlace,
		setOptions,
		stored
	} from '#lib/state/storage.svelte.ts';
	import { hashQuery, parseTripHash, tripHash } from '#lib/state/url.ts';

	const id = $props.id();

	let fromBox: HTMLDivElement;
	let toBox: HTMLDivElement;
	let error = $state('');
	let optionsOpen = $state(false);

	const options = $derived(plan.options ?? stored.options);
	const changed = $derived(countNonDefault(options));
	const summary = $derived(optionsSummary(options).join(' · '));

	function changeOptions(o: TripOptions) {
		plan.options = null;
		setOptions(o);
	}

	// ---- places ------------------------------------------------------------------------------

	function setFrom(p: Place | null) {
		plan.from = p;
		error = '';
	}

	function setTo(p: Place | null) {
		plan.to = p;
		error = '';
	}

	function swap() {
		[plan.from, plan.to] = [plan.to, plan.from];
		error = '';
	}

	const focusField = (box: HTMLDivElement) => box.querySelector('input')?.focus();

	// "Change search" on Results opens Plan with the trip in the hash (#/?…): fill it in. Its
	// options apply to this search only (see Plan.options); the device defaults stay as they are.
	const linked = parseTripHash(hashQuery(location.hash));
	if (linked) {
		const { ymd, hm } = berlinParts(linked.when);
		Object.assign(plan, {
			from: linked.from,
			to: linked.to,
			when: linked.mode,
			date: ymd,
			time: hm,
			options:
				encodeOptions(linked.options) === encodeOptions(stored.options) ? null : linked.options
		});
	}
	// Then drop the trip from the address (replace, no new history entry), so a reload or a
	// copied address doesn't carry it again. Runs once the router has started.
	afterNavigate(() => {
		if (location.hash.includes('?')) {
			void goto(resolve('/'), { replace: true, shallow: true });
		}
	});

	// ---- time --------------------------------------------------------------------------------

	const WHEN: { value: When; label: () => string }[] = [
		{ value: 'now', label: m.time_now },
		{ value: 'dep', label: m.time_depart },
		{ value: 'arr', label: m.time_arrive }
	];

	function chooseWhen(w: When) {
		plan.when = w;
		if (w !== 'now' && (!plan.date || !plan.time)) {
			const { ymd, hm } = berlinParts(new Date());
			plan.date = ymd;
			plan.time = hm;
		}
	}

	// ---- search ------------------------------------------------------------------------------

	const DATE = /^\d{4}-\d{2}-\d{2}$/;
	const TIME = /^\d{2}:\d{2}$/;

	/** The moment to search: "Now" is the time of the tap; otherwise the Berlin wall time chosen. */
	function searchTime(): Date {
		const now = new Date();
		if (plan.when === 'now') return now;
		const today = berlinParts(now);
		return fromBerlin(
			DATE.test(plan.date) ? plan.date : today.ymd,
			TIME.test(plan.time) ? plan.time : today.hm
		);
	}

	async function fail(message: string, box: HTMLDivElement) {
		error = message;
		await tick();
		focusField(box);
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		const { from, to } = plan;
		if (!from) return void fail(m.plan_need_from(), fromBox);
		if (!to) return void fail(m.plan_need_to(), toBox);
		if (from.id === to.id) return void fail(m.plan_same_place(), toBox);
		error = '';
		const hash = tripHash({
			from,
			to,
			when: searchTime(),
			mode: plan.when === 'arr' ? 'arr' : 'dep',
			options
		});
		// tripHash builds the app's own #/results route (hash routing): nothing to resolve.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(hash);
	}

	// ---- chips -------------------------------------------------------------------------------

	const savedChips: Chip[] = $derived(
		stored.savedPlaces.map((s, i) => ({ key: `s${i}`, text: s.label, icon: 'saved' }))
	);
	const recentChips: Chip[] = $derived(
		stored.recentPlaces.map((p) => ({ key: `r${p.id}`, text: p.name, icon: 'recent' }))
	);

	type Target = { kind: 'saved'; index: number } | { kind: 'recent'; index: number };

	function target(key: string): Target | null {
		if (key.startsWith('s')) {
			const index = Number(key.slice(1));
			return stored.savedPlaces[index] ? { kind: 'saved', index } : null;
		}
		const index = stored.recentPlaces.findIndex((p) => `r${p.id}` === key);
		return index >= 0 ? { kind: 'recent', index } : null;
	}

	const placeOf = (t: Target): Place =>
		t.kind === 'saved' ? stored.savedPlaces[t.index].place : stored.recentPlaces[t.index];

	/** A chip fills the next empty field, From first; with both filled it replaces To. */
	function pickChip(key: string) {
		const t = target(key);
		if (!t) return;
		if (!plan.from) setFrom(placeOf(t));
		else setTo(placeOf(t));
	}

	// The chip menu: one sheet with the chip's actions, or the rename form. Its title and place
	// name are copied when it opens and kept after it closes, so the sheet doesn't change while
	// it slides away (e.g. after a delete).
	type Menu = Target & { title: string; placeName: string };
	let menu: Menu | null = $state(null);
	let menuOpen = $state(false);
	let renaming = $state(false);
	let newName = $state('');
	let nameInput: HTMLInputElement | undefined = $state();
	let opener: { button: HTMLButtonElement; row: Element | null; position: number } | null = null;

	function openMenu(key: string, button: HTMLButtonElement) {
		const t = target(key);
		if (!t) return;
		const place = placeOf(t);
		const title = t.kind === 'saved' ? stored.savedPlaces[t.index].label : place.name;
		menu = { ...t, title, placeName: place.name };
		const row = button.closest('[role="group"]');
		const position = row ? [...row.querySelectorAll('[aria-haspopup]')].indexOf(button) : 0;
		opener = { button, row, position };
		renaming = false;
		menuOpen = true;
	}

	async function startRename() {
		if (menu?.kind !== 'saved') return;
		newName = menu.title;
		renaming = true;
		await tick();
		nameInput?.focus();
		nameInput?.select();
	}

	function saveName(e: SubmitEvent) {
		e.preventDefault();
		if (menu?.kind !== 'saved' || !renamePlace(menu.index, newName)) return;
		menu.title = newName.trim();
		menuOpen = false;
	}

	function removeChip() {
		if (!menu) return;
		if (menu.kind === 'saved') removePlace(menu.index);
		else removeRecent(menu.index);
		menuOpen = false;
	}

	// The browser gives focus back to the chip's ⋯ button. If that chip is gone: the chip now
	// in its place (or the row's last), else the first chip left, else the From field.
	function menuClosed() {
		const o = opener;
		opener = null;
		if (!o || o.button.isConnected) return;
		const inRow = o.row?.isConnected
			? [...o.row.querySelectorAll<HTMLButtonElement>('button:not([aria-haspopup])')]
			: [];
		const next =
			inRow[Math.min(o.position, inRow.length - 1)] ??
			document.querySelector<HTMLButtonElement>('.plan-chips button');
		if (next) next.focus();
		else focusField(fromBox);
	}
</script>

<svelte:head><title>{m.plan_title()} · {m.app_name()}</title></svelte:head>

<div class="page">
	<div class="intro">
		<h1>{m.plan_title()}</h1>
		<p class="muted">{m.app_tagline()}</p>
	</div>

	<form class="card trip" novalidate onsubmit={submit}>
		<div class="places">
			<div class="from" bind:this={fromBox}>
				<PlaceField
					label={m.place_from()}
					value={plan.from}
					near={plan.to ?? undefined}
					onpick={setFrom}
					onclear={() => setFrom(null)}
				/>
			</div>
			<div class="swap">
				<button
					type="button"
					class="icon-btn"
					aria-label={m.plan_swap()}
					title={m.plan_swap()}
					onclick={swap}
				>
					<Icon name="swap" />
				</button>
			</div>
			<div class="to" bind:this={toBox}>
				<PlaceField
					label={m.place_to()}
					value={plan.to}
					near={plan.from ?? undefined}
					onpick={setTo}
					onclear={() => setTo(null)}
				/>
			</div>
		</div>

		<fieldset class="when">
			<legend id="{id}-when">{m.plan_when()}</legend>
			<div class="segments" role="radiogroup" aria-labelledby="{id}-when">
				{#each WHEN as w (w.value)}
					<label class="segment">
						<input
							type="radio"
							name="{id}-when"
							value={w.value}
							checked={plan.when === w.value}
							onchange={() => chooseWhen(w.value)}
						/>
						<span>{w.label()}</span>
					</label>
				{/each}
			</div>
			{#if plan.when !== 'now'}
				<div class="datetime">
					<label>
						<span>{m.time_date()}</span>
						<input type="date" required bind:value={plan.date} />
					</label>
					<label>
						<span>{m.time_time()}</span>
						<input type="time" required bind:value={plan.time} />
					</label>
				</div>
			{/if}
		</fieldset>

		<div class="options">
			<button
				type="button"
				class="btn options-btn"
				aria-haspopup="dialog"
				aria-describedby={changed ? `${id}-summary` : undefined}
				onclick={() => (optionsOpen = true)}
			>
				<Icon name="sliders" size={20} />
				<span>{m.options_button()}</span>
				{#if changed}
					<span class="badge num" aria-hidden="true">{changed}</span>
					<span class="sr-only">{m.options_changed({ count: changed })}</span>
				{/if}
			</button>
			{#if summary}
				<p class="summary" id="{id}-summary">
					<span class="sr-only">{m.options_summary_label()}:</span>
					<span class="summary-text">{summary}</span>
				</p>
			{/if}
		</div>

		{#if error}
			<p class="error" role="alert">{error}</p>
		{/if}

		<button type="submit" class="btn btn-primary search">{m.plan_search()}</button>
	</form>

	{#if savedChips.length || recentChips.length}
		<section class="plan-chips">
			{#if savedChips.length}
				<div class="chip-group">
					<p class="chips-label" aria-hidden="true">{m.chips_saved()}</p>
					<ChipRow label={m.chips_saved()} items={savedChips} onpick={pickChip} onmenu={openMenu} />
				</div>
			{/if}
			{#if recentChips.length}
				<div class="chip-group">
					<p class="chips-label" aria-hidden="true">{m.chips_recent()}</p>
					<ChipRow
						label={m.chips_recent()}
						items={recentChips}
						onpick={pickChip}
						onmenu={openMenu}
					/>
				</div>
			{/if}
		</section>
	{/if}
</div>

<OptionsSheet bind:open={optionsOpen} {options} onchange={changeOptions} />

<Sheet bind:open={menuOpen} title={menu?.title ?? ''} onclose={menuClosed}>
	{#if menu && renaming}
		<form class="rename" onsubmit={saveName}>
			<label for="{id}-name">{m.saved_name()}</label>
			<input
				id="{id}-name"
				type="text"
				required
				maxlength="80"
				autocomplete="off"
				dir="auto"
				bind:value={newName}
				bind:this={nameInput}
			/>
			<div class="actions">
				<button type="button" class="btn" onclick={() => (menuOpen = false)}>
					{m.action_cancel()}
				</button>
				<button type="submit" class="btn btn-primary" disabled={newName.trim() === ''}>
					{m.action_save()}
				</button>
			</div>
		</form>
	{:else if menu}
		{#if menu.kind === 'saved'}
			<p class="place-name muted" lang="de" dir="auto">{menu.placeName}</p>
		{/if}
		<ul class="menu-actions">
			{#if menu.kind === 'saved'}
				<li>
					<button type="button" onclick={startRename}>
						<Icon name="edit" />
						{m.action_rename()}
					</button>
				</li>
				<li>
					<button type="button" class="danger" onclick={removeChip}>
						<Icon name="trash" />
						{m.action_delete()}
					</button>
				</li>
			{:else}
				<li>
					<button type="button" onclick={removeChip}>
						<Icon name="trash" />
						{m.action_remove()}
					</button>
				</li>
			{/if}
		</ul>
	{/if}
</Sheet>

<style>
	.intro {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.trip {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		padding: 1rem 1rem 1.25rem;
		box-shadow: var(--shadow);
	}

	/* From and To use the full width; the swap button floats at the inline end, in the gap
	   between them, so it never narrows the fields (placeholders stay readable at 390 px). */
	.places {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		row-gap: 0.75rem;
	}

	.swap {
		position: absolute;
		inset-inline-end: 0;
		inset-block-start: 50%;
		z-index: 1;
		transform: translateY(-50%);
	}

	.swap .icon-btn {
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--accent);
	}

	.swap .icon-btn:hover {
		background: var(--accent-soft);
	}

	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		min-inline-size: 0;
	}

	legend,
	.datetime label > span {
		padding: 0;
		margin-block-end: 0.375rem;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.segments {
		display: flex;
		gap: 0.25rem;
		padding: 0.25rem;
		border-radius: calc(var(--radius) + 0.25rem);
		background: var(--surface-2);
	}

	.segment {
		position: relative;
		flex: 1 1 0;
		display: grid;
		place-items: center;
		min-inline-size: 0;
		min-block-size: var(--tap);
		padding-inline: 0.375rem;
		border-radius: var(--radius);
		color: var(--text-muted);
		font-weight: 600;
		text-align: center;
		line-height: 1.2;
		cursor: pointer;
	}

	.segment input {
		position: absolute;
		inset: 0;
		/* inset alone does not stretch a replaced element (WebKit): size it explicitly */
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.segment:has(input:checked) {
		background: var(--surface);
		color: var(--text);
		box-shadow:
			0 0 0 1px var(--border-strong),
			0 1px 2px rgb(0 0 0 / 12%);
	}

	.segment:has(input:focus-visible) {
		outline: 3px solid var(--focus);
		outline-offset: 1px;
	}

	.datetime {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
		margin-block-start: 0.75rem;
	}

	.datetime label {
		display: flex;
		flex-direction: column;
	}

	.datetime input,
	.rename input {
		min-block-size: var(--tap);
		padding-block: 0.5rem;
		padding-inline: 0.75rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
		background: var(--surface);
		font-size: 1rem;
	}

	.datetime input:focus-visible,
	.rename input:focus-visible {
		outline: none;
		border-color: var(--focus);
		box-shadow: 0 0 0 1px var(--focus);
	}

	.options {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}

	.options-btn {
		padding-inline: 0.875rem 1rem;
	}

	.options-btn :global(svg) {
		color: var(--text-muted);
	}

	.badge {
		display: inline-grid;
		place-items: center;
		min-inline-size: 1.375rem;
		block-size: 1.375rem;
		padding-inline: 0.375rem;
		border-radius: 999px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 0.8125rem;
		font-weight: 700;
	}

	.summary {
		flex: 1 1 12rem;
		min-inline-size: 0;
		font-size: 0.9375rem;
		color: var(--text-muted);
	}

	.summary-text {
		display: inline-block;
	}

	.summary-text::first-letter {
		text-transform: uppercase;
	}

	.error {
		padding: 0.625rem 0.875rem;
		border-radius: var(--radius-sm);
		background: var(--tone-major-bg);
		color: var(--tone-major);
		font-weight: 550;
	}

	.search {
		min-block-size: 3.25rem;
		font-size: 1.0625rem;
	}

	.plan-chips {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.chips-label {
		margin-block-end: 0.5rem;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	/* Chip menu */
	.place-name {
		margin-block: -0.25rem 0.75rem;
		overflow-wrap: anywhere;
	}

	.menu-actions {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0;
		list-style: none;
	}

	.menu-actions button {
		display: flex;
		align-items: center;
		gap: 0.875rem;
		inline-size: 100%;
		min-block-size: 3.25rem;
		padding-inline: 0.75rem;
		border: 0;
		border-radius: var(--radius);
		background: transparent;
		font-size: 1.0625rem;
		font-weight: 550;
		text-align: start;
	}

	.menu-actions button:hover {
		background: var(--surface-2);
	}

	.menu-actions :global(svg) {
		color: var(--text-muted);
	}

	.menu-actions .danger,
	.menu-actions .danger :global(svg) {
		color: var(--tone-major);
	}

	.rename {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.rename label {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.rename .actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-block-start: 0.75rem;
	}

	.rename button:disabled {
		cursor: not-allowed;
		opacity: 0.6;
	}
</style>
