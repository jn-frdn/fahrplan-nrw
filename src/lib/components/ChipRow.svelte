<script lang="ts" module>
	import type { IconName } from './Icon.svelte';

	export interface Chip {
		key: string;
		text: string;
		icon?: IconName;
	}
</script>

<script lang="ts">
	import { isolate } from '#lib/i18n/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from './Icon.svelte';

	/** A labelled row of chips (saved and recent places). onmenu adds a "⋯" button per chip that opens a dialog. */
	let {
		label,
		items,
		onpick,
		onmenu = undefined
	}: {
		label: string;
		items: Chip[];
		onpick: (key: string) => void;
		onmenu?: (key: string, button: HTMLButtonElement) => void;
	} = $props();
</script>

{#if items.length}
	<div class="chip-row" role="group" aria-label={label}>
		{#each items as chip (chip.key)}
			<span class="chip" class:with-menu={onmenu}>
				<button type="button" class="main" onclick={() => onpick(chip.key)}>
					{#if chip.icon}<Icon name={chip.icon} size={18} />{/if}
					<bdi>{chip.text}</bdi>
				</button>
				{#if onmenu}
					<button
						type="button"
						class="menu"
						aria-haspopup="dialog"
						aria-label={m.chip_menu({ name: isolate(chip.text) })}
						onclick={(e) => onmenu(chip.key, e.currentTarget)}
					>
						<Icon name="more" size={18} />
					</button>
				{/if}
			</span>
		{/each}
	</div>
{/if}

<style>
	.chip-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.chip {
		display: inline-flex;
		align-items: stretch;
		max-inline-size: 100%;
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		background: var(--surface);
		overflow: hidden;
	}

	button {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		min-block-size: var(--tap);
		border: 0;
		background: transparent;
		color: var(--text);
	}

	button:hover {
		background: var(--surface-2);
	}

	.main {
		min-inline-size: 0;
		padding-inline: 0.875rem;
		font-weight: 550;
	}

	.main bdi {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.with-menu .main {
		padding-inline-end: 0.375rem;
	}

	.menu {
		justify-content: center;
		min-inline-size: var(--tap);
		color: var(--text-muted);
	}

	.chip :global(svg) {
		color: var(--text-muted);
	}

	button:focus-visible {
		outline-offset: -3px;
		border-radius: 999px;
	}
</style>
