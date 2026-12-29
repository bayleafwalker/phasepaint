# What changed when the paintings crossed

29 December 2026 · [Feature roadmap](ROADMAP.md) · [Delivery sequence](NEXT.md) · [Validation record](assurance/VALIDATION.md)

At the gate in Glasswater, the egret, the lamp and the pier can hide one another. A viewer can put the boat and bird into ten distinct layer pairings at one pixel. Playback visits eight. That difference matters to an artist repairing a single crossing, to a player deciding what to fetch and to a test claiming to cover every frame.

The [workshop](studio/WORKSHOP.md) builds the examples from local sources. The waterfall work uses a separate local clip. Its reports describe one fixed camera. Keep source footage, personal edits and recovery files private.

## The twelve working paths

| Feature | What can be checked now | Direction for the next revision |
| --- | --- | --- |
| 1. Inspection | [Glasswater](studio/reveal/) reads hidden layers at a chosen pixel from native and Wasm Blood. Saved views bind to the expanded program. | Project a view through a layer rename, show ambiguous matches and preserve the original view alongside the repaired one. |
| 2. Source maps | [Six strokes](experiments/signals/FALLS.md) seed four currents including an enclosed strand and two detached streams. [Map room](studio/maps/) keeps painted corrections during regeneration. | Offer a shared correction brush that can move an edge between owners while retaining depth, material and exposure overrides. |
| 3. Phase and ink | The [take inspector](experiments/living/#see-what-a-performance-covers) compares recorded dwell with exact export counts and renders a missing crossing. | Carry a chosen crossing through a revision and explain when the new clock schedule loses it. |
| 4. Connected motion | The [pin guide](experiments/predict/#which-pin-should-i-add) asks for one observation where proposals visibly diverge after occlusion. | Compare visible errors, joint accuracy and reversals after successive pins. Measure artist time separately. |
| 5. Weather | [Moving receivers](studio/maps/) carry exposure and reflected colour into [Light desk](studio/light/). Shelter, locks and the painted pool bound the effect. | Direct a tilted shoreline using a receiver coordinate map. Check that the far bank never receives reflected light and the near bank can occlude it. |
| 6. Depth | [Archived camera](experiments/applications/collection/) restores 25 views × 12 poses and a 45-second shot. | Carry the reveal mask between views and prefetch the smallest needed strip of backing before a turn. Check disocclusion with a moving foreground. |
| 7. Light | [Display rasters](studio/light/MEASUREMENT.md) check encoded SDR, P3 and PQ. [Current brush](experiments/signals/CURRENT-BRUSH.md) searches 1,024 grades per changed edge. | Link a selected lighting witness to the corresponding display patch. Collect instrument readings with display mode and ambient light. |
| 8. Memory | [Gate Watch](experiments/applications/game/gate/) transfers selected visitor choices across editions and flags a change in the meaning of a light. | Give authors a way to describe compatible choices, inspect earlier revisions and rehearse a migration offline. |
| 9. Footage | [River hours](blood-native/transport/VIEWER.md) seeks independent currents using only needed groups. [Stroke checks](experiments/signals/seam.mjs) locate the largest new contrast. | Combine edit-local recompilation, daylight margins and motion paging. Compare a second cleared shot with camera drift, disappearing surfaces and a foreground crossing. |
| 10. Repair | [Sparse history](experiments/living/edit.mjs) stores 96 Glasswater strokes in 7,138 bytes of reversible payload. Checkpoints retain undo and redo across recovery. | Give conflicting browser edits separate branches and compare the affected areas before combining. Keep checkpoints portable to native authoring tools. |
| 11. Navigation | [Blood ring updates](blood-native/viewport/) drive a verified [hardware texture](assurance/viewport/UPLOAD.md) through wrapped camera motion. | Measure when to combine nearby rectangles even if that copies extra pixels. Use the same decisions on a physical presenter and repeat at multiple refresh rates. |
| 12. Delivery | [Paged starts](blood-native/transport/PAGES.md), [cached upgrades](blood-native/transport/DELIVERY.md) and [artist recovery](experiments/applications/collection/) cover three different needs. | Make the author choose a target and show first view, seek, revision and complete recovery costs from the actual package. |

## What the measurements change

**Timing belongs with the evidence.** Independent phase coverage is useful for live input. The programmed clock schedule answers what a passive viewer will see. The all-time verifier merges histories only when the future clocks cannot distinguish their sample residues. Expensive inputs return an explicit limit. The earlier finite-model checks remain an independent comparison.

**Store what changes at its own scale.** The waterfall sunlight edition needs 111,020 bytes of painting data for its opening second and 889,774 for all groups. The single file costs 888,313. A visitor with the right earlier edition needs 22,853 bytes for the measured update. A 96-stroke checkpoint includes the current artwork changes and both history directions in 13,978 bytes. Each figure has a different baseline. Browser code, caches, transfer headers and archival source have their own costs.

**Count calls as well as pixels.** A moving camera batch originally issued 485 rectangle uploads and sometimes lost to full transfers. Joining adjacent spans brought that count to 282 without transferring extra paint. A dense redraw is still useful. The [paired trials](assurance/viewport/upload.jsonl) include the slower cases.

## Evidence still needed outside this build

The [seven application studies](experiments/applications/) separate repeatable software results from audience and hardware observations. A connected display's presentation feedback cannot establish optical response. Digital LED agreement leaves independent oscillator drift and physical colour open. A verified colour transform leaves actual emitted light open. Motion rankings, teaching transfer, long-term use and developer adoption need independent participants. The [review materials](experiments/applications/tasks/STUDY.md) are ready for that work. No flash-safety certification, audience result or whole-system power saving follows from these checks.

## Repeat the connected checks

The [recorded run](assurance/evolution-results.json) includes binary and
pack hashes. Its timing values describe this workstation. The checks
include the original Sunlight painting and the two Islands revisions.

Use the [workshop dependencies](studio/WORKSHOP.md), a local Chromium executable,
Node 24 and Python with Tk. Supply a display or make Xvfb available on PATH.
The runner creates a private virtual X display for the camera editor when
DISPLAY is unset. It stops on a failed command, missing output, skipped unit
tests or a missing group. Run from the repository root.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export CHROME="$(command -v chromium)"
export PY=python3
out=$(mktemp -d)
nix develop .#blood -c bash blood-native/viewport/build.sh "$out/viewport"
"$PY" -B assurance/evolution.py --viewport "$out/viewport" > "$out/checks.json"
```

Append `--hardware` for the Wayland hardware texture comparison.
Append `--river /absolute/path/to/demo.qfp.gz` for each locally compiled
waterfall edition. These paths exercise real playback and 45-day seeks.
Recreating the [source-relative daylight comparison](assurance/river/)
also needs the approved local capture. Check the [runner's failure controls](assurance/test_evolution.py)
with `python3 -B -m unittest discover -s assurance -p test_evolution.py`.

To test the offline witness controls, add one `--witness` per mapped
folder and its individual audit JSON. For the comparison player, pass
the revised, earlier and deliberately incompatible paintings in order.
These options go before the output redirection.

```sh
--witness "$runs/islands-day" "$out/edges.json" \
--compare "$runs/islands-shoulder/demo.qfp.gz" \
  "$runs/islands-day/demo.qfp.gz" "$runs/sunlight/demo.qfp.gz"
```

## The next question for the waterfall

The [edge audit](assurance/river/#find-a-single-hard-edge-inside-a-passing-join)
found a defect hidden by the whole-border average. Islands passed all
78,113,792 aggregate comparisons, yet 441 of 640 edges exceeded their
own peak somewhere in the day. [Joint palette choices](experiments/signals/falls_edges.md) reduced that
number to 144 and the worst excess from 54.043 to 23.135 levels. All
889 moving boundary pixels still moved. The cost was lower motion at
those edges, aligned RGB RMSE increasing from 7.182 to 7.248 and a
pack growing from 900,854 to 908,858 bytes. Use the
[matching-pose comparison](studio/current/#compare-two-revisions-at-the-same-instant)
to judge whether a particular repair improves the picture.

The [two-minute playback audit](assurance/river/#how-long-does-a-bright-edge-last)
exposes a competing cost. The repair reduced the sum of excess contrast
by 24%, yet increased the count of over-limit edge samples by 12%.
The [duration-aware pass](experiments/signals/falls_dwell.md) then
cut excess samples from 16,896 to 6,570 at a cost of 1,057 compressed
bytes. On two schedules excluded from fitting it also cut counts by
more than half. A local excess remains somewhere in 1,438 of 1,440
frames. The new pass remains optional.

Check whether neighbouring excesses form a continuous outline.
Let artists protect a bright crest, inspect
the neighbours the choice affects and compile a new local repair. Compare
the resulting recording, independent poses and actual display samples
separately. A lower peak alone cannot decide which crest to keep.
