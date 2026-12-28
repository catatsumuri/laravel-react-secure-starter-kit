#!/usr/bin/env bash
# Usage: record.sh <scenario.json> <name>
# Writes video.webm, subtitles.vtt, captions.json and frames.png to storage/playwright/demo/<name>/.
set -euo pipefail

scenario=$(realpath "$1")
name=$2
scripts=.ai/skills/demo-video/scripts
cd "$(dirname "$(realpath "$0")")/../../../.."
dir=storage/playwright/demo/$name
theme=.ai/skills/demo-video/theme.css
click=$(sed -n 's/^ *--demo-click: *\(.*\);$/\1/p' "$theme")
mkdir -p "$dir"

# run-code takes a single function, and the container only sees storage/playwright.
{
    echo 'async (page) => {'
    echo -n 'const SCENARIO = '
    cat "$scenario"
    echo ";"
    echo "const OUT = '/artifacts/demo/$name';"
    # A template literal: theme.css must not contain backticks or "${".
    echo 'const THEME = `'
    cat "$theme"
    echo '`;'
    cat "$scripts/engine.js"
    echo '}'
} > "$dir/run.js"

pw() { ./bin/playwright -s=demo "$@"; }
trap 'pw close >/dev/null 2>&1 || true' EXIT

rm -f "$dir/video.webm"
pw open http://localhost/ >/dev/null
# Keep the cursor and a click marker; the action title is developer jargon, so hide it.
pw video-show-actions --duration=600 --title-style="display: none" \
    --point-style="width: 28px; height: 28px; border-radius: 50%; background: $click" >/dev/null
pw --raw run-code --filename="/artifacts/demo/$name/run.js" > "$dir/report.json"
test -s "$dir/video.webm" || { cat "$dir/report.json" >&2; exit 1; }

./vendor/bin/sail exec -T -u sail laravel.test node "$scripts/after.mjs" "$dir" < /dev/null
