#!/usr/bin/env bash
# Usage: to-gif.sh <video under the project> <output.gif> [max bytes, default 3000000]
# Tries lighter settings until the GIF fits.
set -euo pipefail

input=$(realpath "$1")
output=$(realpath -m "$2")
limit=${3:-3000000}
cd "$(dirname "$(realpath "$0")")/../../../.."
input=${input#"$PWD"/}
work=storage/playwright/demo/.gif-$$.gif
mkdir -p storage/playwright/demo
trap 'rm -f "$work"' EXIT

for setting in "800 8" "720 8" "800 6" "720 6" "640 6" "640 5" "480 5"; do
    read -r width fps <<< "$setting"
    ./vendor/bin/sail exec -T -u sail laravel.test ffmpeg -v error -y -i "$input" \
        -vf "fps=$fps,scale=$width:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
        -loop 0 "$work" < /dev/null
    size=$(stat -c %s "$work")
    echo "${width}px ${fps}fps: $size bytes"

    if (( size <= limit )); then
        cp "$work" "$output"
        echo "Saved $output"
        exit 0
    fi
done

echo "No setting fits in $limit bytes. Shorten the video or raise the limit." >&2
exit 1
