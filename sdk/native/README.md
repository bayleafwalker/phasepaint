# Headless Lifeblood library

Linux x86-64, little endian. Build from the repository root with Blood 0.0.25, Clang and GNU binutils on PATH. The checks also need gzip, Python 3 and Node 24.

```sh
sdk/native/check.sh
sdk/native/out/mole sdk/native/out/north-mole.lfb 288 > /tmp/north-mole.rgba
```

The example writes 96 × 48 top-down RGBA8 to stdout and prints `passing-light` to stderr. [mole.c](mole.c) is a regular C11 application. Its only Phasepaint include is [phasepaint.h](phasepaint.h). To build just the library and example run `sdk/native/build.sh`. Keep the header, two libraries and pkg-config file in `out/` together for a relocatable development package.

```sh
export PKG_CONFIG_PATH="$PWD/sdk/native/out"
cc sdk/native/mole.c $(pkg-config --cflags --libs phasepaint) -Wl,-rpath,"$PKG_CONFIG_PATH" -o /tmp/read-scene
cc sdk/native/mole.c sdk/native/out/libphasepaint.a -pthread -o /tmp/read-scene-static
```

The shared object exports the `pp_*` symbols under `PHASEPAINT_1`. The archive localizes generated runtime symbols. No windowing library is needed. ABI revision 1 is under development. The browser and native SDK consume the same [Blood package assembly](../blood/assemble.sh), which consumes the portable kernel, span program and transport files in full. The desktop event and patch code lives separately.

## Ownership and limits

- Supply a decoded LFB1 or LFD1 byte slice. The host owns decompression and file I/O. Use a bounded decompressor for untrusted input. The example uses local fixtures. The library copies at most 32 MiB at open, expands LFD1 in place and applies the Blood index checks. Pass NULL limits for profile maxima or set both fields to tighter ceilings for input bytes and source pixels.
- The scene is immutable. It can supply many independent renderers. All renderers share the scene’s 512-byte layer bounds index. Each retains one RGBA working surface at the painting's native size, up to 1,720 × 720, and a private pose index. Serialize access to each renderer. Destroy all renderers before closing their scene.
- At each draw supply an unsigned 64-bit sample or one canonical numerator and denominator per clock in file order. A nonempty array overrides the sample. Supply a positive integer world rectangle inside the source and an output up to 3,440 × 1,440. For destination column i, evaluate `x + floor((2*i+1)*world.width/(2*output_width))`. The same rule applies vertically.
- Destination bytes, request, phases and optional event mask must be valid, nonoverlapping host storage. Stride and capacity count bytes. The library checks the last row, writes opaque RGBA8 and leaves padding untouched. The caller retains the result across future draws. Events occupy bits in declaration order. `pp_event_name` writes to a caller-supplied 49-byte buffer.
- `pp_next_change` returns the number of samples to a possible pose or event edge. The query filters moving layers by bounds and compares projected coverage along the direction of each clock. An event always counts even if its subject is offscreen. Use `pp_next_visual_change` to skip event-only wakeups. Both queries account for the exact pixel centres sampled by the output. Occlusion, palette collisions and jumps over short poses can still cause early wakes. Use pp_next_filtered with a renderer to apply the same mask as pp_render_filtered. Its include_events flag keeps event delivery independent of ink visibility. A zero result means there is no later deadline through the last representable sample or the host supplied phases. Recompute the deadline after every camera move, seek or external input change.

## Editing a retained surface

Install a source-sized opaque RGBA ground with `pp_set_ground`. To switch a lamp and its reflection together, prepare the replacement pixels for each rectangle and call `pp_update_ground` for each one before drawing. The rectangle addresses the destination in source coordinates. Each input starts at the top left of its own replacement and may have padded rows. Validation precedes the copy. A rejected edit leaves all earlier accepted edits intact.

For a source-sized view, `pp_patch_filtered` takes the same hidden-clock mask as `pp_render_filtered`. Bit zero refers to the first clock. The mask hides associated strokes for that request and leaves event membership unchanged. The next `pp_patch` uses mask zero. Supply one 32-bit cell per 8 × 8 region, rounding up in both axes. Copy the marked cells from the borrowed surface before the next render. Multiple ground changes accumulate in one bounding rectangle. A full draw or successful `pp_set_ground` makes the next patch refresh the entire surface. A held phase can still need painting after a ground or visibility edit.

## Checks

A 19 × 17 fixture checks partial edge cells, static overlays, malformed ground edits and clock visibility. Across 2,880 North Mole samples, the native test applies up to two ground edits per request and varies the mask, then reconstructs each frame from reported cells alone. Full renders supply expected pixels and the event window is checked independently.

The static test exercises 16 simultaneous renderer objects, sample and phase equivalence, bounds, cropped scaling, row padding and the proposed sleep intervals against 1,440 consecutive North Mole frames. An additional 6 × 5 North Mole crop at (58, 26) falls inside an animated layer’s bounding box and misses all of its spans. Across all 2,880 samples of the joint cycle the visual deadline stays zero and every pixel stays fixed. The event-aware deadline still finds every entry and exit of `passing-light`. Shifting the crop left by one pixel includes an identical portion of the pole in all six poses. The query now sleeps through that whole cycle too. See the [projection checks](../#sleep-through-an-unchanged-view).

The dynamically linked example runs in 28 fresh processes across North Mole and Reed Light, LFB1 and LFD1, and seven samples through UINT64_MAX. Compare its outputs byte for byte with the Wasm decoder and compare event names. Run `INJECT_PIXEL=1 sdk/native/check.sh` to force a mismatch. Neither software path exercises GPU drawing or QFP.

## Bound work before creating a renderer

Use the [four derived counts](../media/LFB1.md#deriving-work-limits-from-validated-bytes)
to choose an edition. The original pp_open keeps its ABI. A caller that
already knows its budget can supply all four ceilings at once.

~~~c
pp_work limit = { .max_spans = 300, .max_source_writes = 16000,
                  .max_wake_edges = 150, .max_wake_spans = 1000 };
pp_scene *scene = NULL;
pp_result result = pp_open_bounded(bytes, length, NULL, &limit, &scene);
if (result == PP_OK) {
    pp_work measured;
    pp_describe_work(scene, &measured);
    pp_close(scene);
}
~~~

Zero is a real ceiling. NULL omits the work policy. The check runs after
validating and copying the program, before exposing a scene. A ceiling
failure returns PP_LIMIT with a null scene. Input byte limits remain
important. Use pp_describe_work on an already-open scene for discovery.
