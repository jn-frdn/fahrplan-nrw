// Deploy guard: `node scripts/assert-not-pseudo.mjs [dir]` exits 1 if the site folder (default
// build/) is missing or contains pseudo-locale text (a PSEUDO=1 build must never be deployed).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PSEUDO_MARKER } from './pseudo-marker.mjs';

const dir = process.argv[2] ?? 'build';
if (!existsSync(join(dir, 'index.html'))) {
	console.error(`assert-not-pseudo: ${dir}/index.html does not exist; build first.`);
	process.exit(1);
}
const hits = readdirSync(dir, { recursive: true, withFileTypes: true })
	.filter((e) => e.isFile())
	.map((e) => join(e.parentPath, e.name))
	.filter((file) => readFileSync(file, 'utf8').includes(PSEUDO_MARKER));
if (hits.length > 0) {
	console.error(`assert-not-pseudo: ${dir}/ is a pseudo-locale build (PSEUDO=1). Found in:`);
	for (const file of hits.slice(0, 10)) console.error(`  ${file}`);
	process.exit(1);
}
console.log(`assert-not-pseudo: ${dir}/ has no pseudo-locale text.`);
