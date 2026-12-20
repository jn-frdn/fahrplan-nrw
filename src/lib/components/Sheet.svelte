<script lang="ts">
	import type { Snippet } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from './Icon.svelte';

	/**
	 * A modal sheet on the native <dialog> (showModal): the browser traps focus, closes on
	 * Escape, makes the page inert and gives focus back to the opener on close. A bottom sheet
	 * on phones, a centred panel on wide screens. `open` follows every way of closing
	 * (Escape, the ✕ button, a tap on the backdrop); onclose runs after each close.
	 */
	let {
		open = $bindable(false),
		title,
		children,
		footer = undefined,
		onclose = undefined
	}: {
		open?: boolean;
		/** Plain text; shown in <bdi>, so a German stop name keeps its direction in Arabic. */
		title: string;
		children: Snippet;
		footer?: Snippet;
		onclose?: () => void;
	} = $props();

	const id = $props.id();
	const titleId = `${id}-title`;
	let dialog: HTMLDialogElement;

	$effect(() => {
		if (open && !dialog.open) dialog.showModal();
		else if (!open && dialog.open) dialog.close();
	});

	function closed() {
		open = false;
		onclose?.();
	}

	// The dialog itself has no padding: a click whose target is the dialog hit the backdrop.
	function backdrop(e: MouseEvent) {
		if (e.target === dialog) open = false;
	}
</script>

<!-- Escape is the keyboard way to close (native); the click handler only adds tap-outside. -->
<dialog bind:this={dialog} aria-labelledby={titleId} onclose={closed} onclick={backdrop}>
	<div class="inner">
		<header>
			<h2 id={titleId}><bdi>{title}</bdi></h2>
			<button
				type="button"
				class="icon-btn"
				aria-label={m.action_close()}
				onclick={() => (open = false)}
			>
				<Icon name="close" />
			</button>
		</header>
		<div class="body">
			{@render children()}
		</div>
		{#if footer}
			<footer>{@render footer()}</footer>
		{/if}
	</div>
</dialog>

<style>
	dialog {
		/* Phone: a sheet docked to the bottom edge. */
		inline-size: 100%;
		max-inline-size: 100%;
		max-block-size: min(88dvh, 100% - 2rem);
		margin-block: auto 0;
		margin-inline: 0;
		padding: 0;
		border: 0;
		border-start-start-radius: 1.25rem;
		border-start-end-radius: 1.25rem;
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 -4px 32px rgb(0 0 0 / 25%);
		overscroll-behavior: contain;
		transition:
			transform 0.28s var(--ease),
			opacity 0.2s var(--ease),
			overlay 0.28s allow-discrete,
			display 0.28s allow-discrete;
		transform: translateY(100%);
	}

	dialog[open] {
		display: flex;
		flex-direction: column;
		transform: none;
	}

	@starting-style {
		dialog[open] {
			transform: translateY(100%);
		}
	}

	dialog::backdrop {
		background: rgb(10 12 16 / 45%);
		opacity: 0;
		transition:
			opacity 0.28s var(--ease),
			overlay 0.28s allow-discrete,
			display 0.28s allow-discrete;
	}

	dialog[open]::backdrop {
		opacity: 1;
	}

	@starting-style {
		dialog[open]::backdrop {
			opacity: 0;
		}
	}

	/* The page behind a sheet doesn't scroll. */
	:global(html:has(dialog[open])) {
		overflow: hidden;
	}

	/* The header and footer stay put; only the body scrolls. */
	.inner {
		flex: 1 1 auto;
		min-block-size: 0;
		display: flex;
		flex-direction: column;
		padding-block-end: env(safe-area-inset-bottom);
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding-block: 0.75rem 0.25rem;
		padding-inline: 1.25rem 0.5rem;
	}

	/* A grabber on phones hints that this is a sheet. */
	header::before {
		content: '';
		position: absolute;
		inset-block-start: 0.5rem;
		inset-inline-start: calc(50% - 1.25rem);
		inline-size: 2.5rem;
		block-size: 0.25rem;
		border-radius: 999px;
		background: var(--border-strong);
		opacity: 0.5;
	}

	h2 {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.body {
		flex: 1 1 auto;
		min-block-size: 0;
		overflow-y: auto;
		padding: 0.5rem 1.25rem 1.25rem;
	}

	footer {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		padding: 0.75rem 1.25rem 1rem;
		border-block-start: 1px solid var(--border);
	}

	/* Wide screens: a centred panel, like a popover. */
	@media (min-width: 40rem) {
		dialog {
			inline-size: min(28rem, 100% - 2rem);
			max-block-size: min(40rem, 100% - 4rem);
			margin: auto;
			border-radius: 1rem;
			box-shadow:
				var(--shadow),
				0 16px 48px rgb(0 0 0 / 20%);
			transform: translateY(0.75rem) scale(0.98);
			opacity: 0;
		}

		dialog[open] {
			transform: none;
			opacity: 1;
		}

		@starting-style {
			dialog[open] {
				transform: translateY(0.75rem) scale(0.98);
				opacity: 0;
			}
		}

		header::before {
			display: none;
		}

		.inner {
			padding-block-end: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		dialog,
		dialog[open] {
			transform: none;
		}
	}
</style>
