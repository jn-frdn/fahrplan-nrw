<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/** Placeholder blocks while something loads; label is what screen readers hear. */
	let { rows = 3, label = undefined }: { rows?: number; label?: string } = $props();
</script>

<div class="skeleton" role="status">
	<span class="sr-only">{label ?? m.loading()}</span>
	{#each { length: rows }, i (i)}
		<div class="block" aria-hidden="true">
			<span class="line wide"></span>
			<span class="line"></span>
		</div>
	{/each}
</div>

<style>
	.skeleton {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.block {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
		padding: 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
	}

	.line {
		display: block;
		block-size: 0.875rem;
		inline-size: 45%;
		border-radius: 999px;
		background: linear-gradient(
			90deg,
			var(--surface-2) 25%,
			color-mix(in srgb, var(--surface-2) 55%, var(--surface)) 50%,
			var(--surface-2) 75%
		);
		background-size: 300% 100%;
		animation: shimmer 1.4s ease-in-out infinite;
	}

	.wide {
		inline-size: 80%;
		block-size: 1.125rem;
	}

	@keyframes shimmer {
		from {
			background-position: 100% 0;
		}

		to {
			background-position: 0 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.line {
			animation: none;
		}
	}
</style>
