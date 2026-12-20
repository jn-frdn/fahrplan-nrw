<script lang="ts" module>
	// Simple 24 px line icons, drawn for this app (no icon library). Decorative only: the
	// element using an icon carries the accessible name.
	const CROSSHAIR = [
		'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0',
		'M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
		'M12 2v3',
		'M12 19v3',
		'M2 12h3',
		'M19 12h3'
	];

	const PATHS = {
		plan: [
			'M8 19h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16',
			'M4 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
			'M16 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0'
		],
		departures: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 7v5l3 2'],
		nearby: [
			'M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z',
			'M9.5 9.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0'
		],
		saved: ['M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z'],
		disruptions: [
			'M10.3 4.2 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z',
			'M12 9.5v4',
			'M12 17h.01'
		],
		info: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 11v5', 'M12 7.5h.01'],
		globe: [
			'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0',
			'M3.5 9h17',
			'M3.5 15h17',
			'M12 3c-2.5 2.6-3.5 5.6-3.5 9s1 6.4 3.5 9c2.5-2.6 3.5-5.6 3.5-9s-1-6.4-3.5-9z'
		],
		locate: CROSSHAIR,
		close: ['M6 6l12 12', 'M18 6 6 18'],
		stop: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M9 8v8', 'M15 8v8', 'M9 12h6'],
		address: ['M4 11l8-7 8 7', 'M6 9.5V20h12V9.5', 'M10 20v-5h4v5'],
		poi: [
			'M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z',
			'M12 6.8l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 8.9l2-.3z'
		],
		street: ['M8 3 5 21', 'M16 3l3 18', 'M12 4v3', 'M12 10.5v3', 'M12 17v3'],
		coord: CROSSHAIR,
		other: ['M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
		recent: ['M4 12a8 8 0 1 0 2.4-5.7', 'M4 4.5V9h4.5', 'M12 8v4l3 2'],
		alert: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 7.5v5.5', 'M12 16.5h.01'],
		refresh: [
			'M20 11a8 8 0 0 0-14.6-4.4L4 8.5',
			'M4 4v4.5h4.5',
			'M4 13a8 8 0 0 0 14.6 4.4l1.4-1.9',
			'M20 20v-4.5h-4.5'
		],
		more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
		chevron: ['m6 9 6 6 6-6'],
		edit: ['M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16z', 'M13.5 6.5l4 4'],
		trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
		swap: ['M8 20V4', 'M4 8l4-4 4 4', 'M16 4v16', 'M12 16l4 4 4-4'],
		sliders: ['M4 7h10', 'M18 7h2', 'M14 5v4', 'M4 17h2', 'M10 17h10', 'M10 15v4'],
		link: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
		arrow: ['M4 12h15', 'M13 6l6 6-6 6'],
		back: ['M20 12H5', 'M11 6l-6 6 6 6'],
		walk: [
			'M12 4.5a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0-3.5 0',
			'M9 21l2.6-6.2',
			'M15.5 21l-1.4-4.6-2.6-2.4 1.1-5.2',
			'M6.5 12.5l2.2-3.6 4.4-.9 2.3 3.2 2.6.9'
		]
	} as const;

	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	let {
		name,
		size = 22,
		mirror = false
	}: {
		name: IconName;
		size?: number;
		/** Flip in right-to-left layouts (arrows, timelines). */ mirror?: boolean;
	} = $props();
</script>

<svg
	class="icon"
	class:mirror
	class:dots={name === 'more'}
	width={size}
	height={size}
	viewBox="0 0 24 24"
	aria-hidden="true"
	focusable="false"
>
	{#each PATHS[name] as d, i (i)}
		<path {d} />
	{/each}
</svg>

<style>
	.icon {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.9;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.dots {
		stroke-width: 3;
	}

	:global([dir='rtl']) .mirror {
		transform: scaleX(-1);
	}
</style>
