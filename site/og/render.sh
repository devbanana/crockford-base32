#!/usr/bin/env bash
# Render the social card (site/og/card.html) to site/og-image.png at 1200×630.
# Needs Google Chrome and a network connection for the web fonts.
# The PNG is committed: run this only when the card changes.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

"$chrome" \
  --headless=new \
  --disable-gpu \
  --hide-scrollbars \
  --force-device-scale-factor=1 \
  --window-size=1200,630 \
  --virtual-time-budget=10000 \
  --screenshot="$root/site/og-image.png" \
  "file://$root/site/og/card.html"
