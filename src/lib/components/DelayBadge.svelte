<script lang="ts">
	import { delayText } from '#lib/i18n/format.ts';

	/** Visible: "+3", "on time", "Cancelled", "planned"; read aloud: "3 minutes late" etc. */
	let {
		planned,
		live = undefined,
		cancelled = false
	}: { planned: Date; live?: Date; cancelled?: boolean } = $props();

	const d = $derived(delayText(planned, live, cancelled));
</script>

<span class="delay num" data-tone={d.tone} role="img" aria-label={d.spoken}>{d.short}</span>

<style>
	.delay {
		display: inline-block;
		padding: 0.0625rem 0.5rem;
		border-radius: 999px;
		font-size: 0.8125rem;
		font-weight: 650;
		line-height: 1.4;
		white-space: nowrap;
	}

	[data-tone='ontime'] {
		color: var(--tone-ontime);
		background: var(--tone-ontime-bg);
	}

	[data-tone='minor'] {
		color: var(--tone-minor);
		background: var(--tone-minor-bg);
	}

	[data-tone='major'] {
		color: var(--tone-major);
		background: var(--tone-major-bg);
	}

	[data-tone='cancelled'] {
		color: var(--tone-cancelled);
		background: var(--tone-cancelled-bg);
	}

	[data-tone='planned'] {
		color: var(--tone-planned);
		background: var(--tone-planned-bg);
		font-weight: 500;
	}
</style>
