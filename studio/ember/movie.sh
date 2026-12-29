#!/usr/bin/env bash
set -euo pipefail
out=${1:?supply print directory}
sdk/tiles/render "$out" 0 3600 | ffmpeg -v error -y -f rawvideo -framerate 60 -video_size 3840x2160 -pix_fmt rgba -i - \
  -pix_fmt yuv420p -c:v libx264 -preset veryfast -threads 12 -crf 17 -movflags +faststart -an \
  -metadata title="The Cobalt Hour" -metadata comment="Derived from https://commons.wikimedia.org/wiki/File:Fireplace_1_2021-02-14.webm by Fastily. Recoloured, layered and retimed. CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/" "$out/the-cobalt-hour.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames,duration:format=size "$out/the-cobalt-hour.mp4"
