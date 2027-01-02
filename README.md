# Phasepaint

**Pictures you can keep directing after they’re drawn.** Stop the ferry while the water moves. Put the same painting on a wall, in an article or on a slide. [Try it in the talk](https://kotona.app/phasepaint/#clocks/0.288h.0.0) or [open Last Ferry in the scene editor](https://bayleafwalker.github.io/phasepaint/experiments/living/?scene=last-ferry).

Phasepaint is an interactive visual medium and a family of tools for making and sharing scenes. A writer can embed a living diagram without ever opening the editor. [Explore Phasepaint](https://kotona.app/projects/phasepaint/) or [follow the orange envelope](https://kotona.app/which-letter/) through two runs with identical readings.

[Take a windmill apart in nine slides](https://kotona.app/how-phasepaint-works/) or [download the ferry talk and editor](https://github.com/bayleafwalker/phasepaint/releases/download/present-readings-2027-01-01/Phasepaint-Present.zip). Extract the ZIP and open `The-last-crossing.html`. To make a version of your own, open `Editor.html`. The [original offline editions](https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01) include the drawing desk, recordings and research lab.

| What you want to do | Where to start |
| --- | --- |
| Paint pixels, palettes and masks | [Rillpaint](https://github.com/bayleafwalker/rillpaint) is an independent editor. Keep the editable `.rill` project and export a QFP painting or a map PNG. |
| Direct a scene and record a performance | [Phasepaint Studio](studio/WORKSHOP.md) brings together the scene editor, maps, lighting and motion tools. |
| Recolour a painting and share it | [Remix](studio/remix/) changes inks, speeds and shape, then gives you a link, a picture or a playable file. |
| Keep a painting on your desktop | [Wallpaper mode](blood-native/README.md#desktop-wallpaper) in the native player draws behind your windows on Hyprland, sway and similar. |
| Keep a painting on a screen | [Ambient](studio/ambient/) follows your local time and, if you ask, your weather. |
| Create or review a work with an agent | [Studio for agents](studio/agent/) shares editing, pixel inspection and review between the browser, CLI, SDK and MCP. See how [three sessions](studio/agent/rehearsal/) repaired a [night train](studio/agent/night-train.md) and [voltage controller](studio/agent/timing.md), then authored a river painting. |
| Give a talk or explain a mechanism | [Phasepaint Present](present/stage/) lets you frame a painting, change a recording and export a talk. [Try the six-file website](present/stage/counter/) with its own player. |
| Watch a painting | Open a [painting file](web/) or [the standalone gallery](https://kotona.app/phasepaint/painting/) in Phasepaint Player. The native player runs on Wayland. |
| Embed a scene | The [Phasepaint SDK examples](EMBED.md) use the [program reader](experiments/living/lifeblood/#drive-a-compiled-painting), [figure worker](present/stage/figure.mjs) and [native streams](blood-native/life/#stream-performances). |

**Phaseblood** is the playback engine written in **Blood**. Inside it, **Lifeblood** selects poses and active events from exact clock positions. Phaseblood draws those poses with the chosen inks. [Follow one frame through the engine](ARCHITECTURE.md) or [see what’s next](NEXT.md).

## Explore the collection

[Paintings on e-paper, simulated](experiments/eink/) · [Embed a painting](sdk/) · [Build the static gallery](web/exhibit/) · [Living image research](LIVING-IMAGE.md)
[The rainy trail](studio/trail/) · [4K firelight](studio/ember/) · [A painted fjord](sdk/panorama/) · [Two-minute ultrawide study](sdk/study/)

[Build the workshop](studio/WORKSHOP.md) for a five-painting gallery, a live camera, a crossing inspector and native replay checks. Run `node studio/serve.mjs` with Node 24 to [direct Last Ferry locally](http://127.0.0.1:8765/). [Record a performance](experiments/living/) or [build an offline gallery](experiments/applications/collection/).

![The Passing Light, a blue lighthouse above jade surf](demo.png)

*The Passing Light* sends a sweep of lemon light through the lantern panes. Three rhythms meet in the cove. Surf rolls toward shore, foam moves twice as fast and the sunset reflection breaks into short strokes. The dark lines of the lighthouse stay still.

[Compile a scene in Blood](blood-native/life/) · [Seven application pilots](experiments/applications/) · [Wall-clock player](https://bayleafwalker.github.io/phasepaint/experiments/applications/hosts/)

[Lifeblood · exact timing and events](experiments/living/lifeblood/) · [Try independent clocks](https://bayleafwalker.github.io/phasepaint/experiments/living/)

[Give a talk with Last Ferry](https://kotona.app/phasepaint/) · [Keep one painting running](https://kotona.app/phasepaint/painting/) · [Source and hosting experiment](present/stage/)

[Frost over the cove](https://bayleafwalker.github.io/phasepaint/experiments/state/frost/) · [The colour of a day](https://bayleafwalker.github.io/phasepaint/experiments/directions/orchard.html) · [Keyed palette study](experiments/directions/#the-colour-of-a-day)

[Evolution and evidence](EVOLUTION.md) · [Delivery sequence](NEXT.md) · [Feature roadmap](ROADMAP.md) · [Scene format and editor](experiments/living/)

[Play the phase studies](https://bayleafwalker.github.io/phasepaint/experiments/directions/) · [Measurements and reproduction](experiments/directions/)

[Generate weather, depth and motion maps](studio/maps/) · [Explore independent colour and motion](studio/maps/DIMENSIONS.md)

## Try it

[Present a moving diagram](https://bayleafwalker.github.io/phasepaint/present/) · [Hold the sea still](https://bayleafwalker.github.io/phasepaint/present/read.html) · [220 letters took longer](https://bayleafwalker.github.io/phasepaint/present/tick.html) · [Print a canal lock guide](https://bayleafwalker.github.io/phasepaint/present/guide.html) · [Embed a figure](present/) · [Compare a 34-second walkthrough to H.264](present/VIDEO.md)

[Plant a light in The Orchard of Tides](https://bayleafwalker.github.io/phasepaint/experiments/tidebook/) · [How the orchard remembers](experiments/tidebook/)


[Watch the long-form light study](https://bayleafwalker.github.io/phasepaint/web/?long&gpu) · [Compile a PNG](experiments/longform/)

Use **Skip 1 hour** to watch the sky change while the reflection keeps its own rhythm. Seven clocks run from eight seconds to a day. The player can calculate any pose directly from the time.

[Play The Passing Light](https://bayleafwalker.github.io/phasepaint/) · [Explore The Night Mail](https://bayleafwalker.github.io/phasepaint/experiments/giga/) · [Follow the train](https://bayleafwalker.github.io/phasepaint/experiments/giga/?tour=train) · [Watch the town](https://bayleafwalker.github.io/phasepaint/experiments/giga/?tour=town)

[Open a QFP painting in the browser](https://bayleafwalker.github.io/phasepaint/web/?gpu) · [Author in Blood](author/) · [Compare native and browser draws](web/)

The [offline studio](studio/) produces editable masks and checks motion. Two research examples [convert a short clip into palette tracks](experiments/signals/) and [predict connected motion](experiments/predict/). Playback needs no model.

The [panorama](experiments/giga/) draws a 68,800 × 28,800 world through a WebGL2 viewport. Press S for stats and optional ten-second stress runs. The [offscreen lab](experiments/limits/) compares CPU and GPU rendering of seeded static. On the lighthouse demo S or F3 shows draw FPS and timing. None of these counters measures physical scanout.

On x86-64 Linux, from a Wayland session with Nix flakes enabled, run

```sh
nix run github:bayleafwalker/phasepaint
```

Space pauses, F3 toggles stats, F11 toggles fullscreen and Escape quits. The native player opens a normal SDL3 window. Phaseblood reads the bundled pack and draws each frame. [Native build and checks](blood-native/README.md) cover the format and the optional QuickJS and Rust reference. Nothing runs in the background after you close it.

For a browser preview, clone this repository and run the following in its root.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the demo](http://127.0.0.1:8080/). Click the painting to pause. Reduced motion starts paused. Use `?engine=rust` or `?engine=js` to compare backends. The default probes a Blood WebAssembly module, falls back to Rust on a startup failure and uses JavaScript if neither module loads. The checked-in modules have no imports.

To embed the demo, serve the top-level HTML, JS, PNG and Wasm files together as static assets.

```html
<iframe src="/phasepaint/index.html" title="The Passing Light"
  loading="lazy" style="border:0;width:100%;aspect-ratio:43/18"></iframe>
```

## Author a scene

Four installable agent skills cover [composing a scene](skills/phasepaint-create/SKILL.md), [refining motion](skills/phasepaint-motion/SKILL.md), [explaining a mechanism](skills/phasepaint-explain/SKILL.md) and [reviewing changes](skills/phasepaint-review/SKILL.md). Copy the desired folder under `skills/` into your agent’s skills directory, preserving its name. For Codex use `~/.agents/skills/`. The [Blood authoring kit](experiments/agent-trial/) provides examples, diagnostic hints, a fast typecheck and guarded Wasm exercises.

Start with [scene.js](scene.js). The grid is fixed at 1720 × 720, giving a 2 × 2 block per painted pixel on a 3440 × 1440 display. Use an opaque 256-colour plate. [The art brief](brief.md) includes the indexing recipe. Replace demo.png and regenerate the native pack with `node blood-native/pack.cjs`. The catalog and native executable expect the demo id.

```js
function score(ctx, id, patch, tint, tau) {
  const reflection = patch([515, 360, 220, 246], 96, (x, y, r, g, b) =>
    r > 165 && g > b + 24 ? [-y / 5, 28] : null, tint, 6)
  return tick => reflection(tick)
}
```

A patch declares a rectangle in x, y, width, height order. The selector runs at load time and returns a starting phase and material number, or null to leave a pixel alone. Here the material controls the brightness swing. The default tint uses a sine wave. A custom function receives red, green, blue, fractional phase and material, then returns three byte values.

Each source colour and material pair gets a sixteen-entry bank. Six substeps provide 96 positions by swapping small precomputed tables. Choose integer material numbers from 0 to 255, at most 256 distinct pairs per patch. Rectangles must be disjoint and select at least one pixel. Periods divide the 384-tick loop. At twelve ticks per second it lasts 32 seconds. Keep transient sprites inside a refreshed rectangle or restore their original background before drawing. The optional last patch argument forces a refresh. The integer source-over helper in palette.js blends into an opaque destination.

The demo uses `drift` to sample moving water after palette cycling. Give it a full-width patch rectangle, a selector returning a trajectory key or null, and a function returning integer source offsets for a key and tick. Apply it to the image returned by the patch before drawing sprites. Run `node assurance/paths.cjs` to check adjacent motion.

To replace pre-painted light under a moving layer, return `[phase, material, 0]` and define the replacement colour using only phase and material. This shares one bank across all the source colours of that material. Without the third value each source colour keeps its own bank.

The score is trusted application code. Keep the scene scripts in the build. Do not accept scripts from visitors. This JavaScript demo uses a fixed score. To edit layers and clocks interactively, use the [Studio scene editor](experiments/living/).

## Build and inspect a painting

Run `nix run .#review` to compile the native players, compare all 384 frames and produce contact sheets, a motion map and a JSON report. See the [review guide](assurance/Review.md) and [product and research priorities](DIRECTION.md).

## Reproduce the checks

Use Node 24, npm and Chromium. Set CHROME to an installed executable or install the Playwright browser.

```sh
npm ci
npx playwright install chromium
npm test
nix flake check
out=$(nix build --no-link --print-out-paths .#reference)
node native/verify.cjs "$out/bin/phasepaint"
```

The tests exercise the scheduler, invalid layouts, guard words and all phase pairs. The browser comparison checks every pixel at each tick plus the wrap. The native comparison streams the same loop and independently simulates dirty texture writes. Append `--inject-fault` to the native command or run `node assurance/browser.cjs --inject-fault` to see a one-pixel error caught at tick 1. Both tests share the scene's artistic decisions.

The [Dafny model](assurance/Palette.md) proves bank isolation and untouched pixels under its preconditions. Its connection to the compiled implementations is tested. It gives no guarantee about compiler correctness, display hardware or the artistic choice of masks.

To rebuild the included Wasm modules run `sh engine/build.sh` with Blood 0.0.25, Clang and wasm-ld 21.1.8 and Rust 1.100.1 with the wasm32-unknown-unknown target. Rerun the tests after a compiler change.

## Licence

The project code and demo are available under the [MIT licence](LICENSE). The Blood runtime notice is in [BLOOD-LICENSE.txt](BLOOD-LICENSE.txt). The demo painting was generated from the included text brief.
