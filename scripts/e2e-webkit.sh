#!/usr/bin/env bash
# Opt-in WebKit e2e in Playwright's official image (the host lacks WebKit libraries).
# Needs Docker and a prior `npm run build`. Usage: npm run test:e2e:webkit
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('@playwright/test/package.json').version")
docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/work -w /work -e WEBKIT=1 \
	"mcr.microsoft.com/playwright:v${VERSION}-noble" \
	npx playwright test --project=webkit-phone "$@"
