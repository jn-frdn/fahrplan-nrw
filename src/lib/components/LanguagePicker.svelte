<script lang="ts">
	import {
		LOCALE_ORDER,
		LOCALE_NAMES,
		applyLocale,
		currentLocale,
		dirOf,
		isLocale
	} from '#lib/i18n/locale.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Flag from './Flag.svelte';
	import Icon from './Icon.svelte';

	/** compact: globe icon instead of a visible label (top bar). */
	let { compact = false }: { compact?: boolean } = $props();

	const id = $props.id();

	function change(e: Event & { currentTarget: HTMLSelectElement }) {
		const value = e.currentTarget.value;
		if (isLocale(value)) applyLocale(value);
	}
</script>

<div class="picker" class:compact>
	<label for={id} class:sr-only={compact}>{m.language_label()}</label>
	<div class="control">
		<span class="globe"><Flag locale={currentLocale()} /></span>
		<select {id} value={currentLocale()} onchange={change}>
			{#each LOCALE_ORDER as l (l)}
				<option value={l} lang={l} dir={dirOf(l)}>{LOCALE_NAMES[l]}</option>
			{/each}
		</select>
		<span class="chevron"><Icon name="chevron" size={16} /></span>
	</div>
</div>

<style>
	.picker {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	label {
		font-weight: 600;
	}

	.control {
		position: relative;
		display: flex;
		align-items: center;
	}

	select {
		appearance: none;
		min-block-size: var(--tap);
		padding-block: 0.5rem;
		padding-inline: 2.75rem 2.25rem;
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		background: var(--surface);
		cursor: pointer;
	}

	.compact select {
		background: transparent;
		font-size: 0.9375rem;
	}

	.compact select:hover {
		background: var(--surface-2);
	}

	.globe,
	.chevron {
		position: absolute;
		display: grid;
		pointer-events: none;
		color: var(--text-muted);
	}

	.globe {
		inset-inline-start: 0.75rem;
	}

	.chevron {
		inset-inline-end: 0.75rem;
	}
</style>
