#!/usr/bin/env bash
# Prints where Chromium 99 is, the oldest browser the web app runs in (docs/web.md#浏览器), for views/layout.test.ts. Fetched the
# first time, 110 MB: kept beside Playwright's browsers, by a name its clearing of old ones doesn't take for one of them.
set -euo pipefail

browsers=${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}
app=chrome-mac/Chromium.app/Contents/MacOS/Chromium
if [[ ! -x $browsers/old-chromium-99/$app ]]; then
  echo "下载 Chromium 99，110 MB，只有第一次要下载" >&2
  mkdir -p "$browsers"
  # Whole or not at all: moved into place once unpacked.
  part=$(mktemp -d "$browsers/old-chromium.XXXXXX")
  trap 'rm -rf "$part"' EXIT
  # Chromium's own build of the commit version 99 was branched from.
  curl -fL --retry 5 -o "$part/chrome-mac.zip" https://storage.googleapis.com/chromium-browser-snapshots/Mac_Arm/961656/chrome-mac.zip >&2
  ditto -xk "$part/chrome-mac.zip" "$part/unpacked"
  mv "$part/unpacked" "$browsers/old-chromium-99"
fi
echo "$browsers/old-chromium-99/$app"
