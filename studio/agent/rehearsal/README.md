# A painting, a diagram and a new scene

![The Last Reach. A skiff drifting between two weirs, a beacon on the far bank and a heron in silhouette](../examples/reach.webp)

Three fresh agent sessions used the public Studio tools. Two repaired separate works. A third received their exports in an empty workspace, checked the repairs, continued both projects and made **The Last Reach**. The bright, broken line below the beacon began as the station train's headlamp footprint.

Run the [offline replay](replay.mjs) from the repository root with the [Studio setup](../README.md).

```sh
node studio/agent/rehearsal/replay.mjs
node studio/agent/examples/kit.mjs ./studio-examples
```

Open `studio-examples/reach.html`. Hold **boat** and change **current**, then swap. Select pixels around the lantern and on the water. Use `reach.bundle.json` to recover the editable project and its original accepted change. The kit's station and timing examples are demonstrations of their own. Replay uses the two deliberately faulty starting points described below.

## What was observed

| Task | Accepted change and result |
| --- | --- |
| [Station](last-service.json) | With the waiting room dark, an independent yellow mark still lit both snow banks. The author linked the existing footprint to the window and protected the other 45 layers plus four regions. In all 48 train and weather cells the dark image matches the reference. Relighting changed 9,165 pixel occurrences within the expected footprints across those cells. |
| [Controller](controller.json) | A monitor held a +1 reading on a path one tick late. The author restored live readings, preserving the held example, actual retry and presentation. The recipient checked seven delays, three monitor settings, three cues and six times, giving 378 observations. |
| [The Last Reach](last-reach.json) | The recipient authored a new 224 × 126 painting from a river brief. It has 63 layers. All 12 current poses × 8 boat poses produce distinct images. Switching off the lantern changed 70,448 pixel occurrences over 96 pairs, all within its footprints. The 195 pixels of the heron's silhouette held still. |

The station author chose a spill weight of 0.36. The original demonstration has 0.23. The task left this choice open. The replay compares dark pixels exactly and checks the location of every light response against the reference. It allows this difference in lit colour.

The [recipient's record](recipient.json) preserves the measurements for the session, including reopening the edited works from new Python and JS processes. The painting and diagram authors were given symptoms and constraints, without correction instructions. The recipient was given only the exports and public documentation. All sessions ran on one workstation under the same OS user, with separate Studio directories. These are working examples. Tooling changed during the rehearsal, so these results cannot be used to compare model quality or first-attempt success.

## What changed during the exercise

The artist's first 12 × 8 draft could render a frame but exceeded the full review limit. An intermediate 8 × 6 draft could be compared but exceeded the Wasm bake budget. A 6 × 6 version passed both and lost poses. The final work recovered the full 12 × 8 motion after adapting the readers to use exact cropped masks.

* A full comparison of the final two revisions costs 29,704,128 layer pixels under the [grid plan](../grid-renderer.mjs). The final Wasm bake scans 702,460 pixels. Review still refuses work above 64 million, and Wasm still limits baking to four million.
* The artist originally imported the mask with `useMaterial`, released its binding, then bound it again to replace the train movement. The [current recipe](../last-reach.mjs) follows the import with a `set` operation on distortion in the same structural edit. Both produce the identical source digest. The archived operations retain the original sequence.
* The [player test](../player.test.mjs) drives Chromium through all 96 independent positions using its exact turn controls. The [native check](../parity.test.mjs) compiles the work independently and compares every cell when `PLAYER` is available. The recipient's browser and the additional native comparison were separate checks. The three-second WebP samples 24 frames at 125 ms each.

The three JSON decision logs omit their bulky starting scenes. The replay regenerates those scenes and verifies each original bundle checksum before accepting any stored decisions. It checks the recovered beam against the actual exported material, renders a new light intervention and verifies the unchanged foreground. The replay probes its own fixed pixel coordinates, so its covered sample count can differ from the recipient's count. The complete result is reproducible without a model, provider or original Studio database.

## Run a fresh handoff

For a new trial choose unused directories, then seed the two faulty projects.

```sh
node studio/agent/rehearsal/replay.mjs seed ./first-studio
export PHASEPAINT_HOME="$PWD/first-studio"
node studio/agent/cli.mjs open '{"project":"last-service"}'
node studio/agent/cli.mjs open '{"project":"controller"}'
```

Give each author a new context and one brief. For an independent exercise keep this report, the saved decisions and the check code outside the author context.

* **Station** — The waiting room is shut but two patches on the platform still look lit. Explain the cause, make them respond to the room, leave the room dark and keep the rest of the painting intact. Compare the work, test the switch, save and export it.
* **Controller** — Start with a live reading, feedback that responds to the actual late path and a working stale-reading demonstration. Preserve the setup, labels, cues and retry. Review and save the correction.

After both authors have accepted their proposals, export and check the results.

```sh
mkdir ./transfer
node studio/agent/cli.mjs export '{"project":"last-service","format":"bundle"}' > ./transfer/transfer.json
node studio/agent/cli.mjs export '{"project":"controller","format":"bundle"}' > ./transfer/diagram-transfer.json
node studio/agent/rehearsal/replay.mjs check ./transfer
```

Give a third session the two files, the public tools and its own empty `PHASEPAINT_HOME`. Have it check the behaviour, make a further reversible change, and create an original beacon beside a stepped river at blue hour. The water and boat should move independently. Ask it to preserve a still foreground silhouette and carry a material forward from the station. The automated `check` covers the repairs. The new artwork needs its own review.
