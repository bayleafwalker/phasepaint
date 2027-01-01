# What covers this layer?

In [Last Train at Aava](night-train.md) the light on the platform disappears behind a passing carriage. Hold the weather and change the train. At the same pixel, the window still illuminates the snow under the carriage.

![At x 76 and y 55, coach-fir covers the reflection. In the next view that same pixel is visible.](examples/aava-visibility.png)

The three columns show the scene, the isolated reflection and its visibility. Amber markers in the margins point to the inspected pixel. In the last column mint means visible and orange means covered. These measurements use layer ownership even when two layers have identical colours.

## Follow the light from Python

Run from the [Studio checkout](README.md) with Node 24 and Python. The example uses a fresh directory, makes no edits and writes one PNG to the current directory.

```sh
python3 - <<'PY'
from pathlib import Path
from tempfile import TemporaryDirectory
from studio.agent.phasepaint import Studio

with TemporaryDirectory() as home:
    scene = Studio(home).open("aava", example="night-train")
    target = "window-reflection"
    report = scene.occlusions(target, budget=2)
    assert report["frames"] == 48
    Path("aava-visibility.png").write_bytes(report["image"])
    under, clear = report["views"]
    assert under["inspect"]["pixel"] == clear["inspect"]["pixel"] == [76, 55]
    assert clear["changedClocks"] == ["train"]
    for row in (under, clear):
        args = row["inspect"]
        pixel = scene.explain(args["pixel"], target=target, at=args["phases"])
        print(row["owner"], args["phases"], pixel["lightTest"]["reason"])
    print(scene.dependencies(target)["upstream"])
    print(scene.next_change([76, 55, 1, 1], at=under["inspect"]["phases"], clock="train"))
PY
```

At train 8/12 the trace reads `coach-fir` and `covered`. At 0/1 it reads `window-reflection` and `responds`. The [light test](lights.md) switches the emitter off and on to check whether the visible colour actually depends on it. Use [behaviour checks](checks.md) to require these readings on a repair.

## From the desk or an agent

In the [desk](desk.md) or an interactive MCP preview, select a pixel. Choose a layer in its stack and press **Find occlusions**. Each button opens the corresponding frame at the measured clock values and marks the pixel. **Share selection** includes the traced layer, the frontmost owner, the full stack and the selected phases. In the local desk a selection on the current revision can fill the proposal form with a covered layer. No edit is submitted by opening a view.

The [SDK](index.mjs), CLI and MCP share this request. Replace the project name with one in the current workspace.

```json
{"project":"aava","target":"window-reflection","detail":"focus","over":"full-cycle","budget":2}
```

Call `inspect` or `phasepaint_inspect`. `inspection.coverage` describes the selected version. The optional sheet is an inline PNG. For each row, pass `inspect` to the inspection tool, `render` to the rendering tool for the complete frame or `crop` to the rendering tool for the detail. The project, revision and any proposal are already present. `panels` gives the three rectangles on the sheet.

## Reading the counts

* `frames` counts independent phase cells at all pose and event boundaries. A clock with no boundaries contributes one cell. Each cell has the same weight. These counts do not measure elapsed time or the frequency of a shot in a performance.
* `visibleFrames` includes partial visibility. `occludedFrames` includes partial and complete coverage. Add `visibleFrames`, `fullyCoveredFrames` and `emptyFrames` to recover the total. A region with no paint has no occluder. A disabled reflection is `dormant` and has no sheet.
* `blockers` lists frontmost owners in descending order of total covered pixel occurrences. A pixel with multiple foreground layers counts once. Inspect its stack for intermediate layers. Each blocker has a `peak` at its largest overlap and a real pixel from that cell.
* `reveal`, when present, gives the first cell in which the target owns that peak pixel. `changedClocks` lists every clock that changed between the two recorded observations. A moving layer can expose a different part of itself at the same canvas coordinate. Check `owners[].sources` for the local coordinates.
* The sheet favours recorded pairs with fewer changed clocks, then larger peak overlap. When a same-pixel pair is unavailable it can show the moment with the most visible paint at a different pixel. The selection is a heuristic. There may be another reveal involving fewer clocks or another pixel.
* `budget` is 1–4 views, default 3. Already visible details in the same moment are skipped. The full survey still covers every cell. Studio reserves the requested additional views within the [joint work budget](README.md#compare-dense-paintings). If it cannot cover the whole grid, it returns an error. For a smaller question, try `next_change` with one clock.
