#!/usr/bin/env bash
# Extract an NRW cut of the Protomaps planet build. Usage: tiles/extract.sh [YYYYMMDD] [maxzoom]
set -euo pipefail
DATE="${1:-$(date +%Y%m%d)}"
MAXZ="${2:-15}"
DIR="$HOME/.local/state/fahrplan/tiles"
mkdir -p "$DIR"
docker run --rm --user 1000:1000 -v "$DIR:/data" protomaps/go-pmtiles:v1.31.2 extract \
  "https://build.protomaps.com/$DATE.pmtiles" /data/nrw.pmtiles.tmp \
  --bbox=5.8,50.3,9.5,52.6 --maxzoom="$MAXZ"
mv "$DIR/nrw.pmtiles.tmp" "$DIR/nrw.pmtiles"
ls -lh "$DIR/nrw.pmtiles"
