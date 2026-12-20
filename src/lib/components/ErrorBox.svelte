<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Icon from './Icon.svelte';

	/** message: a translated, plain text (never a raw exception). onretry adds a "Try again" button. */
	let { message, onretry = undefined }: { message: string; onretry?: () => void } = $props();
</script>

<div class="error-box" role="alert">
	<span class="icon"><Icon name="alert" /></span>
	<p>{message}</p>
	{#if onretry}
		<button type="button" class="btn" onclick={onretry}>
			<Icon name="refresh" size={18} />
			{m.error_retry()}
		</button>
	{/if}
</div>

<style>
	.error-box {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.75rem;
		align-items: start;
		padding: 1rem;
		border: 1px solid color-mix(in srgb, var(--tone-major) 35%, var(--border));
		border-radius: var(--radius);
		background: var(--surface);
	}

	.icon {
		display: grid;
		color: var(--tone-major);
	}

	p {
		align-self: center;
	}

	.btn {
		grid-column: 2;
		justify-self: start;
	}
</style>
