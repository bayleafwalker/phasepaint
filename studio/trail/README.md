# After the Rain

Two travellers walk into a clearing as light flickers across the wet leaves. Each lantern casts a broken trail in the puddle. The rain continues after the walkers disappear.

## Source and treatment

[Rain-soaked forest trail](https://pixabay.com/videos/forest-forest-trail-woodland-path-225951/) by Allen Yan (YanaHD), published 12 August 2024. The contributor and publication date come from the supplied listing. The supplied MP4 has 2,399 frames at 30,000/1,001 fps, 3,840 × 2,160. Keep the [credit](CREDIT.txt) with this local study. We claim no rights to the original footage. The [Pixabay Content License](https://pixabay.com/service/terms/) applies to the source. The player software licenses do not cover the artwork. The source video is excluded from the site and repository.

The compiler samples 14 full-resolution exposures between seconds 0 and 76. It discards the brightest and darkest reading at each pixel before painting the still scene. Variation between exposures identifies active edges for moving highlights. The forest, path and pool have separate colour ramps. Inspect the middle of the flooded track at full size for the small rebound drops.

The minute is a new composition. It does not reconstruct the photographed movement. Three depths of drawn rain run on 3, 4 and 5 second turns at 60 samples per second. Impacts and rings share the incoming drop's coordinates. The travellers, lamps and reflections share 360 drawn poses on a one-minute clock. A 1,200-pose version exceeded the layered format's 384-pose ceiling. Two independent 90-pose gusts pass through the canopy every 7.5 and 10 seconds.

## Build locally

Use the native SDK toolchain, Node 24, Python with NumPy, Pillow and SciPy, and FFmpeg with x264 and WebP. Set PY to the Python interpreter. Provide the original file locally. Its checksum is verified before extraction.

```sh
D=/path/to/print
bash studio/trail/build.sh /path/to/225951.mp4 "$D"
node sdk/tiles/check.mjs "$D"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$D/site"
```

The [tiled player](../../sdk/tiles/) opens nine PP01 files totalling 3,501,734 bytes. The local static directory, including player, credits and poster, occupied 3,794,445 bytes with the reference runtime. The movie is a separate silent H.264 rendition. All 36 per-tile comparisons to native Blood passed, including the last sample, wrap and unsigned 64-bit maximum. In Chromium, five UHD canvas reads matched native output during offline seeking. Pose sampling and physical refresh rate are separate measurements.
