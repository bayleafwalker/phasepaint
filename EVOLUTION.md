# What changed when the paintings crossed

29 December 2026 · [Feature roadmap](ROADMAP.md) · [Delivery sequence](NEXT.md) · [Validation record](assurance/VALIDATION.md)

At the gate in Glasswater, the egret, the lamp and the pier can hide one another. A viewer can put the boat and bird into ten distinct layer pairings at one pixel. Playback visits eight. That difference matters to an artist repairing a single crossing, to a player deciding what to fetch and to a test claiming to cover every frame.

The [workshop](studio/WORKSHOP.md) builds the examples from local sources. The waterfall work uses a separate local clip. Its reports describe one fixed camera. Keep source footage, personal edits and recovery files private.

## The twelve working paths

| Feature | What can be checked now | Direction for the next revision |
| --- | --- | --- |
| 1. Inspection | [Crossing review](studio/reveal/) carries a pixel view to another edition, flags ambiguous bindings and keeps the earlier crossing accessible. | Follow an object when its screen position changes and show which part of the match came from the author. |
| 2. Source maps | [Paint surface](studio/maps/#carry-a-surface-across-an-edge) moves selected depth, weather and motion values together while preserving earlier corrections. | Attached snow follows sway and reflects while the rain correction stays in place. Extend this to separate articulated branches and compare their shared edges through a crossing. |
| 3. Phase and ink | [Offset repair](studio/reveal/#restore-a-missing-crossing) can bring a lost crossing back for four samples or match the earlier 96. The preview reports changed pair counts. | Carry the chosen edit back to rational source drivers. Compare the lengths of uninterrupted visits and the timing of events across the whole painting. |
| 4. Connected motion | [Pin priorities](experiments/predict/) distinguish visible disagreement, joint error and reversals. The best priority differed on a second set of rigs. | Let an artist mark where a turn matters and score competing repairs on both sides of the occluder. Measure how long a real correction takes. |
| 5. Weather | [Tilting the shoreline](studio/maps/) directs a reflection with a painted waterline and protected banks. | Carry the shoreline along a moving platform. Expose discontinuities when two receiver regions meet. |
| 6. Depth | [Sparse backing rehearsal](studio/spatial/#rehearse-a-turn) recovered 588 stage frames with 5,523 bytes of additional RGB. | Share a bounded cache with motion pages and handle sudden reversals during a fetch. Compare against fully baked Blood views. |
| 7. Light | [Selected ink patches](studio/light/MEASUREMENT.md#measure-an-ink-from-the-painting) replay a visible Blood owner and verify three encoded targets. | Compare the patch and surrounding artwork on a measured display. Record ambient light, viewer and output mode. |
| 8. Memory | [Gate Watch](experiments/applications/game/gate/) rehearses changes to choices and meanings in isolated editions. | Let an author trace a decision through three editions, including two incompatible interpretations of a returning visitor. |
| 9. Footage | [Local contact paths](experiments/signals/falls_contact.md) preserve four independent clocks while fitting a selected seam. [Edge comparison](studio/current/#follow-an-edge-through-an-edit) follows actual neighbouring pixels. | Make the contact follow a moving crest. Compare the gained and lost motion at both boundaries on a second cleared shot. |
| 10. Repair | [Three-way editing](experiments/living/) retains unresolved layers and accepts a common ancestor selected by the author. | Give a saved fork its own verifiable link to its parent and carry the edit history through a native collection restore. |
| 11. Navigation | [Blood joins](assurance/viewport/UPLOAD.md) reduced moving upload calls from 282 to 154. Median time through readback rose from 261 to 265 µs. | Include native packet preparation and presentation timing in the decision. Measure held and moving views separately. |
| 12. Delivery | [Bounded motion delivery](blood-native/transport/COSTS.md#revisiting-motion-under-pressure) prices refetches and rejects oversized windows. Cancelled seeks preserve the previous picture. | Jointly price camera and motion prefetch. Compare visible waiting time, useful bytes and abandoned work during repeated reversals. |

## What the measurements change

**Timing belongs with the evidence.** Independent phase coverage is useful for live input. The programmed clock schedule answers what a passive viewer will see. The all-time verifier merges histories only when the future clocks cannot distinguish their sample residues. Expensive inputs return an explicit limit. The earlier finite-model checks remain an independent comparison.

**Store what changes at its own scale.** The waterfall sunlight edition needs 111,020 bytes of painting data for its opening second and 889,774 for all groups. The single file costs 888,313. A visitor with the right earlier edition needs 22,853 bytes for the measured update. A 96-stroke checkpoint includes the current artwork changes and both history directions in 13,978 bytes. Each figure has a different baseline. Browser code, caches, transfer headers and archival source have their own costs.

**Count calls as well as pixels.** A moving camera batch originally issued 485 rectangle uploads and sometimes lost to full transfers. Joining adjacent spans brought that count to 282 without transferring extra paint. A dense redraw is still useful. The [paired trials](assurance/viewport/upload.jsonl) include the slower cases.

## What changes when the painting leaves the studio

[The media plan](MEDIA.md) separates how long a work runs from how much territory a viewer can explore. The lighthouse keeps the same score over long playback. The train evaluates a large world locally. A paged river can fetch the same motion twice. Record the active profile and cache state with every delivery result.

Extend paths 11 and 12 with [paired playback measurements](MEDIA.md#playback-and-hosting-benchmark). Compare complete visits against both a cached MP4 and a continuously changing rendition. Keep [illustrative transfer calculations](MEDIA.md#delivery-model) separate from network traces, provider bills and whole-device energy.

## Evidence still needed outside this build

The [seven application studies](experiments/applications/) separate repeatable software results from audience and hardware observations. A connected display's presentation feedback cannot establish optical response. Digital LED agreement leaves independent oscillator drift and physical colour open. A verified colour transform leaves actual emitted light open. Motion rankings, teaching transfer, long-term use and developer adoption need independent participants. The [review materials](experiments/applications/tasks/STUDY.md) are ready for that work. No flash-safety certification, audience result or whole-system power saving follows from these checks.

## Repeat the connected checks

The [recorded run](assurance/evolution-results.json) includes binary and
pack hashes. Its timing values describe this workstation. The checks
include the original Sunlight painting and six Islands revisions.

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
nix develop .#blood -c bash sdk/native/build.sh
nix develop .#blood -c bash sdk/limits/build.sh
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

The [connected outline audit](experiments/signals/falls_share.md) found
66 severe joined samples on Drift, 702 after sharing a path and zero
after fitting the simultaneous contacts. The fitted edition still has
211 severe individual samples. Its unvaried cycle fell from 5,486,052
to 238,524 ticks. Keep the original and fitted choices available.

The [localized edit](experiments/signals/falls_contact.md) keeps the
5,486,052-tick schedule. On a common set of 804 sides, including 164
interior sides that either local edit could split, severe joined samples
were 501 for Drift, 568 for Bridge, 126 for Collar and 211 for Patch.
The extra sides change the question. Bridge still performed best along
the original cuts. Collar was 4,424 bytes smaller than Drift, yet an
update from Drift cost 619,904 bytes. Compare a moving contact against
both its original and newly exposed neighbours before adopting it.

These counts came from a [limit that was too strict](assurance/river/LIMIT.md).
It used one passage of the recording, while the painting plays three, so
the recording itself failed. With every played frame counted, Drift has 8
severe joined samples and Collar none. What still separates a cut from the
recording is motion. Light changes on its two sides correlate at 0.05 in
Drift and 0.68 in the recording.
