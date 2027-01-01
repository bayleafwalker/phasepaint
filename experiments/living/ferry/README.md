# Last Ferry

A traveller waits on the landing. The double-ended ferry rolls in the swell,
holds against the moon road and heads back. All the marks are drawn in
[scene.mjs](scene.mjs) on a 160 × 80 grid. No external images are needed.

## Direct the painting

- Set `crossing` to 1/4 to hold the bow lamp at x=105. The `east-turn`
  event covers [1/4, 5/16), samples 288 through 359 at 144 Hz. Advance to
  3/4 to see the other end of the run. The crossing takes eight seconds
  round trip. Hull, passengers, plume and broken window reflections all
  use the same path. Edit that path once and regenerate to move them together.
- With the ferry held, scrub `current` to move the whitecaps and break up
  the reflected moon. The water repeats every 5/3 seconds. Edit the seeds
  of the six `moon-glints` layers to change the pattern.
- Scrub `wind` to move the traveller's scarf and the thin cloud across the
  moon over three seconds.

The editable scene has 51 layers and 309 total poses counting stills.
The source returns a fresh scene on every call. The portable program includes
the three timing choices in `ferryDrivers`.

## Rebuild and check

From this directory with Node 24 and the native Phasepaint Player on hand, set
`PLAYER` to the phasepaint executable. The intermediate file preserves
the exact profile and lets the compiler read to EOF.

```sh
export PLAYER
node --input-type=module -e '
  import {ferry,ferryDrivers} from "./scene.mjs"
  process.stdout.write(JSON.stringify({scene:ferry(),drivers:ferryDrivers}))
' > /tmp/last-ferry.json
"$PLAYER" --compile 144 < /tmp/last-ferry.json > /tmp/last-ferry.qfp.gz &&
  cp /tmp/last-ferry.qfp.gz last-ferry.qfp.gz
node --test --test-isolation=none scene.test.mjs
```

The tests track the lamp and its reflection through all 32 crossing poses
with still water, inject a frozen lamp and compare Wasm seeks with the
source renderer. With `PLAYER` set they also rebuild the pack byte for byte
and check a native frame and event at the eastern hold.
