<script lang="ts">
	import { modeOfClass } from '#lib/efa/options.ts';

	/** line: "RE6", "S1", "25"; mode: EFA product name ("Regionalzug"), German data; productClass picks the colour. */
	let {
		line,
		mode = '',
		productClass
	}: { line: string; mode?: string; productClass: number } = $props();

	const group = $derived(modeOfClass(productClass));
	// Read the product name too unless the line already says it ("Bus 25"), e.g. "Stadtbahn 4".
	const spokenMode = $derived(mode && !line.toLowerCase().includes(mode.toLowerCase()) ? mode : '');
</script>

<span class="line-badge num" data-mode={group}>
	{#if spokenMode}<span class="sr-only" lang="de">{spokenMode}&#32;</span>{/if}<bdi>{line}</bdi>
</span>

<style>
	.line-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-inline-size: 2.25rem;
		padding: 0.125rem 0.5rem;
		border-radius: 0.375rem;
		background: var(--mode-other);
		color: var(--mode-text);
		font-size: 0.875rem;
		font-weight: 700;
		line-height: 1.35;
		white-space: nowrap;
	}

	[data-mode='regional'] {
		background: var(--mode-regional);
	}

	[data-mode='longDistance'] {
		background: var(--mode-longDistance);
	}

	[data-mode='sbahn'] {
		background: var(--mode-sbahn);
		border-radius: 999px;
	}

	[data-mode='tram'] {
		background: var(--mode-tram);
	}

	[data-mode='bus'] {
		background: var(--mode-bus);
		border-radius: 999px;
	}

	[data-mode='onDemand'] {
		background: var(--mode-onDemand);
	}

	@media (prefers-color-scheme: dark) {
		.line-badge {
			box-shadow: inset 0 0 0 1px rgb(255 255 255 / 14%);
		}
	}
</style>
