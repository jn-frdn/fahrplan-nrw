import DOMPurify from 'dompurify';
import type { Note } from './types';

function obj(v: unknown): Record<string, unknown> | null {
	return v !== null && typeof v === 'object' && !Array.isArray(v)
		? (v as Record<string, unknown>)
		: null;
}

function str(v: unknown): string {
	return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

const ALLOWED_TAGS = [
	'a', 'b', 'strong', 'i', 'em', 'u', 's', 'small', 'sub', 'sup', 'br', 'p', 'div', 'span',
	'ul', 'ol', 'li', 'h3', 'h4', 'h5', 'h6'
]; // prettier-ignore
const ALLOWED_ATTR = ['href'];
const HTTP_ONLY = /^https?:/i;

let hooked = false;

function purifier(): typeof DOMPurify | null {
	if (!DOMPurify.isSupported) return null; // no DOM (plain Node): never pass markup through
	if (!hooked) {
		hooked = true;
		DOMPurify.addHook('afterSanitizeAttributes', (node) => {
			if (node.tagName !== 'A') return;
			if (node.hasAttribute('href')) {
				node.setAttribute('rel', 'noopener noreferrer');
				node.setAttribute('target', '_blank');
			}
		});
	}
	return DOMPurify;
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

/** Plain text: tags stripped, common entities decoded, nothing escaped (render with {text}, never {@html}). */
export function plainText(html: string): string {
	return html
		.replace(/<[^>]*>/g, ' ')
		.replace(
			/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,
			(m, dec?: string, hex?: string, name?: string) => {
				if (name) return ENTITIES[name.toLowerCase()] ?? m;
				const code = dec ? Number(dec) : parseInt(hex ?? '', 16);
				return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
			}
		)
		.replace(/\s+/g, ' ')
		.trim();
}

function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Safe HTML for notes: basic text markup and http(s) links only (links open in a new
 * tab with rel="noopener noreferrer"). Images, scripts, styles, iframes, event handlers
 * and other URL schemes are dropped. Without a DOM (plain Node) only escaped text is kept.
 */
export function sanitize(html: string): string {
	const p = purifier();
	if (!p) return escapeHtml(plainText(html));
	return p.sanitize(html, {
		ALLOWED_TAGS,
		ALLOWED_ATTR,
		ALLOWED_URI_REGEXP: HTTP_ONLY,
		ALLOW_DATA_ATTR: false,
		ALLOW_ARIA_ATTR: false
	});
}

/**
 * Notes from an EFA `infos` array (infoLinks) or `hints` array (plain text hints
 * such as "Klimaanlage"). Anything else gives [].
 */
export function parseNotes(infos: unknown): Note[] {
	if (!Array.isArray(infos)) return [];
	const notes: Note[] = [];
	infos.forEach((info, index) => {
		const entry = obj(info);
		if (!entry) return;
		const links = Array.isArray(entry.infoLinks) ? entry.infoLinks : [];
		const link = obj(links[0]);
		const id = str(entry.id) || str(link?.id) || `info-${index}`;
		if (!link) {
			const hint = str(entry.content);
			if (hint) notes.push({ id, title: plainText(hint), html: '' });
			return;
		}
		const html = sanitize(str(link.content));
		const title = plainText(str(link.urlText) || str(link.title));
		if (!html && !title) return;
		const note: Note = { id, title, html };
		const url = str(link.url);
		if (/^https?:/i.test(url)) note.url = url;
		notes.push(note);
	});
	return notes;
}
