// Writes build/_headers (Cloudflare Pages): the CSP SvelteKit put into index.html as a <meta>
// (with its script hash) is repeated as a real header, plus the other security headers.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { appGraph } from './app-graph.mjs';

const dir = process.argv[2] ?? (process.env.PSEUDO === '1' ? 'build-pseudo' : 'build');
const html = readFileSync(`${dir}/index.html`, 'utf8');
const csp = html.match(/<meta http-equiv="content-security-policy" content="([^"]+)"/)?.[1];
if (!csp) {
	console.error('write-headers: no CSP meta tag in index.html.');
	process.exit(1);
}
const connect = "connect-src 'self' https://www.westfalenfahrplan.de https://fahrplan-tiles.01j.uk";
if (!csp.includes(connect + ';')) {
	console.error('write-headers: unexpected connect-src in the CSP.');
	process.exit(1);
}
const headers = `/*
  Content-Security-Policy: ${csp}
  Referrer-Policy: no-referrer
  Permissions-Policy: geolocation=(self), camera=(), microphone=()
  X-Content-Type-Options: nosniff
  Cross-Origin-Opener-Policy: same-origin

/_app/immutable/*
  Cache-Control: public, max-age=31536000, immutable

/service-worker.js
  Cache-Control: no-cache

/index.html
  Cache-Control: no-cache
`;
writeFileSync(`${dir}/_headers`, headers);
console.log(
	`write-headers: wrote ${dir}/_headers${existsSync(`${dir}/_headers`) ? '' : ' (failed)'}.`
);

// Map-only chunks (MapView's lazy imports) are not precached by the service worker; it caches
// them at runtime on first use. The worker reads this list at install.
writeFileSync(`${dir}/precache-exclude.json`, JSON.stringify([...appGraph(dir).map].sort()));
