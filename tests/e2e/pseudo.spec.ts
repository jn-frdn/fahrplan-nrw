import { expect, test } from './helpers';
import { SCREENS, setupScreens } from './screens';

// Runs only in the `pseudo` project, against build-pseudo/ (accented, ~40 % longer messages).
// Hard-coded UI text stays unaccented and is caught here; so is overflow at 390 px.
// Stop names, lines and notes are German data and are allowed to be plain ASCII; dates in <time>
// come from Intl ("20 December 2026"), not from messages.
const DATA =
	/English|Stadtbahn|Regional|Bielefeld|Paderborn|Jahnplatz|Hbf|Hauptbahnhof|Gleis|Bstg|Bus|RE|RB|S\d|STB|Abfahrt|Richtung/;

for (const screen of SCREENS) {
	test(`${screen.name}: no hard-coded text, no overflow`, async ({ page }) => {
		await setupScreens(page);
		await screen.open(page);
		const bare = await page.evaluate((dataSrc) => {
			const data = new RegExp(dataSrc);
			const out: string[] = [];
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			for (let n = walker.nextNode(); n; n = walker.nextNode()) {
				const text = (n.textContent ?? '').trim();
				const el = n.parentElement;
				if (!el || !/[A-Za-z]{4,}/.test(text) || /[\u0080-\uffff]/.test(text)) continue;
				if (['SCRIPT', 'STYLE'].includes(el.tagName) || data.test(text)) continue;
				if (el.closest('bdi, time, [lang="de"], svg, .sr-only[aria-hidden]')) continue;
				out.push(text.slice(0, 60));
			}
			for (const el of document.querySelectorAll('[aria-label], [title], [placeholder]')) {
				for (const a of ['aria-label', 'title', 'placeholder']) {
					const v = el.getAttribute(a);
					if (v && /[A-Za-z]{4,}/.test(v) && !/[\u0080-\uffff]/.test(v) && !data.test(v))
						out.push(`${a}=${v}`);
				}
			}
			return out;
		}, DATA.source);
		expect(bare).toEqual([]);
		const over = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(over).toBeLessThanOrEqual(0);
	});
}
