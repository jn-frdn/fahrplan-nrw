<script lang="ts">
	import { sanitize } from '#lib/efa/notes.ts';
	import type { Note } from '#lib/efa/types.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from './Icon.svelte';

	/** A note from the planner (German, as published). Long ones fold out; links open the source. */
	let { note }: { note: Note } = $props();

	// note.html was sanitised when parsed; sanitising again here keeps {@html} safe on its own.
	const body = $derived(note.html ? sanitize(note.html) : '');
	const title = $derived(note.title || m.notes_heading());
</script>

{#if body}
	<details class="note">
		<summary>
			<span class="icon"><Icon name="disruptions" size={20} /></span>
			<span class="title" lang="de" dir="auto">{title}</span>
			<span class="chevron"><Icon name="chevron" size={18} /></span>
		</summary>
		<div class="body" lang="de" dir="auto">
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by DOMPurify just above -->
			{@html body}
		</div>
		{#if note.url}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external http(s) link from the note -->
			<a class="source" href={note.url} target="_blank" rel="noopener noreferrer">
				{m.note_link()}
				<Icon name="link" size={16} mirror />
			</a>
		{/if}
	</details>
{:else}
	<div class="note plain">
		<span class="icon"><Icon name="disruptions" size={20} /></span>
		<span class="title" lang="de" dir="auto">{title}</span>
		{#if note.url}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external http(s) link from the note -->
			<a class="source" href={note.url} target="_blank" rel="noopener noreferrer">
				{m.note_link()}
				<Icon name="link" size={16} mirror />
			</a>
		{/if}
	</div>
{/if}

<style>
	.note {
		border: 1px solid color-mix(in srgb, var(--tone-minor) 30%, var(--border));
		border-radius: var(--radius);
		background: var(--surface);
	}

	summary,
	.plain {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		min-block-size: var(--tap);
		padding: 0.5rem 0.875rem;
	}

	.plain {
		flex-wrap: wrap;
	}

	summary {
		cursor: pointer;
		list-style: none;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	.icon {
		display: grid;
		color: var(--tone-minor);
	}

	.title {
		flex: 1;
		font-weight: 600;
	}

	.chevron {
		display: grid;
		color: var(--text-muted);
		transition: transform 0.2s var(--ease);
	}

	details[open] .chevron {
		transform: rotate(180deg);
	}

	.body {
		padding: 0 0.875rem 0.75rem;
		overflow-wrap: anywhere;
	}

	.body :global(p + p) {
		margin-block-start: 0.5rem;
	}

	.source {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-block-size: var(--tap);
		margin: 0 0.875rem 0.5rem;
		font-weight: 600;
	}

	.plain .source {
		margin: 0;
	}
</style>
