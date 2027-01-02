# Phasepaint Player for Wayland
[Compile a living scene in Blood](life/) · [Application pilots](../experiments/applications/)

Run `nix run .` from the checkout on x86-64 Linux under Wayland. Space pauses, F3 toggles live statistics, F11 toggles fullscreen and Escape closes the window. The release build uses Blood 0.0.25, Clang and a small C bridge. The executable links SDL3, zlib, OpenSSL libcrypto, libm and libc. [Phaseblood](../ARCHITECTURE.md) validates packs and renders pixels. For LFB1 scenes its Lifeblood core selects poses and active events. The native host handles input and playback policy. The bridge handles file and byte I/O, time and the SDL ABI. Closing the window ends the process.

A checked-in pack lets the normal build and playback skip JavaScript, Node, QuickJS, Rust, Wasm and PNG decoding. The [Blood author](../author/) builds packs with up to 64 independent palette tracks directly. For the JavaScript recorder, after changing art or a score, run `npm ci`, then `node blood-native/pack.cjs` and stage the packs before building this Git flake. The recorder expects palette patches, optional full-width drift fields and ordered sprites. It cannot infer arbitrary Canvas operations. Compare the entire result before shipping.

## Painting files

`phasepaint --compile 144 < scene.json > name.phasepaint` writes a painting
as one file, and `phasepaint name.phasepaint` plays it. The input is a scene or
`{"scene":…,"drivers":[{"id":"tide","seconds":[5,4],"offset":[0,1]}]}` with a
loop length per clock. The window opens at the painting's own shape and scales
in whole pixels. Every command that takes `demo` also accepts a file first, as in
`phasepaint ./name.phasepaint --seek demo 300`.

The player opens what [libphasepaint](../sdk/native/README.md) opens as a
painting: an LFB or LFD program, raw or gzipped, alone or inside a
[PP01 package](../sdk/media/README.md#pp01-binary-layout). It checks the
package's lengths, checksums and metadata, and refuses a file with anything
after its end. Panoramas and installed-renderer packages are not paintings.

To open these files with a double click, run `blood-native/desktop/install.sh`
from the checkout. It builds the player, registers the `.phasepaint` type and sets
its icon for the current user. `--remove` undoes this. Installing the Nix package
in a profile provides the same desktop entry and type.

## Desktop wallpaper

`phasepaint [FILE] --wallpaper` keeps a painting behind your windows on every
monitor. Add an output name such as `DP-1` to use just one. It needs a compositor
with `wlr-layer-shell`, such as Hyprland or sway. GNOME has none.

To start it with your session, run `blood-native/desktop/wallpaper.sh [FILE]`.
Run it again with another file to change the painting. `--remove` undoes it.

- The painting covers the monitor and is cropped around its centre. Whole-number
  scales keep hard pixel edges. Other scales blend only the seams between pixels.
- A painting larger than 1720 x 720 draws just the view that covers the monitor,
  one sample per screen pixel at most, up to 3840 x 2160. It cannot be panned or
  zoomed there.
- The pose comes from UTC. Monitors, and machines whose clocks agree, show the same moment,
  and a restart or a resume lands where the painting should be by now.
- It draws when a pose changes and the compositor wants a frame. On Hyprland it also
  stops behind a fullscreen window. It takes no pointer or keyboard input and never
  holds off the screen saver.
- It sits on the `bottom` layer, above hyprpaper or swaybg. If it stops, your
  still wallpaper shows again.

On a Ryzen and Radeon RX 9070 desktop with a 3440 × 1440 and a 2560 × 1440 monitor, each
monitor's player used 1.5% of one core for The Passing Light and 0.3% for Last Ferry,
with about 96 MiB resident. Over three rounds of 4.5 seconds, GPU power and Hyprland's
CPU time differed no more with it on than between rounds with it off. Other programs were
running, so this says little about an otherwise idle desktop.

[life/wallpaper.blood](life/wallpaper.blood) decides which players run, what is covered
and how the painting fits. [wallpaper.c](wallpaper.c) holds the Wayland, process and
socket calls it needs.

`wallpaper-test.py` runs a headless sway and compares screenshots of both outputs
with `--seek` pixel for pixel. It also checks fullscreen cover against a stand-in for
Hyprland's sockets, unplugging, and a killed player. It then shows large paintings
and compares each output with the view that covers it. Where that view is enlarged
by an uneven amount it compares the middle of every seventh cell.

## When the painting can sleep

During ordinary LFB playback, Blood calculates the distance to the next
held pose boundary in each clock’s shorter direction. The first possible
change sets the SDL deadline. A frozen painting waits for input. When a
journal is enabled, the edges of its sampled windows participate too.
A narrow window that a sample jumps over can cause a conservative wake.
The journal still checks actual membership. Space, visibility changes
and window redraws interrupt the wait. F3 and bounded runs keep sampling at the
requested rate so the counters and frame limits remain meaningful.

An LFB transition uses the leftmost and rightmost changed span endpoints
on each row, including old paint. Blood replays those intervals in layer
order and compares the resulting pixels. If they cover more than half
the plate, it repaints the crop and compares 32-pixel strips instead.
The scratch rows reuse space allocated for QFP sprite data.

`--crop-stream demo FRAMES [STRIDE]` emits the authored RGBA crop from an
LFB pack. Set a stride from 1 through 4,294,967,295 to sample directly
without drawing intervening poses. Omitting it retains unit steps.
[Loop desk](../experiments/signals/REEL.md) opens a capture as editable regions.

## Live statistics

Press **F3** while playing or paused. To start with the overlay visible, run `PP_STATS=1 nix run .` or `PP_STATS=1 nix run . -- --stress demo 60 180`. The overlay is off by default. When off, the player skips the extra timing calls, formatting and text drawing.

The first FPS measurement appears after about half a second of playback. FPS counts completed SDL submissions per second. Target shows the requested cadence. Draw measures average time spent composing the painting and delivering enabled journal events, and SDL measures average time to upload, draw the overlay and present. Both use elapsed milliseconds. The compositor may display fewer frames. Tick displays the absolute sample modulo 384. Independent clocks can show different paintings at the same displayed tick. Pausing shows the held tick and clears the timing sample. F3 only affects the display. Dumps, comparisons and benchmarks use the original pixels.

## Frame contract

The decoded scene uses little-endian 32-bit words. The QFP1 header describes the 1720 × 720 plate, 384 ticks, palette track count and sprite count. It precedes the opaque RGBA plate, sorted pixel addresses and bank keys per track, 16-colour banks, phase choices, straight-alpha sprites and one ordered command list per tick. An optional LIFT section stores a signed source offset per trajectory per tick and the destination row spans that use each trajectory. The loader bounds the uncompressed input to 32 MiB and checks indices and both extrema of each trajectory before rendering. Each LIFT span lies in one row. The horizontal component of a signed displacement is the centred remainder modulo 1720, from −860 through 859. Wrapped source columns are invalid. Keep displacements in that range when authoring custom packs. CRC detects accidental damage. Only load trusted art.

1. Load a working copy of the plate once per scene. For consecutive poses update changed palette tracks and copy the affected bands for composition. A 64-bit mask marks each track that intersects any earlier one. Those later tracks always replay in order, even while their colours hold. A seek or a new destination starts from a full composition.
2. Where motion is defined, sample the newly coloured image into the destination using integer coordinates. The source stays frozen throughout this step. This keeps a moving highlight attached to its material.
3. Draw clipped sprites in recorded order. Each takes the colour beneath it into account with integer source-over blending. The art author owns occlusion masks and the order of crossings.
4. Sample elapsed active time at the requested rate using integer nanoseconds. A late presentation advances directly to the current sample. Exposure, resizing and F3 preserve the schedule. Pause and loss of visibility hold the pose and resume with a fresh interval. With event logging enabled, Blood visits each intervening LFB event sample in order, draining at most 1,024 samples per pass through the event loop.

Bounded runs such as `--stress demo 144 145` count presentations. The final `last_tick` is the absolute sample within the active scene. The `skipped` counter totals intervening samples omitted from presentation and `repeated` counts redraws of the same pose. For a single uninterrupted scene starting at zero, `last_tick = present_intervals + skipped - repeated`.

Blood builds a 384 × 30 table of 64-bit masks for sprites and LIFT and up to 64 × 30 masks for palette tracks. Each draw merges the masks of tracks whose phase changed. Each bit covers one 32 × 24 tile, clipped at the right edge. Each transition covers every changed track, every LIFT destination, and both the old and new clipped sprite footprints. A stationary span can still sample a cycling colour. The SDL bridge chooses a partition of adjacent dirty bands by minimizing tile count plus a per-call estimate (12 tiles for software and 48 for other renderers) and switches to one full upload at 80% area or more than 24 rectangles. On a jump Blood compares the palette against the last displayed sample and includes its sprite footprints. SDL refreshes the whole texture on a new pack, reset or mismatched prior sample. Repeated poses redraw the held texture and overlay without uploading the painting again.

The sprite and LIFT schedule takes 92,160 bytes. Palette footprints add 15,360 bytes. During loading a temporary 154,800-byte bitmap detects intersecting tracks. The renderer reuses its frame and sampling buffers. To load another trusted QFP1 or QFP2 gzip, put `demo.qfp.gz` in a directory and set `PP_PACK_DIR` to that directory.

## Living scene collections

Compile a single `.living` bundle or collection offline into stock QFP gzip files with the existing scene compiler:

```sh
node engine/living-bridge.mjs collection.living --collection-dir /tmp/phasepaint-packs
PP_PACK_DIR=/tmp/phasepaint-packs nix run .
```

The output directory must be new. [Exact timing packs](../experiments/living/lifeblood/) exported with `--exact` select their own sample rate on load. Conventional packs default to 12 Hz. The optional `--hz RATE` override (1–1000) applies to the whole collection. The player sorts up to 64 pack names, moves `demo` to the front if present and starts with the first. Left and Right switch scenes. Each accepted switch resets the scene clock to tick zero and fully rebuilds the frame. If a candidate pack is malformed, the player restores the prior scene and tick. Headless `--switch-check FIRST SECOND` exercises a valid switch or a rejected malformed candidate by pack index.

```sh
PP_PACK_DIR=/tmp/phasepaint-packs nix run . -- --switch-check 0 1
```

## Long-form packs

After the 384 command lists and before optional LIFT, the loader accepts two optional blocks in order. Each starts with four ASCII bytes followed by one little-endian u32 per track. Both require at least one track. Earlier players reject these extensions.

- `CLKS` gives the positive duration D of each palette cycle in playback ticks. At absolute tick t the track reads step `floor((t % D) * 384 / D)`. Default D is 384. LIFT and sprites retain the original 384-tick period. The normal clock advances at 12 ticks per second of active playback. The HUD shows the legacy pose modulo 384.
- `TINT` selects replacement (0, default) or straight-alpha ink over the immutable RGBA8 plate (1). For each RGB channel use `floor((ink*a + base*(255-a) + 127)/255)`. Output alpha is 255. The last track owns overlaps, including transparent ink which restores the plate. This is pixel arithmetic in encoded colour space.

`--seek demo TICK` writes one raw RGBA frame for 0 through 2^53−1 inclusive. Legacy dump and stream bounds stay unchanged. The movement check exercises the first 384 transitions, probes slow tracks if needed, and seeks back to zero. See the [clock and edge controls](../experiments/longform/).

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

To exercise a compiled multi-scene collection against a built native player, run `PHASEPAINT_PLAYER=/path/to/phasepaint node --test engine/collection-native.test.mjs`.

With Blood 0.0.25 and the same compiler and libraries as the player, run `python3 blood-native/pacing.py`. It compiles the desktop loop against a scripted clock, compares frame checksums with direct seeks, checks retained pixels against the tile masks and compares a stalled journal with continuous delivery. The 12, 60, 144, 351 and 1,000 Hz profiles include early wakeups, long stalls, jumps of 384 and 385, pauses, visibility changes and large timestamps.

With SDL3, OpenSSL and zlib development files available, test the overlay without opening a window. This uses synthetic timestamps, SDL key events and a software rendering surface.

```sh
cc -O2 -Isdk/native blood-native/hud-test.c $(pkg-config --cflags --libs sdl3 zlib libcrypto) -lm -o /tmp/phasepaint-hud-test
/tmp/phasepaint-hud-test
```

The software SDL test checks the clipped rightmost tile, sparse and dense transfers, seek, wrap, reset, expose and overlay redraws. Pass `--inject` to the test binary to omit the last dirty tile and trigger an assertion. The installed player's `--check` simulates a persistent texture for all 384 transitions including wrap, comparing every pose with a fresh composition. The Python fixtures include a bad CRC, intersecting palette tracks, a clipped sprite that disappears, and a displacement that only becomes invalid on the last tick. The shell check streams all frames through the independent reference host. The timings cover drawing only. The comparison shares the authored paths, so it cannot tell whether a crossing looks right.

Run `python3 blood-native/spans.py OLD_PLAYER NEW_PLAYER` to compare
sparse, dense and held workloads. `python3 blood-native/upload_trace.py`
compiles the scripted clock and times SDL software uploads over identical
steady and stalled sample sequences. Set `BLOOD_CC` as for the native build.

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

### Upload comparison

Run the following with the built executable on Wayland. Set each variable only for the indicated invocation.

```sh
PP_UPLOAD_REPORT=1 "$out/bin/phasepaint" --stress demo 144 385
PP_UPLOAD_REPORT=1 PP_FULL_UPLOAD=1 "$out/bin/phasepaint" --stress demo 144 385
```

A Wayland OpenGL run with the bundled demo produced the following totals. Timing covers rectangle planning and calls to SDL_UpdateTexture. It excludes SDL rendering and presentation, and does not wait for GPU completion.

| Mode | Upload calls | Bytes sent | Upload time | 384 present intervals |
| --- | ---: | ---: | ---: | ---: |
| Adaptive | 890 | 1,172,654,592 | 72.2 ms | 2.670 s |
| Full | 385 | 1,907,136,000 | 145.1 ms | 2.645 s |

Payload fell 38.5%. End-to-end submission cadence in this pair was similar. A first version that only merged identical adjacent bands issued 4,954 updates, costing 102.8 ms versus 97.9 ms for its full-upload control. This motivated combining clean tiles between changed ones. The current [fixed-trace tests](../assurance/VALIDATION.md) measure that tradeoff separately. Timing depends on driver and competing work.

For three alternating headless runs on the same host, the median of per-loop median draw times fell from 0.739 ms to 0.695 ms. The incremental path pays for mask construction at load. One of the three runs was slightly slower than the original. These are local observations, with no claim about display refresh or other scenes.

## Transition verification and offset ramps

With a selected PP_PACK_DIR, `phasepaint --check demo TICK` checks one positive absolute transition. It draws its predecessor, applies sequential updates, checks tile coverage and compares with a fresh draw. The [offline solver](../experiments/directions/) finds a worst-case witness for the long-form fixture.

QFP2 transport kind 6 has decoded length N > 384 words and two little-endian u32 arguments. They are a source word address in the decoded prefix and a rotation R in 0..383. The entire N-word source must precede the destination. Copy its first N−384 words unchanged, then read the last 384 in order starting at R with wrap. The normal Blood validator checks the expanded data. This transport reuses ramp bytes on disk and retains separate expanded tracks in memory.

## Scrub and vary a local painting

Use `PP_PACK_DIR` with a local `demo.qfp.gz`. The [LFD1 transport](transport/) expands into the original LFB1 before indexing. Both representations support identical samples.

* `--sample-stream demo COUNT X Y WIDTH HEIGHT` reads absolute sample numbers and returns the selected rectangle for each. QFP1 and QFP2 use display coordinates. LFB uses the authored extent.
* `--flow demo SEED STRENGTH [DAY_SECONDS]` plays an event-free LFB painting under the [River hours](../studio/current/) driver. Seed is 0–4294967295, strength is 0–100 and day length is 60–86400 seconds. Omit day length or pass zero to keep captured light.
* `--flow-stream demo COUNT SEED STRENGTH [DAY_SECONDS]` takes absolute **milliseconds** and returns the whole authored extent at each time.

For either stream, send exactly COUNT little-endian unsigned 64-bit integers followed by EOF. Use 1–65,536 values below 2^53. The player validates the entire schedule before writing headerless RGBA8 frames in request order. Repeats and backwards jumps are valid. These queries do not deliver events. Run `python3 blood-native/samples.py "$PLAYER"` for independent seeks and malformed schedules.

### Inspect coverage at supplied phases

With a Lifeblood program at `$PP_PACK_DIR/demo.qfp.gz`, run
`phasepaint --stack-phases demo X Y N D ...`. Supply full painting coordinates
and one fraction per clock in program order. The eight output bytes encode a
little-endian unsigned mask. Bit zero denotes the first layer, the highest
occupied bit owns the pixel, and zero means the fill alone is visible.
Equal colours retain separate identities. The query leaves playback and
event history untouched. See the [interactive inspector](../studio/reveal/).
