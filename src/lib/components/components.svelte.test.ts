import { flushSync, mount, unmount, type Component } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAll } from '../state/storage.svelte';
import { applyLocale } from '../i18n/locale';
import { parseJourneys } from '../efa/trips';
import { readFileSync } from 'node:fs';
import ChipRow from './ChipRow.svelte';
import DelayBadge from './DelayBadge.svelte';
import ErrorBox from './ErrorBox.svelte';
import JourneyCard from './JourneyCard.svelte';
import LineBadge from './LineBadge.svelte';
import NoteBlock from './NoteBlock.svelte';
import Skeleton from './Skeleton.svelte';
import Time from './Time.svelte';

let mounted: ReturnType<typeof mount> | null = null;

function render<P extends Record<string, unknown>>(component: Component<P>, props: P): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	mounted = mount(component, { target, props });
	flushSync();
	return target;
}

beforeEach(() => {
	localStorage.clear();
	clearAll();
	applyLocale('en');
});

afterEach(() => {
	if (mounted) void unmount(mounted);
	mounted = null;
	document.body.innerHTML = '';
});

const at = (iso: string) => new Date(iso);

describe('DelayBadge', () => {
	it('shows the short text and gives screen readers the spoken one', () => {
		const el = render(DelayBadge, {
			planned: at('2026-12-18T13:30:00Z'),
			live: at('2026-12-18T13:33:00Z')
		});
		const badge = el.querySelector('.delay')!;
		expect(badge.textContent).toBe('⁦+3⁩');
		expect(badge.getAttribute('aria-label')).toBe('3 minutes late');
		expect(badge.getAttribute('data-tone')).toBe('minor');
	});
	it('says cancelled and no live data', () => {
		const cancelled = render(DelayBadge, { planned: at('2026-12-18T13:30:00Z'), cancelled: true });
		expect(cancelled.querySelector('.delay')!.getAttribute('aria-label')).toBe('cancelled');
		expect(cancelled.querySelector('.delay')!.getAttribute('data-tone')).toBe('cancelled');
		void unmount(mounted!);
		const planned = render(DelayBadge, { planned: at('2026-12-18T13:30:00Z') });
		expect(planned.querySelector('.delay')!.textContent).toBe('planned');
		expect(planned.querySelector('.delay')!.getAttribute('aria-label')).toBe(
			'no live data, planned time'
		);
	});
	it('follows a language switch', () => {
		const el = render(DelayBadge, {
			planned: at('2026-12-18T13:30:00Z'),
			live: at('2026-12-18T13:38:00Z')
		});
		applyLocale('de');
		flushSync();
		expect(el.querySelector('.delay')!.getAttribute('aria-label')).toBe('8 Minuten zu spät');
	});
});

describe('LineBadge', () => {
	it('colours by mode and isolates the line name', () => {
		const el = render(LineBadge, { line: 'RE6', mode: 'Regionalzug', productClass: 13 });
		const badge = el.querySelector('.line-badge')!;
		expect(badge.getAttribute('data-mode')).toBe('regional');
		expect(badge.querySelector('bdi')!.textContent).toBe('RE6');
		expect(badge.querySelector('.sr-only')!.textContent?.trim()).toBe('Regionalzug');
	});
	it('does not repeat a mode the line already names, and falls back to "other"', () => {
		const el = render(LineBadge, { line: 'Bus 25', mode: 'Bus', productClass: 42 });
		expect(el.querySelector('.line-badge')!.getAttribute('data-mode')).toBe('other');
		expect(el.querySelector('.sr-only')).toBeNull();
	});
});

describe('Time', () => {
	it('renders Berlin HH:MM in <time datetime> inside <bdi>', () => {
		const el = render(Time, { date: at('2026-12-18T13:05:00Z') });
		const time = el.querySelector('bdi > time')!;
		expect(time.textContent).toBe('14:05');
		expect(time.getAttribute('datetime')).toBe('2026-12-18T13:05:00.000Z');
		expect(el.querySelector('s')).toBeNull();
	});
	it('strikes a time that no longer holds', () => {
		const el = render(Time, { date: at('2026-07-01T08:00:00Z'), struck: true });
		expect(el.querySelector('bdi > s > time')!.textContent).toBe('10:00');
	});
});

describe('ErrorBox', () => {
	it('is an alert with the message and a working retry button', () => {
		const retry = vi.fn();
		const el = render(ErrorBox, { message: "The journey planner didn't answer.", onretry: retry });
		expect(el.querySelector('[role="alert"]')!.textContent).toContain(
			"The journey planner didn't answer."
		);
		el.querySelector('button')!.click();
		expect(retry).toHaveBeenCalledOnce();
	});
	it('has no button without onretry', () => {
		const el = render(ErrorBox, { message: 'x' });
		expect(el.querySelector('button')).toBeNull();
	});
});

describe('NoteBlock', () => {
	it('folds out sanitised German text with a safe source link', () => {
		const el = render(NoteBlock, {
			note: {
				id: 'n1',
				title: 'Bauarbeiten',
				html: '<p>Ersatzverkehr</p><img src=x onerror="alert(1)"><script>alert(2)</script>',
				url: 'https://www.westfalenfahrplan.de/info'
			}
		});
		const details = el.querySelector('details')!;
		expect(details.querySelector('summary')!.textContent).toContain('Bauarbeiten');
		const body = details.querySelector('.body')!;
		expect(body.getAttribute('lang')).toBe('de');
		expect(body.innerHTML).toContain('<p>Ersatzverkehr</p>');
		expect(body.querySelector('img, script')).toBeNull();
		const link = details.querySelector('a')!;
		expect(link.getAttribute('rel')).toBe('noopener noreferrer');
		expect(link.textContent).toContain('More information');
	});
	it('shows a hint without body as plain text', () => {
		const el = render(NoteBlock, { note: { id: 'h', title: 'Klimaanlage', html: '' } });
		expect(el.querySelector('details')).toBeNull();
		expect(el.textContent).toContain('Klimaanlage');
	});
});

describe('ChipRow', () => {
	it('picks a chip and opens its menu', () => {
		const pick = vi.fn();
		const menu = vi.fn();
		const el = render(ChipRow, {
			label: 'Saved places',
			items: [
				{ key: 'a', text: 'Bahnhof', icon: 'saved' },
				{ key: 'b', text: 'Jahnplatz' }
			],
			onpick: pick,
			onmenu: menu
		});
		expect(el.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Saved places');
		const buttons = el.querySelectorAll('button');
		expect(buttons).toHaveLength(4);
		buttons[2].click();
		expect(pick).toHaveBeenCalledWith('b');
		buttons[1].click();
		expect(menu).toHaveBeenCalledWith('a', buttons[1]);
		expect(buttons[1].getAttribute('aria-label')).toBe('Options for ⁨Bahnhof⁩');
		expect(buttons[1].getAttribute('aria-haspopup')).toBe('dialog');
		expect(buttons[0].hasAttribute('aria-haspopup')).toBe(false);
	});
	it('renders nothing without items', () => {
		const el = render(ChipRow, { label: 'Recent', items: [], onpick: () => {} });
		expect(el.querySelector('[role="group"]')).toBeNull();
	});
});

describe('Skeleton', () => {
	it('is a status with a spoken label and the requested rows', () => {
		const el = render(Skeleton, { rows: 2, label: 'Loading departures…' });
		const status = el.querySelector('[role="status"]')!;
		expect(status.textContent).toContain('Loading departures…');
		expect(status.querySelectorAll('.block')).toHaveLength(2);
	});
});

describe('JourneyCard', () => {
	const jahnplatz = parseJourneys(
		JSON.parse(readFileSync('tests/fixtures/trip-hbf-jahnplatz.json', 'utf8'))
	);

	it('shows a long platform name as published, without "Pl."', () => {
		const el = render(JourneyCard, { journey: jahnplatz[0], href: '#/connection?k=1' });
		const where = el.querySelector('.where')!.textContent;
		expect(where).toContain('Gleis 4 (U)');
		expect(where).not.toContain('Pl.');
		expect(el.querySelector('a')!.getAttribute('href')).toBe('#/connection?k=1');
		expect(el.querySelector('.sr-only')!.textContent).toContain('Platform \u2068Gleis 4 (U)\u2069');
	});

	it('draws a walk as an icon; a walk-only trip has no lines and no platform', () => {
		const found = jahnplatz.find((j) => j.legs.every((l) => l.kind === 'walk'))!;
		// even if the walk starts at a platform: a platform is where a ride starts
		const leg = { ...found.legs[0], from: { ...found.legs[0].from, platform: '3' } };
		const walk = { ...found, legs: [leg] };
		const el = render(JourneyCard, { journey: walk, href: '#/connection?k=2' });
		expect(el.querySelectorAll('.walk svg')).toHaveLength(1);
		expect(el.querySelectorAll('.line-badge')).toHaveLength(0);
		const name = el.querySelector('.sr-only')!.textContent;
		expect(name).not.toContain('Lines');
		expect(name).not.toContain('Platform');
		expect(el.querySelector('.where')!.textContent).toContain('Bielefeld, Hauptbahnhof');
	});

	it('capitalises the parts of its name in the UI language', () => {
		applyLocale('tr');
		const el = render(JourneyCard, { journey: jahnplatz[0], href: '#' });
		const name = el.querySelector('.sr-only')!.textContent;
		expect(name.startsWith('Kalkış')).toBe(true);
		expect(name).not.toMatch(/\. [a-zçğıöşü]/);
	});
});
