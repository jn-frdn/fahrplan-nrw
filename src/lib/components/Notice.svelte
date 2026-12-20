<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { dismissNotice, stored } from '#lib/state/storage.svelte.ts';
</script>

<!-- First-visit information, not a consent choice: the app stores only what it needs and sets no cookies. -->
{#if !stored.noticeSeen}
	<div class="notice" data-notice role="region" aria-label={m.notice_label()}>
		<p>{m.notice_text()}</p>
		<div class="row">
			<a href={resolve('/about')}>{m.notice_more()}</a>
			<button type="button" class="btn btn-primary" onclick={dismissNotice}>{m.notice_ok()}</button>
		</div>
	</div>
{/if}

<style>
	.notice {
		position: fixed;
		z-index: 15;
		inset-inline: 0.5rem;
		inset-block-end: calc(var(--nav-size) + env(safe-area-inset-bottom) + 0.5rem);
		max-inline-size: 32rem;
		margin-inline: auto;
		padding: 0.75rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow);
	}

	p {
		margin: 0 0 0.5rem;
		font-size: 0.9375rem;
		line-height: 1.4;
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--tap);
		color: var(--accent);
		font-weight: 600;
	}

	button {
		min-inline-size: 5rem;
	}

	@media (min-width: 56rem) {
		.notice {
			inset-block-end: 1rem;
			inset-inline: calc(var(--rail-size) + 1rem) auto;
			margin-inline: 0;
		}
	}
</style>
