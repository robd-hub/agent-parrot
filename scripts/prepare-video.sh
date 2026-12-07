#!/usr/bin/env bash
# Makes a web copy of a finished video for the site (see docs/videos.md).
#   scripts/prepare-video.sh <source.mp4> <name> [poster second]
# Writes public/video/<name>.mp4 (720p H.264, sound kept, starts playing before it has fully loaded)
# and public/video/<name>.jpg (the poster shown before play). Put a version in <name>, e.g. polly-peek-v8,
# because the files are cached for a year.
set -euo pipefail
src="$1"; name="$2"; at="${3:-2}"
out="$(dirname "$0")/../public/video"
mkdir -p "$out"
ffmpeg -v error -y -i "$src" -vf "scale=-2:720:flags=lanczos,format=yuv420p" \
  -c:v libx264 -profile:v high -preset slow -crf 26 -r 30 -g 60 \
  -c:a aac -b:a 96k -ac 2 -movflags +faststart "$out/$name.mp4"
ffmpeg -v error -y -ss "$at" -i "$src" -frames:v 1 -vf "scale=-2:720:flags=lanczos" -q:v 5 "$out/$name.jpg"
secs=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$out/$name.mp4")
echo "$name.mp4 $(du -k "$out/$name.mp4" | cut -f1) KB, $name.jpg $(du -k "$out/$name.jpg" | cut -f1) KB, ${secs}s"
