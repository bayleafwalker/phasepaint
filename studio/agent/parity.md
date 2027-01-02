# Verify playback at review witnesses

A painting can look correct under the default clocks and change when the host
holds one. Take the named phase vectors selected by a review and compare each
one with Phaseblood. The SDK runs in Node 24 or a browser on a secure origin.
The verifier needs the checked-in WebAssembly module and no child process.

Run from the repository root with the [agent dependencies](README.md).

```sh
node --input-type=module <<'JS'
import {example, review} from './studio/agent/painting.mjs'
import {verifyPlayback} from './studio/agent/parity.mjs'

const original = example()
const repaired = structuredClone(original)
repaired.layers.find(l => l.id === 'lamp').clock = 'watch'
const {observations} = review(original, {candidates:[repaired], target:'lamp', budget:2})
const vectors = observations.map(o => o.phases)
if (!vectors.length) throw Error('Review found no distinguishing observation')
for (const scene of [original, repaired]) {
  const report = await verifyPlayback(scene, vectors)
  console.log(JSON.stringify(report))
  if (!report.ok) process.exitCode = 1
}
JS
```

Each report lists the source layer IDs in pose order. A witness carries its
exact phases, actual poses, active event IDs, SHA-256 of the rendered RGBA
bytes and any disagreement. The verifier compares every channel directly.
On failure, inspect the first changed pixel and the expected pose or event
arrays under `mismatch`. The two harbour variants can both pass playback
verification while disagreeing visually. Use the brief to choose the right
clock.

## Scope of the evidence

- The [Living compiler](../../experiments/living/lifeblood/painting.mjs)
  bakes each layer with JavaScript and uses the Phaseblood Wasm span painter.
  The scalar reference shares the source mask preparation. Timing uses
  [openTimeline](../../experiments/living/lifeblood/program.mjs) with an
  LFB1 index containing the authored clocks, pose counts and event windows.
  Its paint runs are empty because the compiler already owns the pixels.
  Poses include occluded layers. Events describe membership at each instant.
- Supply 1–16 phase objects. Every clock, even an unused one, requires an
  unsigned 32-bit integer pair with `0 <= numerator < denominator`. Event
  endpoints must also fit u32. Use a nonempty Living v2 painting up to
  4,096 pixels on an edge and 4,194,304 in all. The compiler allows 64 million pixels summed over
  all layer poses and up to four million spans. Masked poses and static masks
  use the area of each crop. Other layers use the whole canvas. Scalar
  comparisons allow 16 million full-canvas layer pixels per observation
  and 64 million for all observations. Invalid or over-budget inputs
  throw. A rendering disagreement returns `ok: false`.
- The check covers the selected turns. It makes no claim about other phases,
  frame pacing, or the separately exported LF01 diagnostic pack.

## Repeat the independent checks

```sh
node --test studio/agent/parity.test.mjs
```

Set `CHROME` to an installed Chromium executable or use Playwright's browser.
The browser test serves the local modules in memory. Set `PLAYER` to the
[native Phasepaint executable](../../blood-native/life/) to include an
independent Blood compilation of the station, all 48 train and weather combinations at [Aava](night-train.md) and 96 boat and current combinations in [The Last Reach](rehearsal/). Chromium checks 16 additional vectors per detailed painting and the [offline player test](player.test.mjs) visits every Last Reach cell. This test compares the native
player's actual pixels and event IDs with the scalar renderer. It reads pose
indices from the native compiler's LFB1 bytes through the Wasm timeline.
The deliberately damaged witness test checks that a changed alpha channel,
a hidden pose and an incorrect event are all reported.
