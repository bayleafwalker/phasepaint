# A painting in one HTML file

[Set up Studio](README.md) with Node 24 and `npm ci`. To make a self-contained player for [Night train](night-train.md), run this from the repository root.

```sh
node --input-type=module <<'JS'
import {writeFile} from 'node:fs/promises'
import {living} from './studio/agent/composition.mjs'
import {nightTrain} from './studio/agent/night-train.mjs'
import {player} from './studio/agent/player.mjs'
await writeFile('night-train.html', await player(living(nightTrain())))
JS
```

Open the file directly in a modern browser with JavaScript enabled. The file embeds the lowered Living v2 painting, the reader, Phaseblood WebAssembly and both software licenses. It uses no external fonts, scripts or services. For a selected Studio revision or proposal use `export` with `format: "player"` and save the decoded HTML. Keep the editable source or project bundle separately for future work. The player contains the resulting layers and masks. Studio history, uncompiled material relationships and credentials stay outside the file.

## Watch a visit

- **Play** or **Pause** controls the whole painting. Space also toggles motion when focus is on the painting. A reduced-motion preference starts playback paused. Hidden tabs hold time.
- **Reset** pauses at the start and releases all holds and offsets. Scrub a clock with its slider or enter a fraction and press Enter. These actions pause the painting. The stops include pose boundaries and event edges.
- Enter `5/12` on **train** and check **Hold train**. Play the snowfall while the approaching light stays on the tracks. Release the clock to continue from its held turn. The speed menu scales elapsed time for every unheld clock.
- Click a pixel to pause and inspect the visible layer and any covered layers in front-to-back order. With the canvas focused, use the arrows to move by one source pixel. Escape clears the selection. Change a clock while paused to see who owns the same pixel at a different phase.

## Timing and limits

The [Studio performance](performance.mjs) samples elapsed visible time at 144 Hz. It directs an eight-second train visit and a one-second snowfall cycle at Aava. Other paintings use the Living host drivers. The browser may skip samples. Active events describe the current sample only. Manual turns and holds last for this viewing session.

Export validates the serialized scene and the Living renderer's 16 million full-canvas mask sample budget. The browser prepares the same validated masks and uses the existing [Wasm layer compiler](../../experiments/living/lifeblood/painting.mjs). If WebAssembly is absent, the bake or span budget is exceeded, or a directed ratio needs a denominator beyond 32 bits, the [Living reference renderer](../../experiments/living/render.mjs) can draw those frames. The footer identifies the renderer. Large paintings may take longer to open or inspect. The viewer accepts signed fractions with up to 32 decimal digits per component and a positive denominator.

Run `node --test studio/agent/player.test.mjs` with Chromium available to Playwright or set `CHROME` to a browser executable. The test opens real files offline, checks the network request list, compares canvas RGBA to the reference at independent phases, and exercises playback, hold, invalid input and damaged files.
