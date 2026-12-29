#!/usr/bin/env bash
# Copies app/ to dist/ and stamps the git sha into the page (R6).
set -euo pipefail
sha="${1:-$(git rev-parse HEAD)}"
rm -rf dist && cp -r app dist
sed -i.bak "s/__BUILD_SHA__/$sha/" dist/index.html && rm dist/index.html.bak
grep -q "content=\"$sha\"" dist/index.html
echo "built $sha"
