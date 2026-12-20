<script lang="ts">
	import { DEFAULT_OPTIONS } from '#lib/efa/options.ts';
	import type { Mode, TripOptions } from '#lib/efa/types.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Sheet from './Sheet.svelte';

	/**
	 * The trip options panel (spec §6.1a). Every change is reported at once through onchange;
	 * the caller decides where the options live (the device defaults on Plan).
	 */
	let {
		open = $bindable(false),
		options,
		onchange
	}: {
		open?: boolean;
		options: TripOptions;
		onchange: (o: TripOptions) => void;
	} = $props();

	const id = $props.id();

	const MODES: { mode: Mode; label: () => string; hint?: () => string }[] = [
		{ mode: 'regional', label: m.mode_regional },
		{ mode: 'longDistance', label: m.mode_longDistance, hint: m.mode_longDistance_hint },
		{ mode: 'sbahn', label: m.mode_sbahn },
		{ mode: 'tram', label: m.mode_tram },
		{ mode: 'bus', label: m.mode_bus },
		{ mode: 'onDemand', label: m.mode_onDemand }
	];
	const MAX_CHANGES: TripOptions['maxChanges'][] = [null, 0, 1, 2, 3];
	const SPEEDS: { value: TripOptions['changeSpeed']; label: () => string }[] = [
		{ value: 'slow', label: m.speed_slow },
		{ value: 'normal', label: m.speed_normal },
		{ value: 'fast', label: m.speed_fast }
	];
	const PREFER: { value: TripOptions['prefer']; label: () => string }[] = [
		{ value: 'fastest', label: m.prefer_fastest },
		{ value: 'fewestChanges', label: m.prefer_fewestChanges },
		{ value: 'leastWalking', label: m.prefer_leastWalking }
	];

	const set = (patch: Partial<TripOptions>) => onchange({ ...options, ...patch });
	const setMode = (mode: Mode, on: boolean) => set({ modes: { ...options.modes, [mode]: on } });
	const reset = () => onchange({ ...DEFAULT_OPTIONS, modes: { ...DEFAULT_OPTIONS.modes } });
</script>

{#snippet toggle(
	key: string,
	label: string,
	hint: string | undefined,
	checked: boolean,
	change: (on: boolean) => void
)}
	<label class="toggle">
		<span class="text">
			<span id="{id}-{key}-label">{label}</span>
			{#if hint}<span class="hint" id="{id}-{key}-hint">{hint}</span>{/if}
		</span>
		<input
			type="checkbox"
			aria-labelledby="{id}-{key}-label"
			aria-describedby={hint ? `${id}-${key}-hint` : undefined}
			{checked}
			onchange={(e) => change(e.currentTarget.checked)}
		/>
		<span class="switch" aria-hidden="true"></span>
	</label>
{/snippet}

{#snippet segmented<T>(
	key: string,
	legend: string,
	hint: string | undefined,
	choices: { value: T; label: string }[],
	value: T,
	change: (v: T) => void
)}
	<fieldset
		role="radiogroup"
		class="group"
		aria-describedby={hint ? `${id}-${key}-hint` : undefined}
	>
		<legend>{legend}</legend>
		{#if hint}<p class="hint" id="{id}-{key}-hint">{hint}</p>{/if}
		<div class="segments">
			{#each choices as c (c.value)}
				<label class="segment">
					<input
						type="radio"
						name="{id}-{key}"
						checked={c.value === value}
						onchange={() => change(c.value)}
					/>
					<span>{c.label}</span>
				</label>
			{/each}
		</div>
	</fieldset>
{/snippet}

<Sheet bind:open title={m.options_title()}>
	<div class="sections">
		<fieldset class="group">
			<legend>{m.options_modes()}</legend>
			<div class="toggles">
				{#each MODES as row (row.mode)}
					{@render toggle(row.mode, row.label(), row.hint?.(), options.modes[row.mode], (on) =>
						setMode(row.mode, on)
					)}
				{/each}
			</div>
		</fieldset>

		{@render segmented(
			'changes',
			m.options_maxChanges(),
			undefined,
			MAX_CHANGES.map((n) => ({
				value: n,
				label: n === null ? m.options_maxChanges_any() : String(n)
			})),
			options.maxChanges,
			(v) => set({ maxChanges: v })
		)}

		{@render segmented(
			'speed',
			m.options_changeSpeed(),
			m.options_changeSpeed_hint(),
			SPEEDS.map((s) => ({ value: s.value, label: s.label() })),
			options.changeSpeed,
			(v) => set({ changeSpeed: v })
		)}

		{@render segmented(
			'prefer',
			m.options_prefer(),
			undefined,
			PREFER.map((p) => ({ value: p.value, label: p.label() })),
			options.prefer,
			(v) => set({ prefer: v })
		)}

		<div class="toggles">
			{@render toggle(
				'stepFree',
				m.options_stepFree(),
				m.options_stepFree_hint(),
				options.stepFree,
				(on) => set({ stepFree: on })
			)}
		</div>
	</div>

	{#snippet footer()}
		<button type="button" class="btn" onclick={reset}>{m.options_reset()}</button>
		<button type="button" class="btn btn-primary" onclick={() => (open = false)}>
			{m.action_done()}
		</button>
	{/snippet}
</Sheet>

<style>
	.sections {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
	}

	.group {
		margin: 0;
		padding: 0;
		border: 0;
		min-inline-size: 0;
	}

	legend {
		padding: 0;
		margin-block-end: 0.5rem;
		font-weight: 650;
	}

	.hint {
		display: block;
		font-size: 0.875rem;
		color: var(--text-muted);
	}

	.group > .hint {
		margin-block: -0.375rem 0.5rem;
	}

	/* Toggle rows: the whole row is the label, the switch is drawn after the hidden checkbox. */
	.toggles {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		overflow: hidden;
	}

	.toggle {
		position: relative;
		display: flex;
		align-items: center;
		gap: 1rem;
		min-block-size: 3.25rem;
		padding: 0.5rem 0.875rem;
		cursor: pointer;
	}

	.toggle + .toggle {
		border-block-start: 1px solid var(--border);
	}

	.toggle:hover {
		background: var(--surface-2);
	}

	.text {
		flex: 1;
		min-inline-size: 0;
	}

	.toggle input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.switch {
		flex-shrink: 0;
		position: relative;
		inline-size: 2.75rem;
		block-size: 1.625rem;
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		background: var(--surface-2);
		transition:
			background-color 0.15s var(--ease),
			border-color 0.15s var(--ease);
	}

	.switch::after {
		content: '';
		position: absolute;
		inset-block-start: 0.1875rem;
		inset-inline-start: 0.1875rem;
		inline-size: 1.125rem;
		block-size: 1.125rem;
		border-radius: 999px;
		background: var(--text-muted);
		transition:
			inset-inline-start 0.15s var(--ease),
			background-color 0.15s var(--ease);
	}

	.toggle input:checked ~ .switch {
		border-color: var(--accent);
		background: var(--accent);
	}

	.toggle input:checked ~ .switch::after {
		inset-inline-start: calc(100% - 1.3125rem);
		background: var(--on-accent);
	}

	.toggle input:focus-visible ~ .switch {
		outline: 3px solid var(--focus);
		outline-offset: 2px;
	}

	/* Segmented choices: real radios, visually hidden, the label is the segment. */
	.segments {
		display: flex;
		gap: 0.25rem;
		padding: 0.25rem;
		border-radius: calc(var(--radius) + 0.25rem);
		background: var(--surface-2);
	}

	.segment {
		position: relative;
		flex: 1 1 0;
		display: grid;
		place-items: center;
		min-inline-size: 0;
		min-block-size: var(--tap);
		padding-inline: 0.375rem;
		border-radius: var(--radius);
		color: var(--text-muted);
		font-weight: 600;
		text-align: center;
		line-height: 1.2;
		cursor: pointer;
	}

	/* The five-way max-changes choice: its first segment ("Any") carries a longer word. */
	.segments:has(> :nth-child(5)) .segment:first-child {
		flex-grow: 2.4;
	}

	.segment input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.segment:has(input:checked) {
		background: var(--surface);
		color: var(--text);
		box-shadow:
			0 0 0 1px var(--border-strong),
			0 1px 2px rgb(0 0 0 / 12%);
	}

	.segment:has(input:focus-visible) {
		outline: 3px solid var(--focus);
		outline-offset: 1px;
	}
</style>
