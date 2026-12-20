<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import Icon, { type IconName } from './Icon.svelte';

	type Tab = {
		path: '/' | '/departures' | '/nearby' | '/saved';
		icon: IconName;
		label: () => string;
		/** Route ids (first segment) that belong to this tab. */
		sections: string[];
	};

	const TABS: Tab[] = [
		{ path: '/', icon: 'plan', label: m.nav_plan, sections: ['', 'results', 'connection'] },
		{
			path: '/departures',
			icon: 'departures',
			label: m.nav_departures,
			sections: ['departures', 'ride']
		},
		{ path: '/nearby', icon: 'nearby', label: m.nav_nearby, sections: ['nearby'] },
		{ path: '/saved', icon: 'saved', label: m.nav_saved, sections: ['saved', 'disruptions'] }
	];

	const section = $derived(page.route.id?.split('/')[1] ?? null);
</script>

<nav class="nav" aria-label={m.nav_label()}>
	<ul>
		{#each TABS as tab (tab.path)}
			{@const current = section !== null && tab.sections.includes(section)}
			<li>
				<a href={resolve(tab.path)} aria-current={current ? 'page' : undefined}>
					<span class="pill"><Icon name={tab.icon} /></span>
					<span class="label">{tab.label()}</span>
				</a>
			</li>
		{/each}
	</ul>
</nav>

<style>
	.nav {
		position: fixed;
		z-index: 20;
		inset-inline: 0;
		inset-block-end: 0;
		background: color-mix(in srgb, var(--surface) 92%, transparent);
		backdrop-filter: blur(12px);
		border-block-start: 1px solid var(--border);
		padding-block-end: env(safe-area-inset-bottom);
	}

	ul {
		display: flex;
		list-style: none;
		margin: 0;
		padding: 0.25rem 0;
	}

	li {
		flex: 1 1 0;
		min-inline-size: 0;
	}

	a {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.15rem;
		min-block-size: 3.5rem;
		padding: 0.25rem 0.125rem;
		border-radius: var(--radius);
		color: var(--text-muted);
		text-decoration: none;
		font-size: 0.6875rem;
		font-weight: 550;
		line-height: 1.15;
		text-align: center;
	}

	.label {
		max-inline-size: 100%;
		/* Wrap between words only; break inside a word just to avoid overflow. */
		overflow-wrap: break-word;
		hyphens: manual;
	}

	.pill {
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 1.875rem;
		border-radius: 999px;
		transition: background-color 0.2s var(--ease);
	}

	a:hover {
		color: var(--text);
	}

	a[aria-current='page'] {
		color: var(--text);
		font-weight: 700;
	}

	a[aria-current='page'] .pill {
		background: var(--accent-soft);
		color: var(--accent);
	}

	@media (min-width: 56rem) {
		.nav {
			inset-block: 0;
			inset-inline-end: auto;
			inline-size: var(--rail-size);
			border-block-start: 0;
			border-inline-end: 1px solid var(--border);
			padding-block: calc(var(--topbar-size) + 1rem) 1rem;
			background: var(--surface);
			backdrop-filter: none;
		}

		ul {
			flex-direction: column;
			gap: 0.5rem;
			padding-inline: 0.25rem;
		}

		li {
			flex: 0 0 auto;
		}

		a {
			min-block-size: 4rem;
		}
	}
</style>
