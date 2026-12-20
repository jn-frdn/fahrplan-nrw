# Fahrplan

Phone-first, seven-language (en de tr ru ar uk el), privacy-focused journey planner for NRW. A static SvelteKit site that calls westfalenfahrplan's EFA API straight from the browser. Map tiles come from a self-hosted `go-pmtiles` server (see `tiles/`). No server code.

## Commands

Node 24 (`nvm use`).

- `npm run dev` / `build` / `preview`
- `npm run check` (svelte-check), `lint` (eslint + stylelint), `format` / `format:check`
- `npm test` (Vitest), `npm run test:e2e` (Playwright, Chromium), `npm run test:live` (opt-in, real network)
- `npm run verify` must pass before every commit.

## Global constraints

- EFA base: one constant `EFA_BASE` in `src/lib/efa/client.ts`. Requests are CORS-simple GETs only (no custom headers, no credentials), always with `outputFormat=rapidJSON`, `coordOutputFormat=WGS84[dd.ddddd]`, `locationServerActive=1` (plus `useRealtime=1` for times).
- All times are Europe/Berlin (`Intl.DateTimeFormat`, `timeZone: 'Europe/Berlin'`).
- Hash routing only; `Referrer-Policy: no-referrer`.
- CSP `connect-src 'self' https://www.westfalenfahrplan.de https://fahrplan-tiles.01j.uk`.
- Languages `en de tr ru ar uk el`; `ar` is RTL; plurals via `Intl.PluralRules`; Latin digits for times, platforms, lines; stop names and notes stay German.
- CSS logical properties only (stylelint enforces it).
- Limits: saved places 30, recent 10, saved stops 12, saved trips 20.
- Refresh: results 60 s, departures 30 s, only while the tab is visible. Suggestions debounced 250 ms, aborted when superseded.
- Budgets: app JS without the map <= 150 KB gzipped; WCAG 2.2 AA; touch targets >= 44 px.

## Privacy rules

- No cookies, analytics, trackers, font CDNs or third-party requests.
- Place IDs and coordinates never appear in a path or query that reaches a server.
- No private data (home address, private searches, coordinates of people) in the repo, fixtures, logs or error texts. Fixtures use only Bielefeld Hbf, Jahnplatz, Koeln Hbf, Paderborn Hbf.
- State lives only in device-local, versioned localStorage.
