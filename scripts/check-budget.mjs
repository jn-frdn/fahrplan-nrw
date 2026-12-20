// Budget check: `node scripts/check-budget.mjs [dir]` sums the gzipped JavaScript of the app
// without the map (every build JS file except those reachable only through MapView's dynamic
// imports; see app-graph.mjs) and fails above 150 KB. A missing referenced file also fails.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { appGraph } from './app-graph.mjs';

const LIMIT = 150 * 1024;
const dir = process.argv[2] ?? 'build';
let graph;
try {
	graph = appGraph(dir);
} catch (error) {
	console.error(`check-budget: ${/** @type {Error} */ (error).message}`);
	process.exit(1);
}
const gz = (/** @type {Set<string>} */ files) =>
	[...files].reduce((sum, p) => sum + gzipSync(readFileSync(join(dir, p)), { level: 9 }).length, 0);
const total = gz(graph.app);
const kb = (total / 1024).toFixed(1);
console.log(
	`check-budget: ${kb} KB gzipped app JS (${graph.app.size} files; ${graph.map.size} map-only files, ${(gz(graph.map) / 1024).toFixed(1)} KB, excluded); budget 150 KB.`
);
if (total === 0 || total > LIMIT) {
	console.error('check-budget: over budget (or no JavaScript found).');
	process.exit(1);
}
