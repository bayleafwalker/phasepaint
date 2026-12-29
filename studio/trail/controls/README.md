# Waymarks · After the Rain

Hold the travellers, then scrub forward. Their footfalls, carried lights and reflections share the same held phase. The sky reflected in the puddle and the movement of the leaves continue. The rain selector retains zero to three authored depth planes. Each carries its own drops, impacts and rings. Switching off a stone lamp replaces the flame and warm spill down to the wet verge, leaving the stone, unlit glass and shadow in place.

Bookmark moment saves the current sample, rain settings, held walk sample (a dash follows the clock) and lamp bits in the URL fragment. [Example](http://127.0.0.1:4878/#v1.28c747d7.3599,1,617,6) shows sample 3599 with the walkers held at 617 and the two middle lamps lit. The farthest light is bit zero. The fragment starts with a format version and the eight-digit CRC32 of lamps.json, which covers both the edition checksum and the four lamp crops. This detects accidental changes, including repacking the JSON. It provides no authenticity guarantee. The original unversioned links resolve only against the original 28c747d7 edition. A mismatch pauses the browser without applying the edits and causes native export to fail. An offline edit needs no fetch once the site has loaded. Reopening the URL needs the files again.

Mist, Shower and Drops can be selected separately. Combinations matching
a preset retain the original v1 link. Other combinations use v2 with
a three-bit mask in the second position. Mist is bit zero, shower bit one
and drops bit two. For example, `#v2.28c747d7.3599,5,617,6` leaves mist
and drops active. The [transfer panel](../../../sdk/bindings/) previews old
and new settings and saves named links for browser and native playback.

## Reproduce locally

Use the original After the Rain working directory with bare.png, ground.rgba, the nine raw .lfb files and the packed site. Keep Allen Yan's credit with the artwork. Use the Python environment with NumPy, Pillow and SciPy and a current Blood build.

```sh
sh experiments/living/lifeblood/build.sh
bash studio/trail/controls/build.sh "$SOURCE" "$OUT"
"${PY:-python3}" -B studio/trail/controls/reference.py "$SOURCE" > "$OUT/reference.json"
python3 -m http.server 4878 --bind 127.0.0.1 --directory "$OUT/site"
```

With the server running, use `node studio/trail/controls/check.mjs "$OUT"` with Playwright and CHROME set to Chromium. The compiler compares all sixteen combinations with fresh full-ground paintings. The test compares seven complete 4K browser frames to a Python reader of the source spans, restores a bookmark and corrupts a replacement asset to test the poster fallback.

## Native bookmark export

Use a fresh process with the local static site and the shared Blood SDK. This host uses Python and Pillow for package input and PNG output. It never follows the address in a bookmark. It parses the fragment, validates PT01, checks the PP01 sections, bounds gzip expansion, resolves the clock names in each tile and asks the native library to draw.

```sh
sh sdk/native/build.sh
"${PY:-python3}" -B studio/trail/controls/offline.py "$OUT/site" '#v1.28c747d7.3599,1,617,6' "$OUT/bookmark.png"
"${PY:-python3}" -B studio/trail/controls/check_offline.py "$OUT"
```

All seven native exports matched the same independent Python span reference as Chromium. The negative cases cover fragment ranges, broken sections and decoded lengths. Both playback hosts use Blood. This checks the bindings and the saved request. Independent reproduction of a general media profile remains open.

## What changes during an edit

The four unlit PNG crops add 661,670 bytes. Two cross tile boundaries. The host retains both versions of each crop split at tile boundaries. A switch updates just the intersecting ground rectangles. Blood restores those pixels and replays the visible stack on the affected tiles. Moving layers still cost work within a tile. The resulting 8 × 8 cells govern transfers to the host and the browser groups them into at most eight bands per tile.

At a fixed sample, holding the walkers submitted zero pixels. Switching the closest and farthest lamps submitted 344,064 and 12,288 pixels respectively, across two tiles apiece. The previous player submitted all 8,294,400 pixels even for the hold. These counts come from the arguments to Canvas, independent of how a browser implements the copies.

Run `node studio/trail/controls/benchmark.mjs` with the same server. One local Chromium 159 run alternated full and retained passes on one decoded forest, with 96 timed requests per mode and rain level, three warmup draws per pass and a full pixel digest comparison after each pair. The walkers were held for the dry case. Times include drawing, copying out of Wasm, planning and Canvas submission. Other workloads were active and changed during the run.

| Rain planes | Full median ms | Retained median ms | Mean pixels submitted with retention |
| ---: | ---: | ---: | ---: |
| 0 | 8.8 | 1.7 | 2,112,801 |
| 1 | 5.6 | 2.6 | 5,568,115 |
| 2 | 5.5 | 3.7 | 6,085,932 |
| 3 | 10.2 | 8.1 | 7,715,069 |

The heavy shower still submitted 93% of the image. Compare the paired paths within each row. Neither the order across rows nor this run alone establishes a speed ratio on another device. Physical presentation and energy remain unmeasured.

## Renderer contract

For grounded layered scenes, `draw({sample, hidden:['shower','drops'], phases:{walk:[617,3600]}})` suppresses every stroke on the named clocks for that draw. The native equivalent is `pp_render_filtered` with clock bits in directory order. Static layers remain visible and events keep their original meaning. Call `setGround(rgba)` on a renderer opened with a ground to replace its private opaque copy, or `pp_set_ground` in C. The next retained draw must rebuild its surface. Each view is independent. A host should redraw after changes to the ground, phase overrides or visibility even if the default sample is unchanged.

For incremental drawing pass `patches:true` to `open` or `openTiles`. Use `renderer.updateGround({x,y,width,height},rgba)` to change tightly packed, opaque pixels. Then use `renderer.patch(request)` for a source-sized view with no bound canvas. Native equivalents are `pp_update_ground` and `pp_patch_filtered`. Multiple edits before a draw share a bounding box in each tile. A stale presentation surface can be restored by copying all returned pixels even when no cells have changed.

## Accelerated rain

Use `?gpu=1` before the bookmark fragment for the [packed WebGL2 path](../../../sdk/tiles/#packed-webgl2-updates).
The status line identifies WebGL2 or Canvas. The editor keeps a readable
Canvas for ground extraction and fallback. Context loss hides the overlay and
redraws the entire request in Canvas. Restoring the context repaints from
the current settings, including any edits made during the interruption.

~~~sh
node studio/trail/controls/check-gpu.mjs http://127.0.0.1:4883/
WAYMARKS_URL=http://127.0.0.1:4883/ node studio/trail/controls/benchmark.mjs
~~~

A fresh CPU-readable Canvas run at heavy rain measured 12.7 ms median for
full draws and 11.4 ms for retained uploads (96 requests each). Retained
submissions averaged 7,715,069 pixels and 19.59 calls. With rain disabled
and the travellers held, the retained median was 3.2 ms. The Canvas timer
stops after submission. The WebGL study reports separate block averages
and synchronization. These checks do not compare power or presentation.

Use `?gpu=resident` to keep [span geometry](../../../sdk/tiles/#resident-span-rendering)
on the GPU. Lamp edits refresh the relevant ground textures. The baseline
Canvas stays available if WebGL2 fails or the renderer is unknown or
identified as software. Run the same `check-gpu.mjs` command with
`--resident` to check offline controls, forced context loss, a change
during the outage, restoration and denied WebGL initialization.
