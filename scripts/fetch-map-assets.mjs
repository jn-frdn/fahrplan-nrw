// Map glyphs and sprites for the Protomaps basemap style, served as the app's own static files
// (no font or sprite CDN at runtime). Runs before `build` and `dev`: downloads one archive of
// protomaps/basemaps-assets at a pinned commit, checks it, and copies what the style uses into
// static/map/ (gitignored). Does nothing when static/map/ already holds this commit's files, so
// builds need no network once the assets are there.
//
// `--soft` (dev): a failed download only warns; the map then shows no labels or icons.
//
// Licences: fonts SIL OFL 1.1 (copied as fonts/OFL.txt); sprites derived from tangrams/icons,
// MIT (notice written as sprites/LICENSE.md). Credited on the About page.
import { spawnSync } from 'node:child_process';
import {
	cpSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const COMMIT = '028c18f713baecad011301ff7a69acc39bcc2ae7'; // basemaps-assets main, 2025-10-31
const ARCHIVE = `https://codeload.github.com/protomaps/basemaps-assets/tar.gz/${COMMIT}`;
const FONTS = ['Noto Sans Regular', 'Noto Sans Medium', 'Noto Sans Italic'];
const RANGES = 256; // 0-255 … 65280-65535: one glyph file per range of 256 code points
const SPRITES = ['light', 'dark'].flatMap((s) =>
	[s, `${s}@2x`].flatMap((n) => [`${n}.json`, `${n}.png`])
);
// The archive is ~6 MB; far outside this range it is not the file we expect.
const ARCHIVE_BYTES = { min: 2_000_000, max: 40_000_000 };

const OUT = 'static/map';
const STAMP = join(OUT, '.commit');
const LEFTOVER = `${OUT}.new`; // staging folder of earlier versions of this script
const TIMEOUT_MS = 60_000;
const soft = process.argv.includes('--soft');

const SPRITE_NOTICE = `Sprites from protomaps/basemaps-assets (commit ${COMMIT}),
derived from tangrams/icons:

The MIT License (MIT)

Copyright (c) 2017 Mapzen

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

/**
 * Size of a regular file; 0 for anything else (missing, a folder, a symbolic link).
 * @param {string} file
 */
function fileSize(file) {
	try {
		const st = lstatSync(file);
		return st.isFile() ? st.size : 0;
	} catch {
		return 0;
	}
}

/** cpSync filter: never copy a symbolic link out of the archive. */
const noLinks = (/** @type {string} */ src) => !lstatSync(src).isSymbolicLink();

function present() {
	return existsSync(STAMP) && readFileSync(STAMP, 'utf8').trim() === COMMIT;
}

/**
 * Throws unless `dir` (an extracted archive) has every file the style needs, plausibly sized.
 * @param {string} dir
 */
function check(dir) {
	for (const font of FONTS) {
		const files = readdirSync(join(dir, 'fonts', font)).filter(
			(f) => f.endsWith('.pbf') && fileSize(join(dir, 'fonts', font, f)) > 0
		);
		if (files.length !== RANGES) throw new Error(`${font}: ${files.length} glyph files`);
		if (fileSize(join(dir, 'fonts', font, '0-255.pbf')) < 1000)
			throw new Error(`${font}: Latin glyphs missing`);
	}
	const ofl = join(dir, 'fonts', 'OFL.txt');
	if (fileSize(ofl) === 0 || !readFileSync(ofl, 'utf8').includes('SIL OPEN FONT LICENSE'))
		throw new Error('fonts/OFL.txt missing');
	for (const name of SPRITES) {
		const file = join(dir, 'sprites', 'v4', name);
		if (fileSize(file) < 500) throw new Error(`sprite ${name} missing or too small`);
		if (name.endsWith('.json')) JSON.parse(readFileSync(file, 'utf8'));
	}
}

async function fetchAssets() {
	const res = await fetch(ARCHIVE, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
	const bytes = Buffer.from(await res.arrayBuffer());
	if (bytes.length < ARCHIVE_BYTES.min || bytes.length > ARCHIVE_BYTES.max)
		throw new Error(`unexpected archive size ${bytes.length}`);

	// The archive goes into its own new, empty folder; only known paths are copied out of it.
	const work = mkdtempSync(join(tmpdir(), 'fahrplan-map-'));
	try {
		const archive = join(work, 'assets.tar.gz');
		const unpacked = join(work, 'x');
		mkdirSync(unpacked);
		writeFileSync(archive, bytes);
		const tar = spawnSync('tar', ['-xzf', archive, '-C', unpacked, '--strip-components=1'], {
			stdio: 'inherit'
		});
		if (tar.status !== 0) throw new Error('could not unpack the archive');
		check(unpacked);

		// Staged in the temp folder (never under static/, so a half-done copy can't ship), then
		// copied in; the stamp is written last, so an interrupted copy is fetched again.
		const next = join(work, 'map');
		const copy = (/** @type {string} */ from, /** @type {string} */ to) =>
			cpSync(from, to, { recursive: true, filter: noLinks });
		for (const font of FONTS) copy(join(unpacked, 'fonts', font), join(next, 'fonts', font));
		copy(join(unpacked, 'fonts', 'OFL.txt'), join(next, 'fonts', 'OFL.txt'));
		for (const name of SPRITES) {
			copy(join(unpacked, 'sprites', 'v4', name), join(next, 'sprites', 'v4', name));
		}
		writeFileSync(join(next, 'sprites', 'LICENSE.md'), SPRITE_NOTICE);
		rmSync(OUT, { recursive: true, force: true });
		try {
			copy(next, OUT);
			writeFileSync(STAMP, `${COMMIT}\n`);
		} catch (e) {
			rmSync(OUT, { recursive: true, force: true }); // nothing half-copied may ship
			throw e;
		}
		console.log(`fetch-map-assets: ${OUT}/ ready (basemaps-assets ${COMMIT.slice(0, 7)})`);
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

rmSync(LEFTOVER, { recursive: true, force: true });
if (present()) {
	console.log(`fetch-map-assets: ${OUT}/ present, skipped`);
} else {
	try {
		await fetchAssets();
	} catch (e) {
		const msg = `fetch-map-assets: ${e instanceof Error ? e.message : String(e)}`;
		if (!soft) {
			console.error(msg);
			process.exit(1);
		}
		console.warn(`${msg} (the map will have no labels or icons)`);
	}
}
