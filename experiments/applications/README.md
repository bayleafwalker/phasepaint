# Seven uses for a painting with independent clocks

[Wall-clock wallpaper](https://bayleafwalker.github.io/phasepaint/experiments/applications/hosts/wallpaper.html) · [Clock and LED dashboard](https://bayleafwalker.github.io/phasepaint/experiments/applications/hosts/dashboard.html) · [Wave and return](https://bayleafwalker.github.io/phasepaint/experiments/applications/tasks/)

![North Mole semaphore, beam and water](svg/north-mole.svg)

The same time should select the same pose on different hosts. These are
small feasibility tests of that promise. They give no evidence of audience
demand, power savings, novelty or commercial freedom to operate.

| Study | Evidence from this build | Open question |
| --- | --- | --- |
| [Wallpaper and dashboard](hosts/) | Both browser hosts switch between three verified Blood programs and mix UTC with external phase inputs. | Will anyone keep using them outside a test? |
| [Disconnected lights](hosts/) | Native and Wasm hosts agree across 209,892 digital matrix samples. Full-loop bounds cover clock differences up to six samples. | What drift and colour differences appear on physical displays on separate networks? |
| [Agent authoring](tasks/#one-run-with-three-authoring-tools) | Ten tasks per route, three routes and 19 passing entries reproduced on native Blood. | Would an independent human rank the motion the same way? |
| [Teaching](tasks/#five-reader-teaching-pilot) | A [local study](tasks/STUDY.md) counterbalances two problems and records transfer to new examples. | Can five readers transfer the ideas to a fresh example? |
| [Change report](change/) | Three full sampled loops, 209,892 matching frames across native Blood, Wasm and the JS reference. FFmpeg attenuation compared on excerpts and controls. | How would an independent specialist analyser handle moving stripes, spatial extent and display conditions? |
| [SVG](svg/) | The two small scenes render as script-free animated images. The larger Orchard took substantially more CPU in the tested browser. | Does a given README host actually preserve the result at reasonable cost? |
| [Godot](game/) | A drop-in background reads the same compiled layer program. Fifteen tested crops and event sets matched the native player. | Would three developers use it in a real project? |

The pilots use original Phasepaint assets. No hardware installation, tracking,
recruitment, reader trial or third-party outreach is part of the build.
Treat a mathematical loop length as a property of the sampled clocks.
A viewer can notice similar frames much sooner. The change report describes
pixels on a specific grid. It cannot certify flash safety.

## Iteration 07 close · 2026-12-29

**Morning summary:** all seven application pilots and the native compiler
passed their existing software fixtures. The 34-test application and Lifeblood
suite passed; the teaching page, Godot comparison, full change report and SVG
frame check also passed as standalone reproductions. The report now records the
current Phaseblood Wasm hash. A new dashboard fixture checks a 50 ms node offset
at 144 Hz: it selects tick 7 and matches the native LED pixels.

| Pilot | Verified in this pass | Remaining evidence gap |
| --- | --- | --- |
| Wallpaper and dashboard | Frozen UTC, direct jumps, cold relaunch, native/JS/Wasm pixel parity and the 50 ms offset fixture. | Real host clock discipline and continued use. |
| Disconnected lights | Simulated 32 × 32 node matches the native frame at selected offsets. | Physical displays, network skew and colour calibration. |
| Agent authoring | Eleven reference tasks pass; native replay checks cover the compound cutout and watch cases at 64 samples each. Wrong-clock, mask and event controls fail as expected; all 121 bell-pair predictions pass. | No current eleven-task model cohort or human motion ranking; saved model results cover ten tasks. |
| Teaching | Wave, slope, wrap and clock-puzzle checks pass; browser play, pause, scrub, download and narrow layouts pass. | No reader trial or transfer measurement. |
| Change report | 189,732 Reed Light and 2,880 North Mole samples match native and Wasm; stored results match the current build. | The analyser is not an independent safety certification and says nothing about display conditions. |
| SVG | All 22 selected frames match native output for North Mole, Reed Light and Orchard. | Browser-specific animation cost; CPU was not remeasured in this close. |
| Godot | Fifteen RGBA crop hashes and marker sets match Blood, including wrap, late seek and malformed input. | No integration in a shipped game or developer trial. |

The focused command passed **34/34 tests** with Node 24 and the newly built
native Phasepaint Player. Godot 4.7.2 passed its headless fixture check. The change report
reproduced `results.json`; SVG exact-frame checks ran without the optional CPU
measurement. The first sandboxed attempt could not launch Nix-store children
and FFmpeg timed out; the same checks passed outside the sandbox. These results
are local software evidence only. They do not establish demand, power savings,
platform support, safety or external use.

## Reproduce

Use the [native Blood compiler](../../blood-native/life/) from the repository root.
With Node 24, the repository browser dependencies, Chromium, Godot 4 and
FFmpeg available, set `CHROME` and `GODOT` to the executable paths.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export PHASEPAINT_PLAYER="$PLAYER"
node --test --test-isolation=none experiments/applications/*/*.test.mjs experiments/living/*.test.mjs experiments/living/lifeblood/*.test.mjs
node experiments/applications/tasks/check.cjs
node experiments/applications/game/check.mjs
node experiments/applications/change/report.mjs > /tmp/phasepaint-report.json
diff -u experiments/applications/change/results.json /tmp/phasepaint-report.json
```
