<script lang="ts">
	import type { Locale } from '#lib/i18n/locale.ts';

	/** Simplified flag for a language (decorative: the language name is the label). Arabic gets a neutral badge. */
	let { locale }: { locale: Locale } = $props();
</script>

<svg class="flag" viewBox="0 0 18 12" aria-hidden="true" focusable="false">
	{#if locale === 'de'}
		<path fill="#000" d="M0 0h18v4H0z" />
		<path fill="#d00" d="M0 4h18v4H0z" />
		<path fill="#ffce00" d="M0 8h18v4H0z" />
	{:else if locale === 'ru'}
		<path fill="#fff" d="M0 0h18v4H0z" />
		<path fill="#0039a6" d="M0 4h18v4H0z" />
		<path fill="#d52b1e" d="M0 8h18v4H0z" />
	{:else if locale === 'uk'}
		<path fill="#0057b7" d="M0 0h18v6H0z" />
		<path fill="#ffd700" d="M0 6h18v6H0z" />
	{:else if locale === 'tr'}
		<path fill="#e30a17" d="M0 0h18v12H0z" />
		<circle cx="7" cy="6" r="3" fill="#fff" />
		<circle cx="7.8" cy="6" r="2.4" fill="#e30a17" />
		<circle cx="10.4" cy="6" r="1" fill="#fff" />
	{:else if locale === 'el'}
		<path fill="#0d5eaf" d="M0 0h18v12H0z" />
		<path
			fill="#fff"
			d="M0 1.33h18v1.34H0zM0 4h18v1.33H0zM0 6.67h18V8H0zM0 9.33h18v1.34H0zM2.67 0H4v6.67H2.67zM0 2.67h6.67V4H0z"
		/>
	{:else if locale === 'en'}
		<path fill="#012169" d="M0 0h18v12H0z" />
		<path stroke="#fff" stroke-width="2.4" d="M0 0l18 12M18 0L0 12" />
		<path stroke="#c8102e" stroke-width="1" d="M0 0l18 12M18 0L0 12" />
		<path fill="#fff" d="M7 0h4v12H7zM0 4h18v4H0z" />
		<path fill="#c8102e" d="M7.8 0h2.4v12H7.8zM0 4.8h18v2.4H0z" />
	{:else}
		<rect width="18" height="12" rx="1" fill="#5b6472" />
		<text x="9" y="9.4" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">ع</text>
	{/if}
</svg>

<style>
	.flag {
		inline-size: 1.25em;
		block-size: auto;
		aspect-ratio: 3 / 2;
		border-radius: 2px;
		outline: 1px solid rgb(0 0 0 / 0.2);
		outline-offset: -1px;
	}
</style>
