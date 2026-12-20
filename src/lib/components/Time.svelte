<script lang="ts">
	import { formatTime } from '#lib/i18n/format.ts';

	/** HH:MM in Berlin time. struck: a planned time that no longer holds. */
	let { date, struck = false }: { date: Date; struck?: boolean } = $props();

	const iso = $derived(date.toISOString());
	const text = $derived(formatTime(date));
</script>

<bdi class="time num">
	{#if struck}<s><time datetime={iso}>{text}</time></s>{:else}<time datetime={iso}>
			{text}
		</time>{/if}
</bdi>

<style>
	s {
		color: var(--text-muted);
		font-weight: 400;
	}
</style>
