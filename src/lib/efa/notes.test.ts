// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseNotes, sanitize } from './notes';

describe('sanitize', () => {
	it('keeps links with rel/target and drops event handlers and images', () => {
		const out = sanitize('<img src=x onerror=alert(1)><a href="https://x.example/p">x</a>');
		expect(out).not.toContain('img');
		expect(out).not.toContain('onerror');
		const a = new DOMParser().parseFromString(out, 'text/html').querySelector('a')!;
		expect(a.getAttribute('href')).toBe('https://x.example/p');
		expect(a.getAttribute('rel')).toBe('noopener noreferrer');
		expect(a.getAttribute('target')).toBe('_blank');
	});

	it('strips scripts, styles, iframes and non-http links', () => {
		const out = sanitize(
			'<p style="color:red">a</p><script>alert(1)</script><style>p{}</style>' +
				'<iframe src="https://x.example"></iframe><a href="javascript:alert(1)">j</a>' +
				'<a href="mailto:a@b.example">m</a><a href="data:text/html,x">d</a>'
		);
		expect(out).not.toMatch(/script|style|iframe|javascript|mailto|data:/i);
		expect(out).toContain('<p>a</p>');
	});
});

describe('parseNotes', () => {
	it('sanitises the html of an info link', () => {
		const notes = parseNotes([
			{
				id: 'n1',
				infoLinks: [
					{
						urlText: 'Title',
						url: 'https://x.example/n',
						content: '<b>Hi</b><img src=x onerror=alert(1)>'
					}
				]
			}
		]);
		expect(notes).toEqual([
			{ id: 'n1', title: 'Title', html: '<b>Hi</b>', url: 'https://x.example/n' }
		]);
	});

	it('takes plain hints as text', () => {
		expect(parseNotes([{ content: 'Klimaanlage <script>x</script>' }])).toEqual([
			{ id: 'info-0', title: 'Klimaanlage x', html: '' }
		]);
	});

	it('keeps titles plain text: & stays &, tags are stripped', () => {
		const [hint, link] = parseNotes([
			{ content: 'Fahrrad & Hund <b>erlaubt</b>' },
			{ id: 'l', infoLinks: [{ title: 'A &amp; B <i>x</i>', content: 'c' }] }
		]);
		expect(hint.title).toBe('Fahrrad & Hund erlaubt');
		expect(link.title).toBe('A & B x');
	});

	it('gives [] for malformed input', () => {
		expect(parseNotes(null)).toEqual([]);
		expect(parseNotes({})).toEqual([]);
		expect(parseNotes('<html>')).toEqual([]);
		expect(parseNotes([null, 3, 'x', {}])).toEqual([]);
	});
});
