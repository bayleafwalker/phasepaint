# The native player

Run `nix run .` from the checkout on x86-64 Linux under Wayland. Space pauses, F3 toggles live statistics, F11 toggles fullscreen and Escape closes the window. The release build uses Blood 0.0.25, Clang and a small C bridge. The executable links SDL3, zlib and libc. Blood owns pack validation, the clock, the pixel renderer and input decisions. The bridge handles file and byte I/O, time and the SDL ABI. Closing the window ends the process.

A checked-in pack lets the normal build and playback skip JavaScript, Node, QuickJS, Rust, Wasm and PNG decoding. The authoring tools still use JavaScript. After changing art or a score, run `npm ci`, then `node blood-native/pack.cjs` and stage the packs before building this Git flake. The recorder expects palette patches, optional full-width drift fields and ordered sprites. It cannot infer arbitrary Canvas operations. Compare the entire result before shipping.

## Live statistics

Press **F3** while playing or paused. To start with the overlay visible, run `PP_STATS=1 nix run .` or `PP_STATS=1 nix run . -- --stress demo 60 180`. The overlay is off by default. When off, the player skips the extra timing calls, formatting and text drawing.

The first FPS measurement appears after about half a second of playback. FPS counts completed SDL submissions per second. Target shows the requested cadence. Draw measures average time spent composing the painting, and SDL measures average time to upload, draw the overlay and present. Both use elapsed milliseconds. The compositor may display fewer frames. Tick is the current pose, numbered 0–383. Pausing shows the held tick and clears the timing sample. F3 only affects the display. Dumps, comparisons and benchmarks use the original pixels.

## Frame contract

The decoded scene uses little-endian 32-bit words. The QFP1 header describes the 1720 × 720 plate, 384 ticks, palette track count and sprite count. It precedes the opaque RGBA plate, sorted pixel addresses and bank keys per track, 16-colour banks, phase choices, straight-alpha sprites and one ordered command list per tick. An optional LIFT section stores a signed source offset per trajectory per tick and the destination row spans that use each trajectory. The loader bounds the uncompressed input below 32 MiB and checks indices and both extrema of each trajectory before rendering. CRC detects accidental damage. Only load trusted art.

1. Load a working copy of the plate once per scene. Every tick overwrites the entire tracked set, then copies the result for composition.
2. Where motion is defined, sample the newly coloured image into the destination using integer coordinates. The source stays frozen throughout this step. This keeps a moving highlight attached to its material.
3. Draw clipped sprites in recorded order. Each takes the colour beneath it into account with integer source-over blending. The art author owns occlusion masks and the order of crossings.
4. Present once. When hidden or paused the loop waits for an event. Late frames slow playback.

The renderer reuses its frame and sampling buffers. It still copies the plate and uploads a full texture on every presented tick. The reference player at `nix run .#reference` uses QuickJS and Rust and tracks dirty rectangles.

## Verify

```sh
nix flake check
nix run . -- --check
nix run . -- --frames 9
node blood-native/pack.cjs --check
node assurance/paths.cjs
out=$(nix build --no-link --print-out-paths)
python3 blood-native/negative.py "$out/bin/phasepaint"
bash blood-native/check.sh
```

With SDL3 and zlib development files available, test the overlay without opening a window. This uses synthetic timestamps, SDL key events and a software rendering surface.

```sh
cc -O2 blood-native/hud-test.c $(pkg-config --cflags --libs sdl3 zlib) -o /tmp/phasepaint-hud-test
/tmp/phasepaint-hud-test
```

The Python fixtures include a bad CRC and a displacement that only becomes invalid on the last tick. The shell check streams all frames through the independent reference host. The timings cover drawing only. The comparison shares the authored paths, so it cannot tell whether a crossing looks right.

## Inspect a painting

```sh
cc -O3 assurance/motion.c -o /tmp/check-motion
"$out/bin/phasepaint" --stream demo | /tmp/check-motion
node assurance/inspect.cjs "$out/bin/phasepaint" demo 230 385 370 220 12 74 2 2 > review.png
```

The sheet arguments are scene, left, top, width, height, first tick, stride, columns and rows. Use stride one for flicker and a longer stride for colour progression. The motion scanner compares every horizontal and vertical pair across every transition, including the wrap. It reports isolated one-tick returns, the longest abrupt line in the luminance change and the ratio of wrap energy to mean transition energy. A frozen loop, a line of 96 or more samples, a wrap above four times the mean or a malformed stream fails. Add `--inject-fault` to the scanner to insert a one-frame stripe. Long straight objects can also trigger it. Inspect the reported location before changing the art.

The complementary paths test compares every distinct pair of adjacent drift schedules. A two-pixel jump between neighbours fails even for identical source colours. Sprites and palette-only motion require their own visual checks.

## Throughput and storage

Run `--bench demo` for one headless loop after 16 warmup frames. The native and reference executables report load and 384 draw times in nanoseconds. Compare labels with `python3 assurance/load.py Blood="$out/bin/phasepaint"`. Wall time, CPU seconds and peak resident memory cover the entire child process. The per-frame times exclude texture upload and presentation.

Run `--stress demo 144 576` to submit 576 successive poses in a Wayland window at a requested 144 per second. It intentionally speeds up the painting. The ordinary player keeps its twelve-tick clock. The elapsed time between the first and last SDL presents measures submission cadence. The compositor can display fewer distinct frames.

New packs use QFP2, a reversible filter around the QFP1 layout described above. An indexed plate, sorted address gaps, short palette keys and transposed command and motion columns reduce repeated bytes before gzip. The loader accepts either format and validates the expanded words. Update older players before sharing new packs. The encoder rejects direct canvas writes that cannot be recorded. A new overlay must provide a sprite command and a browser blend with the same clipping and draw order.
