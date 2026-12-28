# Seven uses for a painting with independent clocks

[Wall-clock wallpaper](https://bayleafwalker.github.io/phasepaint/experiments/applications/hosts/wallpaper.html) · [Clock and LED dashboard](https://bayleafwalker.github.io/phasepaint/experiments/applications/hosts/dashboard.html) · [Wave and return](https://bayleafwalker.github.io/phasepaint/experiments/applications/tasks/)

![North Mole semaphore, beam and water](svg/north-mole.svg)

The same time should select the same pose on different hosts. These are
small feasibility tests of that promise. They give no evidence of audience
demand, power savings, novelty or commercial freedom to operate.

| Study | Evidence from this build | Open question |
| --- | --- | --- |
| [Wallpaper and dashboard](hosts/) | Two browser surfaces load the same native North Mole program and take their sample from UTC. | Will anyone keep using them outside a test? |
| [Disconnected lights](hosts/) | Model two independent 32 × 32 RGB displays with controllable clock skew. | What drift and colour differences appear on physical displays on separate networks? |
| [Agent authoring](tasks/#one-run-with-three-authoring-tools) | Ten tasks per route, three routes and 19 passing entries reproduced on native Blood. | Would an independent human rank the motion the same way? |
| [Teaching](tasks/#five-reader-teaching-pilot) | A wave plate and a clock puzzle test phase slope and joint periods. | Can five readers transfer the ideas to a fresh example? |
| [Change report](change/) | Two full sampled loops, 192,612 matching frames across native Blood, Wasm and the JS reference. FFmpeg attenuation compared on excerpts and controls. | How would an independent specialist analyser handle moving stripes, spatial extent and display conditions? |
| [SVG](svg/) | The two small scenes render as script-free animated images. The larger Orchard took substantially more CPU in the tested browser. | Does a given README host actually preserve the result at reasonable cost? |
| [Godot](game/) | A drop-in background reads the same compiled layer program. Fifteen tested crops and event sets matched the native player. | Would three developers use it in a real project? |

The pilots use original Phasepaint assets. No hardware installation, tracking,
recruitment, reader trial or third-party outreach is part of the build.
Treat a mathematical loop length as a property of the sampled clocks.
A viewer can notice similar frames much sooner. The change report describes
pixels on a specific grid. It cannot certify flash safety.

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
