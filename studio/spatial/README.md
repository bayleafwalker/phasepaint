# Lean past the branch

Move a camera through a [map painting](../maps/README.md), check what the movement uncovers and paint directly into the exposed background. Turn a lantern to show its other painted faces. Export a live camera, a fixed view or a directed take for the existing native and Wasm players.

![The branch moves across the windows at three camera positions. Close views show the lamp turning from amber to red.](views.png)

The six views show the original dusk study at camera −12, 0 and +12 with the first three lantern poses. The lower row uses 3× zoom aimed at (112, 57). Snow on the bough moves with the wood. The reflection samples the same turning face as the lantern.

## Try it

Run from the repository root with the [studio dependencies](../requirements.txt). The interactive desk also needs Python's Tk bindings and a desktop. The remaining commands run headless. Use fresh destinations for the example, mask and pack.

```sh
work=$(mktemp -d)
python3 studio/spatial/example.py "$work/dusk"
stage="$work/dusk/stage"
camera=studio/spatial/camera.py
python3 "$camera" check "$stage" --mask "$work/missing.png"
```

The first check deliberately exits 1. White pixels need paint somewhere in the allowed range. The mask includes three columns of overscan on each side. Its left edge is rear x = −3. Open the desk to examine individual views.

```sh
python3 "$camera" edit "$stage"
```

1. Move **Camera** from left to right with the slider or arrow keys. Pink shows gaps in the current pose. Shift-click a window, then raise **Zoom**. **Centre** restores the whole frame. Hover to inspect the visible owner and underlying stack in local coordinates.
2. Choose **still** to check the original colours without the map effects. **Clear** includes water motion. Play or scrub the sample. Set **Sway** and **Turn** independently, or return either to −1 to follow its clock. The desk loops 240 preview samples at a nominal 12 Hz.
3. Right-click a colour to sample it, or use **Brush colour**. Drag across pink to paint the rear. Only uncovered backing can change. Try **Fill gaps** for a nearest-source proposal over the entire range. Tint the revealed paint to check the joins. Undo reverses the last brush segment or fill. Save writes `backing.json`. The original painting stays intact.
4. **Append** captures one snapshot including weather, camera, focus and phase overrides. Advance the sample and append again. **Pop** removes the last snapshot. **Save take** writes a JSON array to a separate file. Save backing edits too before baking.

Nearest colour extends sky well here but can break the bars of a window. The example includes the painted room before the branch was added. Import that plate to restore the missing details, retain brush edits and fill the outer margins. Alternatively omit `--plate` to fill only gaps. Inspect from both directions again.

```sh
python3 "$camera" fill "$stage" --plate "$work/dusk/rear.png"
python3 "$camera" check "$stage"
python3 "$camera" bake "$stage" "$work/movie" --track "$work/dusk/pan.json"
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
node studio/maps/check.mjs "$work/movie" 49
PP_PACK_DIR="$work/movie" "$PLAYER"
```

## Give the viewer the camera

After restoring the example's rear plate, run these from the root. Open the resulting `index.html` directly in Chromium. It includes the painting and Blood WebAssembly player and makes no network requests.

```sh
python3 "$camera" live "$stage" "$work/lean" --weather snow --frames 12 --stride 4
node studio/spatial/check-live.cjs "$work/lean"
node studio/maps/check.mjs "$work/lean" 13
```

Press **Play**, drag horizontally to lean and tap the lantern to focus. The **Lean** slider controls the viewing position while **Time** scrubs a separate animation. **Centre** resets the view without changing time. With the canvas focused, use ←/→, +/−, Home and Space. Save a frame at any zoom. The viewer pauses on tab hide.

The compiler samples each camera position with full occlusion, weather, turning faces and reflected light. It checks every exposed pixel. Each set of poses uses one weather choice. The default 48 frames at 12 Hz permit all 25 positions on this stage within the pose and viewport budgets. Use fewer positions to reduce the size of the take. Each of the 12 time poses advances the source by four samples, so gestures run four times faster. The loop restarts at sample zero even when some source clocks have longer periods. Inspect the seam before sharing. Zoom crops and enlarges the selected Blood frame with nearest sampling.

Use `--views` to choose an odd number of positions including both endpoints and the centre. The automatic setting selects the largest odd count fitting the radius, 4,096 poses and 64 million viewport pixels. A centred grid needs an odd camera count from 3 to 65, so the largest grid has 4,095 cells, for example 3 cameras × 1,365 motion samples. A live export needs at least three positions. Shorten the sequence for a large painting. The take's decoded byte and colour limits below apply before run factoring. Camera-only runs are shared across time where this saves space and fits the 64-layer budget. On this snow export the gzip file fell from 690,511 to 563,645 bytes.

`camera.json` records the ordered offsets, time stride, source hashes and RGB digest for every pose. For camera slot C, sample T, N views and F frames, supply the two exact phases **[(T×N+C)/(F×N), C/N]**. Update them together. Native timed playback keeps the centre position. To read sample 6 at slot 11 on the example, use the same LFB1 on the native Phasepaint Player.

```sh
PP_PACK_DIR="$work/lean" "$PLAYER" --draw-phases demo 161 300 11 25 > "$work/frame.rgba"
```

The browser check uses Playwright (`CHROME` may point to a Chromium executable). It compares all 300 RGB results with the original stage, exercises pointer and keyboard control, and damages the embedded pack digest to verify failure handling. The native tests below check explicit poses and default playback across wrap.

## Direct an offline shot

Open **Direct a shot** in a live export. **Example tour** sets three positions around the current focus. Play it, pause, tap a new focus in the painting and choose **Replace key**. Undo and redo retain up to 40 edits during this session.

1. Choose **Time**, **Lean**, **Zoom** and a focus by tapping. Set the move time in whole milliseconds, for example 3,600,000 for an hour. **Insert key** places this position after the selected key. Remove keys to shorten the shot. Use **Go to key** to restore its stored view.
2. Choose **Ease**, **Linear** or **Hold, then cut** to approach the next view. Each move belongs to its starting key. The final key leads back to the first. Positions, focus and zoom round to integer steps. A key on its own can hold the camera while the painting continues.
3. **Forward** and **Reverse** advance the painting from the stored pose at the pack rate. **Freeze** keeps that pose. **Advance to next pose** spreads the forward cyclic distance to the following key's stored pose over the whole move. Equal poses hold. Forward and reverse restart at every authored key, allowing deliberate cuts. For a continuous boundary, choose a matching incoming pose or use Advance.
4. Use **Play shot** for the sequence. **Play** above it plays the painting alone. Touching a manual control pauses the shot. Scrub or enter elapsed milliseconds, including values up to 48 decimal digits, to seek directly modulo the shot length. Tab hiding pauses playback.
5. **Save shot** writes the keys and playhead to JSON. Use **Open shot** on the matching camera export. **Save offline viewer** embeds the sequence in a standalone editable HTML file, ready to reopen at the saved position. Both save the stored keys. Replace a key first to retain manual control changes. The JSON checksum detects damage. Load HTML only from trusted sources.

The shot allows up to 512 keys of 1–100,000,000,000 ms each. [Seeking](shots.mjs) uses integer elapsed time and a binary search. Easing evaluates the cubic 3u² − 2u³ as an exact ratio before rounding. Long shots reuse the same Blood pose grid. Lean selects an exported viewpoint, zoom enlarges existing paint and focus is in screen coordinates. No additional geometry or intermediate artwork is synthesised. A cut can still be visible at a poorly matched boundary.

### Extract one frame in native Blood

Keep the original live export directory with `camera.json` and `demo.qfp.gz`. The [offline extractor](shot-frame.mjs) loads a saved JSON shot, checks the camera profile and pack digest, asks native Blood to draw the two phase inputs, then crops with integer nearest sampling. It writes one PPM and reports the chosen pose, offset and phase pairs. Use a fresh output file.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
node studio/spatial/shot-frame.mjs "$work/lean" camera-shot.json 86400000123 "$work/shot.ppm"
node --test studio/spatial/shots.test.mjs
node studio/spatial/check-shots.cjs "$work/lean"
```

The shot browser check saves and reopens two HTML generations, rejects damaged and mismatched JSON, and compares eight browser views with the native extractor when `PLAYER` is set. The test visits a one-hour move, zoomed crops, reverse playback, a loop boundary and a distant seek over 10³⁰ turns. The tests check selected pictures and timing rules. Actual frame presentation depends on the viewer.

## Bring a painting

Start with a [map project](../maps/README.md). To lift something already drawn on the plate, supply an aligned 8-bit grayscale PNG with 255 for that object and 0 elsewhere. The tool removes those pixels from the rear and projects their original colours as a moving cutout. Leave some background. For a separately painted foreground over a complete plate, use the map tool's `--front` and omit `--lift`. Both can coexist.

```sh
python3 studio/maps/paint.py init painting.png coast --colors 48
python3 studio/spatial/camera.py init coast --lift tree-mask.png --radius 8 --rear 1 4
python3 studio/spatial/camera.py edit coast
python3 studio/spatial/camera.py bake coast winter --weather snow --camera -4 --frames 12
```

Edit `spatial.json` and reopen to change the stage. The stage lives beside the maps and checks their base hash. Keep the whole directory together. Each file named below is relative to that directory.

| Setting | Meaning |
| --- | --- |
| `radius`, `rear` | Signed camera range −radius through +radius (0–32), and rear gain [numerator, denominator]. Gain magnitude is at most 4. Every pose starts from absolute inputs. Shifts round −camera × gain to nearest with half ties away from zero. |
| `surfaces` | Up to 16 entries in strictly increasing depth order, painted over the rear. Each has a unique lowercase slug `id`, a `kind`, a rational `gain` and integer `depth` from 0 to 255. A crossing over a locked base pixel fails validation. |
| `lift`, `front` | Aligned surfaces with matching IDs. The lift uses `lift.png`. Front uses `front.png`, `cap.png` and the map sway. |
| `card`, `prism` | Paint `<id>.png` in RGBA with binary alpha, at most 1720 × 720. Set signed `x` and `y` to the top left at rest. A card is a cropped sprite. A prism has four equal-width upright panels in clockwise order, with the first facing the viewer at turn 0. |
| `sway` | Optional twelve horizontal offsets sharing the map sway clock. Caps follow their own opaque texels. The map front takes offsets from `maps.json`. |
| `mirror`, `shadow` | Optional waterline row and [dx, dy] shadow offset. These project onto the rear before foreground composition. Keep the water below the subject. Reflection uses half-bright face paint and a ripple driven by the motion clock. Shadow halves the receiver colour. |
| `turnPeriod` | Samples per revolution. The prism rotates about its vertical axis in twelve held steps. Orthographic projection uses fixed-point sine values, shared corners and nearest texel sampling. Transparent texels show through to other surfaces. Only outward-facing panels draw. |

The lamp in the example uses this entry before the branch.

```json
{"id":"lamp","kind":"prism","x":125,"y":50,"gain":[1,4],"depth":175,"mirror":78}
```

The [reveal check](../maps/DEPTH.md) unions the rear addresses visible through actual silhouettes over every camera position, distinct joint sway tuple and independent turn. Zoom 1 covers all 1–8× integer crops. Weather, shadows and reflections never count as structural coverage. Only the rear needs backing in this profile. Cards and prisms are separate complete assets. Backing records sparse [x, y, RGB hex, origin] entries. Generated fills and brush or plate edits retain different tags. A plate replaces generated paint in the cutout. A repeated fill preserves existing entries. If resizing the range would strand saved margin paint outside the new bounds, keep the old project and adjust a copy.

Motion, cloud, shelter, depth and settle maps describe the rear, including the newly exposed area. Correct those fields behind a lifted object if the original proposal traced its silhouette. Outer margins inherit edge map values. Falling weather follows seeded world paths with gain depth/256. At each pixel the nearest visible owner clips particles at or behind its depth. The precipitation allowance comes from the underlying rear map even over cutouts. A moving snow cap follows the local top edge, or the edited front cap.

## Portable take and checks

A take is an array of 1–4,096 snapshots. Each plays for one 12 Hz sample. Omitted values default to sample 0, centred camera and focus, 1× zoom, clear weather and clock-driven sway and turn. For example, hold the light and turn the object while leaning in.

```json
[
  {"sample":17,"camera":-4,"turn":0,"weather":"snow"},
  {"sample":17,"camera":0,"turn":1,"weather":"snow"},
  {"sample":17,"camera":4,"turn":2,"weather":"snow","zoom":3,"focus":[125,53]}
]
```

Without a track, `--frames` advances the sample from zero at the specified camera and weather. Each snapshot bakes visible face colours and occlusion into ordinary [LFB1](../../blood-native/life/README.md#program-contract) runs on one repeating clock. The player can seek and loop the take. Use the live export for viewer control. Edit the underlying geometry in the studio. The output includes `first.png`, `demo.qfp.gz` and `take.json` with source hashes, input states, pack digest and frame RGB hashes. Keep the original stage for future directions.

Export checks the actual crops for missing paint. A narrower take can play while the full-range check still reports gaps. The encoder rejects more than 65 colours including fill, over 32 MiB decoded or more than 64 million viewport pixels across the take. It reserves an entire viewport per snapshot against the coverage limit. Shorten large takes or reduce the working palette explicitly. There is no implicit quantisation.

```sh
python3 studio/spatial/test_camera.py -v
```

Set `PLAYER` for direct native comparisons and `DISPLAY` for the Tk brush test. Tests include two missing columns in the 119-state branch example, an interior-only exposure, crossing a lock, tied weather depth, shadow displacement, reflected face timing, deep seeks, sparse reopen and input corruption. On the supplied study, the initial scan found 1,841 missing pixels over 2,100 transform combinations. Baking the pan failed at rear (−3, 0). Restoring the plate and filling margins left zero holes. The 48-sample take occupied 142,537 compressed bytes in the tested environment. Native and Wasm agreed for 49 frames including wrap. A three-frame snowy export of the repository lighthouse at 1720 × 720 also agreed through wrap. These are software checks. The desk repaints full frames and makes no real-time display guarantee.

## Rehearse a turn

After filling the plate, run the round trip or specify camera stops
with `--route -12 0 12 0`.

```sh
python3 studio/spatial/prefetch.py "$stage" "$work/prefetch.json"
```

Both sides have the original picture and identical geometry. Before each
stop the sender enumerates the union of exposed rear pixels over every sway
and turn, drops addresses retained at earlier stops and sends the remaining
RGB in row order. The receiver independently derives the addresses and
checks the length and digest before painting. A missing patch stops the
rehearsal. This is a full-view guarantee even while zoomed in.

In the dusk example the opening took 1,322 extra pixels. The rest of the
outward sweep used 519 more. All 24 return stops used cached paint.
The 5,523 RGB bytes exclude geometry, checksums and packaging. Twelve
snowy comparisons per stop matched the full stage across 49 stops.
The coverage calculation includes independent poses beyond these samples.
This authoring cache assumes unchanged paint, unlimited retention within
one stage and an ordered route. Live Blood camera editions still bake views.

## Price camera and motion pages together

Use the snow export from **Give the viewer the camera** and the native
`PLAYER` above. Run these commands from the repository root with a fresh
pages directory. The offline viewer itself still embeds the complete pack.

```sh
python3 blood-native/transport/pages.py "$work/lean/demo.qfp.gz" "$work/pages" --step 3
node studio/spatial/rehearse.mjs "$work/lean" "$work/pages" 210000
node studio/spatial/rehearse.mjs "$work/lean" "$work/pages" 410000
node --test studio/spatial/glide.test.mjs studio/spatial/shots.test.mjs
```

Append a saved shot JSON path to the rehearsal command to sample 120
positions from its saved playhead at the painting rate, then scrub back.
The shot gives an exact next view. Focus and zoom remain local crops of
that frame. Without a shot, the camera changes direction both mid-pan
and at the ends. It predicts one more step in the current direction and
advances motion once every four views. No future turn is disclosed.

The [rehearsal](rehearse.mjs) compares every native Blood pose with the
painted RGB digest and every paged Wasm draw with the full native RGBA
digest. It uses local files through the production [page reader](../../blood-native/transport/PAGES.md).
A separate check interrupts half-delivered pages during prediction and
then during a requested seek. It rejects a corrupted retry, redraws the
previous view and retries from the intact pages. A fully resident grid
has no cold page for these checks.

The 25 × 12 snow grid matched on all 300 views. On the 181-view route
with three poses per group, the measured transfers include startup.

| Decoded budget | Strategy | Cold seeks | Transfer B | Refetch B | Peak resident B | Model wait ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 210,000 | Demand | 115 | 1,608,309 | 804,666 | 209,904 | 3,578 |
| 210,000 | Predict | 25 | 1,649,530 | 845,887 | 209,904 | 792 |
| 410,000 | Demand | 108 | 1,467,077 | 663,434 | 409,288 | 3,346 |
| 410,000 | Predict | 4 | 1,518,891 | 703,251 | 409,288 | 92 |

At 210,000 bytes, 1,048,182 predicted bytes went to the exact next
view. Another 26,511 went to other predictions that may still have been
reused. The two deliberately interrupted requests consumed 11,518 bytes
each in the separate stress check. A 120,000-byte budget could not fit
every single view. Even the smaller successful route transferred more
than the 563,645-byte complete gzip. Prefer the embedded pack for this
small painting when visitors are likely to explore the whole scene.

Wait is a model. Each cold demand pays 20 ms plus the largest parallel
page at 1 MiB/s. It assumes predictions finish between visits and omits
startup, contention, assembly and drawing. The budget limits committed
decoded pages shared by both clocks. Previous and pending programs,
Wasm memory, transient downloads and framebuffers cost extra.

### Replay the camera over loopback

The paged viewer serves a live export from the previous section. Run
from the repository root and open the printed loopback address.

```sh
python3 studio/spatial/stream.py "$work/lean"
node studio/spatial/check-stream.mjs "$work/lean"
```

Use **Camera** to lean and **Motion** to scrub. Click the canvas to focus
the zoom. **Open shot** loads a shot JSON saved from the embedded viewer
for this exact export. It starts at the saved playhead. Seek by whole
milliseconds, then press **Play** to follow the shot. Predictions use
the next shot pose, including reverse motion. A manual camera or zoom
adjustment returns control to you. Hiding the tab pauses playback.

The server checks the pack digest and camera grid before binding to
127.0.0.1. It serves a pinned manifest, requested groups and player files.
The original project, reference hashes and complete gzip stay off the
HTTP routes. This is a local review tool. Anyone with access to the page
can fetch every group and reconstruct the compiled painting.

By default, the server uses at least three poses per group and widens
groups to keep the manifest within 384 pages. The decoded cache starts
at 210,000 bytes or the index group plus the two largest other groups,
whichever is larger. That fits a single view even when its motion and
camera require separate pages. Override these choices with `--step`
and `--cache-bytes`. A tighter budget can skip predictions or prevent
a particular view. Failed requests retain the last complete frame.
**Retry** requests the failed view again.

The browser check uses an animated export with multiple groups. It
compares every displayed RGB frame against the source hashes, damages
a cold request, retries, checks shot recovery, playback and zoom, and
checks the layout at 375 CSS pixels. A 60 × 8 branch fixture with
three cameras and 1,365 motion samples produced 373 groups at step 11.
All 4,095 cells matched in the paged browser, embedded browser and
native Blood rehearsal. The native test also checks the last pose of
a 4,096-frame single-camera take. These are pixel checks, not display
throughput measurements.

### Drive the page reader

Give [cameraDelivery](glide.mjs) a dedicated `openPages` reader and the
matching trusted camera profile. Bind the manifest digest to this export
when publishing. The clock checks alone cannot identify artwork.

```js
const view = cameraDelivery(reader, spec)
async function show(pose, next) {
  const rgba = await view.seek(pose)
  if (!rgba) return
  ctx.putImageData(new ImageData(rgba, spec.width, spec.height), 0, 0)
  if (next) view.anticipate(next).catch(console.warn)
}
```

Each pose supplies zero-based `slot` and `t`. Issue another seek to turn,
or call `view.cancel()` on hide. Superseded seeks return null. Catch
rejections from `show` and keep the last displayed image. A matching
request promotes an in-flight prediction. At most one batch runs and
one replacement waits. An oversized prediction is skipped before
fetching. Inspect `view.stats` for traffic, failures, hits on pending
predictions, cancellations and skipped windows.
