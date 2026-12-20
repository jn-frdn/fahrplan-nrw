// Tiny static server with SPA fallback: `node scripts/serve-static.mjs <dir> <port>`.
// Used by the pseudo-locale e2e run to serve build-pseudo/ (vite preview serves build/).
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const [dirArg = 'build-pseudo', port = '4184'] = process.argv.slice(2);
const dir = resolve(dirArg);
/** @type {Record<string, string>} */
const types = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.txt': 'text/plain'
};
/** Rules of <dir>/_headers (Cloudflare Pages format): a path pattern, then indented `Name: value` lines. */
function readRules() {
	const file = resolve(dir, '_headers');
	/** @type {{ match: (path: string) => boolean, headers: [string, string][] }[]} */
	const rules = [];
	if (!existsSync(file)) return rules;
	for (const line of readFileSync(file, 'utf8').split('\n')) {
		if (line.trim() === '') continue;
		if (!/^\s/.test(line)) {
			const pattern = line.trim();
			const match = pattern.includes('*')
				? (/** @type {string} */ path) => path.startsWith(pattern.slice(0, pattern.indexOf('*')))
				: (/** @type {string} */ path) => path === pattern;
			rules.push({ match, headers: [] });
		} else {
			const i = line.indexOf(':');
			rules.at(-1)?.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
		}
	}
	return rules;
}
const rules = readRules();

createServer((req, res) => {
	const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
	for (const rule of rules) {
		if (rule.match(path)) for (const [name, value] of rule.headers) res.setHeader(name, value);
	}
	let file = resolve(dir, `.${path}`);
	const inside = file === dir || file.startsWith(dir + sep);
	if (!inside || !existsSync(file) || !statSync(file).isFile()) {
		if (!inside || extname(path) !== '') {
			res.statusCode = 404;
			res.end('not found');
			return;
		}
		file = resolve(dir, 'index.html'); // SPA fallback, extensionless paths only
	}
	res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
	res.end(readFileSync(file));
}).listen(Number(port), '127.0.0.1');
