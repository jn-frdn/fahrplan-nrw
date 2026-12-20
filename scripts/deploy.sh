#!/usr/bin/env bash
# Deploy to Cloudflare Pages: fresh normal build, pseudo-locale guard, budget, then wrangler.
# Usage: scripts/deploy.sh [pages-project]   (default: fahrplan)
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf build
PUBLIC_PHASE=1 npm run build
node scripts/assert-not-pseudo.mjs build
node scripts/check-budget.mjs build
test -s build/_headers
wrangler pages deploy build --project-name "${1:-fahrplan}" --branch main --commit-dirty=true
