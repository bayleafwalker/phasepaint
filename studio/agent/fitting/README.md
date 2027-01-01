# Recover one independently moving light

Use the [shared PNG workflow](../inputs.md) for projects and proposals. It can also recover multiple inks from one marked frame. The lantern experiment below uses only unmarked RGB pairs.

A lantern moves over rippling water. Both clocks advance together during ordinary playback. Can a reviewer tell whether the lantern follows the water or its own signal?

Run the [experiment](experiment.mjs) and [tests](translation.test.mjs) from the repository root with Node 24 and Studio dependencies.

```sh
node studio/agent/fitting/experiment.mjs
node --test studio/agent/fitting/translation.test.mjs
```

The fitter gets only aligned RGB observations, clean plates at the same moments, the clock names, the expected number of equal-duration poses and the canvas dimensions. It sees no source layers, ownership maps, masks or offsets. Each of the eight synchronized observations fits **both** clocks. The fitter abstains and requests a single intervention. Advance `eddy` to ⅛ and hold `signal` at zero. The water moves and the light stays put. This identifies `signal` within the assumed model.

| Prediction | Observed RGB mismatches | Held-out RGB mismatches | Off-axis leaks |
| --- | ---: | ---: | ---: |
| Counterfactual choice of water after synchronized playback | 0/8 | 54/56 | 42/48 |
| Same wrong choice after the intervention | 1/9 | 53/55 | 41/47 |
| Recovered signal binding | 0/9 | 0/55 | 0/47 |

A mismatch is any differing RGB byte in a whole 32 × 20 frame. A leak means that stepping water by ⅛ with the signal held changes the light's footprint. We compare predicted frames to their corresponding clean plates and count only cyclic adjacent pairs with **both** endpoints held out. The control explicitly forces the wrong binding. The fitter never returns a guessed driver.

The fitted Living pose layer, including its binary mask and eight offsets, is 194 bytes of JSON. Input RGB arrays for nine observations and nine plates total 34,560 bytes. The base painting, phase metadata and player are outside those counts. The measurement describes one exact synthetic reconstruction, with no neural model or claim about video compression.

## Use the SDK

```js
import {fitTranslation} from './studio/agent/fitting/translation.mjs'
import {capture,settings,vector} from './studio/agent/fitting/experiment.mjs'

const observations = Array.from({length:8}, (_,i) => capture(vector(i,i)))
const first = fitTranslation({...settings, observations})
if (first.next) observations.push(capture(first.next))
const result = fitTranslation({...settings, observations})
if (result.status === 'fit') console.log(result.layer)
```

Replace the example imports with your own inputs. The pure [fitTranslation](translation.mjs) function accepts

- `id`, a new layer ID, and integer `width` and `height` in Living v2 bounds.
- `clocks`, one to eight distinct clock names, and `slots`, a known count of 2–384 uniformly spaced holds per turn.
- `observations`, 1–768 records totalling at most 16 million observed pixels. Each record contains `phases` mapping every clock to an exact `[numerator,denominator]` in [0,1), plus `rgb` and `background`, tightly packed row-major RGB8 Uint8Arrays. The clean plate must show the same scene without the light at exactly those phases.

A successful fit includes `operations` for a Studio edit with `mode: "structure"`. This adds the layer on top of a matching base painting. Stage and compare it before acceptance. The test reopens the accepted layer through a Studio bundle and proposes a new colour without changing the coverage or motion.

## Assumptions and failure cases

The [Loop desk](../../../experiments/signals/README.md) studies fitting colour traces from timed footage. This smaller inverse problem uses a changing background plate and exact named phases. Subtraction identifies an opaque single-colour footprint. Its cropped binary mask must match under integer translation at every sample. For each driver, a pose slot must always give the same origin. Slot zero anchors the original rectangle. Other slots give relative integer offsets.

- `ambiguous` means several drivers explain a moving stencil. `next` changes one axis between measured positions. An additional observation may still leave other drivers tied.
- `incomplete` requests an unseen slot. An alternative driver with missing slots remains plausible. No missing positions are interpolated.
- `unsupported` explains absent contrast, static paint, colour collisions, changing mask or colour, or a contradiction with every single driver. Malformed arrays, dimensions or phases throw.
- The method cannot infer hidden geometry, distinguish multiple objects that always translate together or rule out an unseen interaction. It conservatively declines any plate containing the light colour, even outside the apparent footprint. Antialiasing, shadows, lossy footage, changing illumination and clipped motion generally violate its assumptions. The clean plate and pose count are supplied constraints.
