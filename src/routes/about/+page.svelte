<script lang="ts">
	import { tick } from 'svelte';
	import { CONTACT_EMAIL } from '#lib/config.ts';
	import { CHANGES } from '#lib/changelog.ts';
	import Icon from '#lib/components/Icon.svelte';
	import { formatLongDate } from '#lib/i18n/format.ts';
	import { currentLocale } from '#lib/i18n/locale.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { clearAll } from '#lib/state/storage.svelte.ts';

	const contactParts = $derived(m.about_contact({ CONTACT_EMAIL: '\u0000' }).split('\u0000'));
	const SOURCE = 'westfalenfahrplan.de';
	const SOURCE_URL = 'https://www.westfalenfahrplan.de/';

	// The credit names the source; that name becomes the link (it is kept in every language).
	const credit = $derived.by(() => {
		const text = m.about_credit();
		const at = text.indexOf(SOURCE);
		return at < 0
			? { before: text, after: '', linked: false }
			: { before: text.slice(0, at), after: text.slice(at + SOURCE.length), linked: true };
	});

	let confirming = $state(false);
	let deleted = $state(false);
	let deleteButton: HTMLButtonElement | undefined = $state();
	let confirmButton: HTMLButtonElement | undefined = $state();

	async function ask() {
		deleted = false;
		confirming = true;
		await tick();
		confirmButton?.focus();
	}

	async function cancel() {
		confirming = false;
		await tick();
		deleteButton?.focus();
	}

	async function erase() {
		clearAll();
		confirming = false;
		deleted = true;
		await tick();
		deleteButton?.focus();
	}
</script>

<svelte:head><title>{m.nav_about()} · {m.app_name()}</title></svelte:head>

<div class="page">
	<header class="intro">
		<h1>{m.nav_about()}</h1>
		<p class="lead">{m.about_intro()}</p>
		<p>{m.about_unofficial()}</p>
		<p class="muted">
			{credit.before}{#if credit.linked}<a
					href={SOURCE_URL}
					target="_blank"
					rel="noopener noreferrer"
				>
					{SOURCE}
				</a>{/if}{credit.after}
		</p>
		<p class="muted">{m.about_map_credit()}</p>
	</header>

	<section class="card" aria-labelledby="privacy">
		<h2 id="privacy">{m.privacy_heading()}</h2>
		<ul class="points">
			<li>{m.privacy_no_tracking()}</li>
			<li>{m.privacy_local()}</li>
			<li>{m.privacy_cache()}</li>
			<li>{m.privacy_location()}</li>
		</ul>
		<h3>{m.privacy_leaves_heading()}</h3>
		<ul class="points">
			<li>{m.privacy_timetable()}</li>
			<li>{m.privacy_tiles()}</li>
			<li>{m.privacy_hosting()}</li>
			<li>{m.privacy_cookies()}</li>
			<li>{m.privacy_links()}</li>
			<li>{m.privacy_csp()}</li>
		</ul>
	</section>

	<section class="card" aria-labelledby="delete">
		<h2 id="delete">{m.delete_heading()}</h2>
		<p>{m.delete_text()}</p>
		{#if confirming}
			<div class="confirm" role="group" aria-labelledby="delete-confirm">
				<p id="delete-confirm"><strong>{m.delete_confirm()}</strong></p>
				<div class="buttons">
					<button
						type="button"
						class="btn btn-danger-solid"
						bind:this={confirmButton}
						onclick={erase}
					>
						{m.action_delete()}
					</button>
					<button type="button" class="btn" onclick={cancel}>{m.action_cancel()}</button>
				</div>
			</div>
		{:else}
			<div class="buttons">
				<button type="button" class="btn btn-danger" bind:this={deleteButton} onclick={ask}>
					<Icon name="close" size={18} />
					{m.delete_button()}
				</button>
			</div>
		{/if}
		<p class="done" role="status">{deleted ? m.delete_done() : ''}</p>
	</section>

	<section class="card" aria-labelledby="changelog">
		<h2 id="changelog">{m.changelog_heading()}</h2>
		{#each CHANGES as change (change.day)}
			<h3>
				<time datetime={change.day}>
					{formatLongDate(new Date(`${change.day}T12:00:00Z`), currentLocale())}
				</time>
			</h3>
			<ul class="points">
				{#each change.items as item, i (i)}
					<li>{item()}</li>
				{/each}
			</ul>
		{/each}
	</section>

	<section class="card" aria-labelledby="contact">
		<h2 id="contact">{m.contact_heading()}</h2>
		<p>
			{contactParts[0]}<a href="mailto:{CONTACT_EMAIL}">
				<bdi>{CONTACT_EMAIL}</bdi>
			</a>{contactParts[1] ?? ''}
		</p>
		<p class="muted">{m.about_translation_feedback()}</p>
	</section>
</div>

<style>
	.intro {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.lead {
		font-size: 1.0625rem;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	h3 {
		margin-block-start: 0.5rem;
	}

	.points {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
		padding-inline-start: 1.25rem;
	}

	.points li::marker {
		color: var(--accent);
	}

	.confirm {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 0.875rem;
		border-radius: var(--radius-sm);
		background: var(--tone-major-bg);
		color: var(--text);
	}

	.confirm strong {
		color: var(--tone-major);
	}

	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.done {
		color: var(--tone-ontime);
		font-weight: 600;
	}
</style>
