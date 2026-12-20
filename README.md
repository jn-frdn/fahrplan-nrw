# Fahrplan

A phone-first, privacy-focused journey planner for NRW (Germany), live at <https://fahrplan.01j.uk>.

- Journeys with real-time data, departure boards, a stop-by-stop view of each ride, nearby stops on a map, disruptions, saved places and trips
- Seven languages: German, English, Greek, Turkish, Arabic, Ukrainian, Russian
- Installable as an app (PWA)
- No accounts, no cookies, no tracking: the browser talks to the public westfalenfahrplan (EFA) interface directly, and saved data stays in the browser

This is a hobby project, not an official app of any transport company or association. Parts of it were written with AI assistance.

## Usage

Requires Node 24 (`nvm use`).

```sh
npm install
npx playwright install chromium
npm run dev       # development server
npm run verify    # check, lint, format, unit tests, build, e2e
```

`npm run build` writes a static site to `build/`. `scripts/deploy.sh` deploys it to Cloudflare Pages with `wrangler`.
Map tiles are served by a separate `go-pmtiles` server; see [`tiles/`](tiles/README.md). Point the app at your own with `PUBLIC_TILES_URL`, and update the CSP in `scripts/write-headers.mjs`.

See `AGENTS.md` for the project rules.

## Licence

[MIT](LICENSE). Map data © OpenStreetMap contributors (ODbL), basemap by Protomaps. Timetable data comes from the public westfalenfahrplan interface.
