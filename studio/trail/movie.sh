#!/usr/bin/env bash
set -euo pipefail
out=${1:?supply print directory}
sdk/tiles/render "$out" 0 3600 | ffmpeg -v error -y -f rawvideo -framerate 60 -video_size 3840x2160 -pix_fmt rgba -i - \
  -pix_fmt yuv420p -c:v libx264 -preset veryfast -threads 12 -crf 17 -movflags +faststart -an \
  -metadata title="After the Rain" -metadata comment="Based on Rain-soaked forest trail by Allen Yan (YanaHD), Pixabay 225951, 12 August 2024. https://pixabay.com/videos/forest-forest-trail-woodland-path-225951/ Pixabay Content License. We claim no rights to the footage. Added illustrated travellers, lanterns and weather." "$out/after-the-rain.mp4"
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames,duration:format=size "$out/after-the-rain.mp4"
