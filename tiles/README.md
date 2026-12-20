# Map tiles

The map uses a Protomaps vector tile extract of NRW and surroundings (bbox 5.8,50.3,9.5,52.6, maxzoom 15, ~1.4 GB),
served by `go-pmtiles` as `/nrw.json` and `/nrw/{z}/{x}/{y}.mvt`.

- Make or refresh the extract: `tiles/extract.sh [YYYYMMDD] [maxzoom]` (writes `~/.local/state/fahrplan/tiles/nrw.pmtiles`).
- Start the server: `docker compose -f tiles/compose.yaml up -d`; after a refresh, `restart`.
- The container publishes no port. It joins the external Docker network `proxy`, so put a reverse proxy or tunnel in front of it on that network (or adjust `compose.yaml`).
- `--cors` and `--public-url` in `compose.yaml` must match the site's origin and the tiles' public address.
- Request logging is off. Caching the tiles at a CDN for a few days keeps the load on the server low; tile URLs carry no user data.
- The healthcheck runs `go-pmtiles show` on the archive (the image has no shell or curl).
