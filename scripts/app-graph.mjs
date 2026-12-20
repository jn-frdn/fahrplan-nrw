// Import graph of a build: which JS is "app" (loaded by the app itself) and which is map-only
// (reachable only through MapView's dynamic imports of maplibre-gl, map/style.ts, pmtiles ...).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';

const STATIC = /(?:\bfrom|\bimport)\s*["'`](\.{1,2}\/[^"'`]+\.m?js)["'`]/g;
const DYNAMIC = /\bimport\(\s*["'`](\.{1,2}\/[^"'`]+\.m?js)["'`]/g;

/**
 * @param {string} dir
 * @returns {{ all: Set<string>, app: Set<string>, map: Set<string> }} paths like /_app/immutable/x.js */
export function appGraph(dir) {
	const root = join(dir, '_app');
	/** @type {Set<string>} */
	const all = new Set(
		readdirSync(root, { recursive: true, withFileTypes: true })
			.filter((e) => e.isFile() && /\.m?js$/.test(e.name))
			.map((e) => `/_app/${posix.relative(root, join(e.parentPath, e.name).split('\\').join('/'))}`)
	);
	const read = (/** @type {string} */ p) => {
		const file = join(dir, p);
		if (!existsSync(file)) throw new Error(`app-graph: ${p} is referenced but missing`);
		return readFileSync(file, 'utf8');
	};
	const resolveRef = (/** @type {string} */ from, /** @type {string} */ ref) =>
		posix.normalize(posix.join(posix.dirname(from), ref));
	/** @type {Map<string, { stat: string[], dyn: string[], lib: boolean }>} */
	const edges = new Map(); // file -> { stat: string[], dyn: string[] }
	for (const p of all) {
		const src = read(p);
		edges.set(p, {
			stat: [...src.matchAll(STATIC)].map((m) => resolveRef(p, m[1])),
			dyn: [...src.matchAll(DYNAMIC)].map((m) => resolveRef(p, m[1])),
			lib: (src.match(/maplibre/gi) ?? []).length >= 20
		});
	}
	for (const [p, e] of edges)
		for (const t of [...e.stat, ...e.dyn])
			if (!all.has(t)) throw new Error(`app-graph: ${p} imports missing ${t}`);
	const libs = new Set([...edges].filter(([, e]) => e.lib).map(([p]) => p));
	if (libs.size === 0) throw new Error('app-graph: maplibre chunk not found');
	// Files that dynamically import the library: all their dynamic imports are map-only roots.
	/** @type {Set<string>} */
	const mapRoots = new Set();
	const blocked = new Set(); // "from->to" dynamic edges removed from the app graph
	for (const [p, e] of edges) {
		if (e.dyn.some((t) => libs.has(t))) {
			for (const t of e.dyn) {
				mapRoots.add(t);
				blocked.add(`${p}->${t}`);
			}
		}
	}
	const html = read('index.html');
	const entries = [...html.matchAll(/["'(](\/_app\/[^"'()\s]+\.m?js)["')]/g)].map((m) => m[1]);
	/** @type {Set<string>} */
	const app = new Set();
	const queue = [...entries];
	while (queue.length > 0) {
		const p = /** @type {string} */ (queue.pop());
		if (app.has(p)) continue;
		if (!edges.has(p)) throw new Error(`app-graph: index.html references missing ${p}`);
		app.add(p);
		const e = /** @type {{ stat: string[], dyn: string[] }} */ (edges.get(p));
		for (const t of e.stat) queue.push(t);
		for (const t of e.dyn) if (!blocked.has(`${p}->${t}`)) queue.push(t);
	}
	const map = new Set([...all].filter((p) => !app.has(p)));
	return { all, app, map };
}
