<script lang="ts">
	import '../app.css';
	import { browser } from '$app/env';
	import { resolve } from '$app/paths';
	import favicon from '#lib/assets/favicon.svg';
	import Icon from '#lib/components/Icon.svelte';
	import LanguagePicker from '#lib/components/LanguagePicker.svelte';
	import NavBar from '#lib/components/NavBar.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { currentLocale, syncDocument } from '#lib/i18n/locale.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { keepCurrent } from '#lib/pwa/update.ts';
	import { storageStatus } from '#lib/state/storage.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	let main: HTMLElement;
	let online = $state(browser ? navigator.onLine : true);

	// <html lang dir> follows the UI language: at start and on every switch (no reload).
	$effect.pre(() => syncDocument(currentLocale()));

	// An open or resumed app picks up a new deployment (see update.ts).
	$effect(() => {
		if (!('serviceWorker' in navigator)) return;
		return keepCurrent({
			sw: navigator.serviceWorker,
			doc: document,
			reload: () => location.reload(),
			now: () => Date.now()
		});
	});
</script>

<svelte:window ononline={() => (online = true)} onoffline={() => (online = false)} />

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="description" content={m.app_tagline()} />
</svelte:head>

<!-- A button, not a #main link: with hash routing a fragment link would change the route. -->
<button type="button" class="skip" onclick={() => main.focus()}>{m.nav_skip()}</button>

<header class="topbar">
	<a class="brand" href={resolve('/')}>
		<svg class="mark" viewBox="0 0 32 32" aria-hidden="true" width="30" height="30">
			<rect width="32" height="32" rx="9" />
			<path d="M10 23V9.5h8.5M10 16h6.5" />
			<circle cx="22" cy="21" r="3" />
		</svg>
		<span>{m.app_name()}</span>
	</a>
	<div class="actions">
		<LanguagePicker compact />
		<a class="icon-btn" href={resolve('/about')} aria-label={m.nav_about()} title={m.nav_about()}>
			<Icon name="info" />
		</a>
	</div>
</header>

<NavBar />
<Notice />

<main id="main" tabindex="-1" bind:this={main}>
	{#if !online}
		<p class="storage-warning" role="status">{m.offline_notice()}</p>
	{/if}
	{#if !storageStatus.works}
		<p class="storage-warning" role="status">{m.storage_unavailable()}</p>
	{/if}
	{@render children()}
</main>

<style>
	.skip {
		position: fixed;
		z-index: 50;
		inset-block-start: 0.5rem;
		inset-inline-start: 0.5rem;
		padding: 0.625rem 1rem;
		border: 0;
		border-radius: 999px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
		transform: translateY(-200%);
	}

	.skip:focus-visible {
		transform: none;
	}

	.topbar {
		position: sticky;
		z-index: 10;
		inset-block-start: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		min-block-size: var(--topbar-size);
		padding-block: 0.375rem;
		padding-inline: 1rem 0.5rem;
		padding-block-start: max(0.375rem, env(safe-area-inset-top));
		background: color-mix(in srgb, var(--bg) 90%, transparent);
		backdrop-filter: blur(12px);
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: var(--tap);
		color: var(--text);
		font-size: 1.125rem;
		font-weight: 750;
		letter-spacing: -0.01em;
		text-decoration: none;
	}

	.mark rect {
		fill: var(--accent);
	}

	.mark path,
	.mark circle {
		fill: none;
		stroke: var(--on-accent);
		stroke-width: 2.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	main {
		padding-block-end: calc(var(--nav-size) + env(safe-area-inset-bottom) + 1rem);
	}

	main:focus {
		outline: none;
	}

	.storage-warning {
		max-inline-size: var(--content-width);
		margin: 0.75rem auto 0;
		padding: 0.75rem 1rem;
		border-radius: var(--radius);
		background: var(--tone-minor-bg);
		color: var(--tone-minor);
	}

	@media (min-width: 56rem) {
		.topbar {
			padding-inline: 1.5rem 1rem;
		}

		.topbar,
		main {
			margin-inline-start: var(--rail-size);
		}

		main {
			padding-block-end: 2rem;
		}
	}
</style>
