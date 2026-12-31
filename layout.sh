#!/usr/bin/env bash
# Looks for what has no room in the web app, in real browsers (docs/web.md#版面检查).
#   ./layout.sh                   every page in every setting, and in some what the buttons open too; about 4 minutes
#   ./layout.sh pages <server>    the pages alone, in the settings that break most, with a server built already: as check.sh has it
# What is wrong is listed, each with a screenshot by its number in target/layout/all, or pages; what was looked at is in seen.txt there.
set -euo pipefail

cd "$(dirname "$0")"
case "$#:${1:-}" in
  0:) what=all ;;
  2:pages) what=pages ;;
  *)
    echo "用法：./layout.sh [pages <服务端>]" >&2
    exit 2
    ;;
esac
out=$PWD/target/layout/$what
mkdir -p target/layout
# One of a kind at a time, the next waiting for it: they would write over each other.
exec 9> "$out.lock"
python3 -I -c 'import fcntl; fcntl.flock(9, fcntl.LOCK_EX)'
rm -rf "$out"
mkdir -p "$out/build"
trap 'rm -rf "$out/build"' EXIT
if [[ $what == pages ]]; then
  cp "$2" "$out/build/nexttodo-server"
else
  cargo build -q --locked -p nexttodo-server
  # Taken as soon as it is built: target/ is shared with other sessions.
  cp target/debug/nexttodo-server "$out/build/"
  [[ -e packages/plugin/test/dist/plugin.zip ]] || (cd packages/plugin && pnpm build && cd test && node ../bin/nexttodo-plugin.js build)
fi
OLD_CHROMIUM=$(apps/web/scripts/old-chromium.sh)
export OLD_CHROMIUM LAYOUT=$what LAYOUT_OUTPUT_DIR=$out UI_SERVER=$out/build/nexttodo-server UI_WEB=$out/build/web UI_PLUGIN=$PWD/packages/plugin/test/dist/plugin.zip
cd apps/web
pnpm exec vite build --outDir "$out/build/web" --emptyOutDir --logLevel error
# The lock goes with this script, no browser left behind holding it.
pnpm exec vitest run src/views/layout.test.ts 9>&-
