---
name: phasepaint-motion
description: Animate an existing pixel painting, refine palette cycles and reflections, repair clipping or deformation, and check loop seams and renderer parity in Phasepaint.
---

# Refine motion from a fixed reference

Keep a reproducible baseline and a few protected samples. Look at the still at display size, then inspect the busiest crossing at the painted grid. Identify the owner of every visible edge there. Record a concrete defect or intended gesture before changing the score.

## Hand off a repair

Before proposing a fix, write a short observation that another artist or agent can verify:

```text
Observation: reflection separates from the lamp's vertical line
Where: water crop x=420..510, y=500..565
When: ticks 191..193 and the 384→0 wrap
Evidence: at tick 192 the bright endpoint is 6 painted pixels from the projected source
Protect: source position, water boundary, and the still image
Check: compare the same crop at both endpoints, the bad tick, and a direct seek to 192
```

Keep the visible symptom separate from its suspected cause and proposed change. If the symptom or region is uncertain, make a contact sheet or inspect the layer ownership first. Then choose one bounded intervention, state the expected visual change, and rerun the listed check plus a nearby invariant (for example, source alignment while reducing reflection drift). Record the result and any tradeoff so the next pass can continue from evidence instead of repeating diagnosis. For a small, obvious edit this can be a few lines in the review note; use a durable issue or scene note when work will cross sessions or agents.

Keep the acceptance case fixed while repairing. Save the original scene or pack, the exact failing ticks and crop, and the check that demonstrates the defect. Run that case before editing so the failure is reproducible. Prove the check can notice a mistake with a temporary negative control, then restore the authored state. After one bounded edit, rerun the same case and a protected invariant without changing the oracle to fit the result. If no executable check covers the visual symptom, preserve before-and-after crops from the same direct seeks, including the adjacent ticks or wrap where the defect appears, and name the artist judgment still needed. Report the changed files, check results, and any remaining failure so another agent can continue without reconstructing the baseline.

Name a recurring pattern only when it helps locate the first check: a detached tip at wrap points to endpoint poses and clock boundaries; a bright band stopping at an outline points to selector ownership; a mass flash points to neighbouring phase starts; a breathing rectangle points to mask bounds. These are starting hypotheses, not diagnoses. Confirm them against the image and the owning layer before changing the score.

## Choose movement by material

- Light and ripening travel through painted clusters. Trace path distance from each source, including individual tips or kernels, and offset the palette phase along that distance. Preview the direction on adjacent ticks. If a band stops at an outline, inspect its selector, bank identity and material boundary before widening the mask.
- Stalks, flags and hands need a joint. Move connected rigid parts together. Key the pull, hold, recoil and rest. Delay neighbouring clusters and taper near roots. Compare a rigid cutout, a few hand-authored poses and a light-only pass where a displacement field bends hard edges.
- For flame or steam, release packets from persistent sources. Reuse earlier launches higher up, vary rise and lifetime and leave cool gaps. Use the same emission to light nearby surfaces. Protect the hearth. Review a strip of consecutive frames for detached tips or a breathing rectangular mask.
- For a reflected light use its current world position and brightness, then project, shorten, interrupt and attenuate within the water mask. A separate ripple clock can break the image. Keep the source and reflection paired on seeks and wrap.
- Compose distant layers through foreground occluders. Clip a reflection to water. A sail in front of a city must keep its full height above the waterline. Keep window figures behind mullions. Use stable world or object seeds so panning never changes the cast.

### Control a crossing

For each interaction, name the frontmost owner at the painted grid and mark the first overlap, maximum overlap, last overlap, and the clear samples immediately before and after. Include the loop boundary when either clock wraps during the crossing. Seek directly to those ticks and compare the same crop with the authored layer order; if the host supports sequential playback, compare a sequential arrival at one overlap tick too. Keep one protected detail from each layer and the background in the crop, so fixing occlusion cannot silently erase the subject or repaint the plate. If the owner changes at the wrong sample, inspect clock phase and draw order before changing masks or adding engine logic.

Prove the check is sensitive with a temporary negative control: reverse the expected order at an overlap or freeze the moving layer, and confirm the comparison fails. Restore the authored order, rerun the same samples, and confirm the protected details still match. The existing independent-clock example in `experiments/living/lifeblood.test.mjs` compares native seeks against the scalar scene render at overlap and wrap samples, then rejects an unsupported clock combination; use it as a regression reference rather than rebuilding that compiler check. Run it from the checkout root with Node 24, Blood and `PLAYER` configured:

```sh
node --test --test-isolation=none experiments/living/lifeblood.test.mjs
```

### Keep joints and phase seams continuous

For a rigid gesture, name the pivot and the parts that must stay attached before
adding secondary motion. Author the root pull, hold, recoil and rest first; then
add child-joint motion and stagger nearby loose clusters. At each pose boundary,
including the last-to-first transition, inspect the joint landmarks and protected
contacts together. A smooth root path does not prove that a child joint or its
mask stays attached. The parented quarter-turn example in
`experiments/living/render.test.mjs` is a compact raster reference; the native
overlap cases in `experiments/living/native.test.mjs` cover draw order across
independent clocks. Check those instead of adding another transform or compiler
path.

For a palette cycle, review two different seams: the colour distance from the
last entry to the first, and the change in step size across that boundary. The
`seam` helper in `experiments/directions/bank.mjs` flags a large wrap jump
against the mean of the other entries; it does not certify even cadence. Inspect
the ordered strip through entries 14, 15, 0 and 1 (and the rendered frames on
both sides of the clock wrap). Compare each adjacent RGB delta with the local
steps, then inspect the same crop in motion. Keep a gentle local speed change if
it matches the material; otherwise repaint the return ramp or adjust the phase
spacing. For joint motion, a useful negative control is to shift one child
joint by a pose and confirm the protected landmark comparison fails. For the
colour seam, exaggerate the 15-to-0 step and confirm the seam review flags it,
then restore the authored bank and recheck cadence. Do not treat either check as a
substitute for the other.

### Review colour and value together

A phase offset selects different entries from the supplied palette; it does not
independently adjust their brightness. If the ramp changes in luminance, the
moving band changes in luminance too. Before using it for travelling light,
identify which entries are shadow, body colour and highlight, then inspect an
ordered palette strip and a short frame strip at the painted scale. Follow one
crest across adjacent ticks and the wrap. Confirm it stays in the intended light
family and does not dip through a shadow entry or flash when the phase rolls
over. If the material needs a moving highlight, author a palette row whose value
order supports that motion or split the highlight into its own controlled band.
Keep the underlying material value as a protected reference.

For reflected light, choose reflection colours against the actual water or
ground colours. A dedicated, hand-authored reflection ramp usually keeps the
source hue readable better than multiplying RGB channels by a fade factor.
Inspect the brightest reflected mark and its dimmer steps over both dark and
light parts of the surface; retain enough separation to read the reflection,
and keep its projected source and mask boundary protected. Treat any automated
fade as a candidate to review, not as a palette design rule.

Use the `seam` result as a prompt to inspect, not a perceptual verdict: its
distance is the largest channel difference in RGB. A large red-to-blue change
may be intentional, while a small RGB step can still disrupt the value pattern.
Look at the ordered strip through the wrap and the rendered crop in motion. Ask
whether the value sequence and the intended hue path both return cleanly; keep a
deliberate colour jump when it matches the material. The bank tests include a
synthetic large-wrap case that must be flagged and authored day palettes that
must not be flagged. A useful negative control is to exaggerate one wrap entry,
confirm the helper flags it, then restore the row and judge the actual rendered
seam by eye.

## Apply the right contract

In the [Phasepaint checkout](https://github.com/bayleafwalker/phasepaint), inspect `palette.js`, `scene.js` and the selected host before editing. The stock player uses non-overlapping half-open patch rectangles. Put multiple materials in one selector where they share bounds. A hit returns `[phase,material]`, a miss returns null. Budget at most 256 sixteen-entry banks per patch. Track unique source-colour and material pairs. Integer periods divide 384. Substeps run from 1 to 24.

Render from immutable paint at the requested tick. Refresh the underlying patch when a moving overlay can uncover it during a held palette step. Sample displacement from the newly coloured image. Native drift needs a full-width region. Place a signal and its echo after the surface displacement when they must stay aligned. For native export pair the browser blend with an ordered `ctx.blend` command using the same immutable sprite. Arbitrary canvas paint can escape the recorder. Check the actual binary.

For the procedural WebGL2 panorama, follow its own clock and shader contract. Reuse world-space functions for reflected geometry. Test at fit and at native detail, including tile overlaps, time wrap and moving cameras. Keep blocking GPU reads in tests or sparse diagnostics.

## Compare and carry forward

Compare synchronized crops at the same ticks. Inspect consecutive steps, a wider stride, wrap and nonsequential seeks. Pair a defect measure with a guard against erasing motion. For example, count abrupt changes in reflected light while tracking lit area and checking a moving source. Deliberately freeze, shift or clip the subject and confirm the test notices. Record the chosen approach and the visual tradeoff. Stop when further edits do not improve the identified defect without harming another constraint.

Use `nix run .#review` in the stock checkout for a native full-loop comparison, seek checks, a motion map and strips around the strongest edge, peak and wrap. Use `-- --crop X Y WIDTH HEIGHT` after the target to inspect the intended gesture. See `assurance/Review.md` for baseline comparisons.

For the stock checkout, run relevant checks from its root after installing dependencies.

```sh
node assurance/paths.cjs
npm test
node blood-native/pack.cjs --check
```

If a desired change makes a pack stale, regenerate with `node blood-native/pack.cjs` and verify again. Include the intended files in the Nix source before running `bash blood-native/check.sh`. See `blood-native/README.md` for contact sheets and the edge scanner. Browser parity cannot detect a mistake shared by all hosts. Report visual checks and tested limits separately.

Provide pause, respect reduced motion, suspend hidden work and keep noisy stress patterns opt-in and bounded. Review [W3C motion controls](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) and [flash thresholds](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) before shipping intense effects. Frame rate alone cannot establish flash safety.

For a custom pack run `nix run .#review -- --pack painting.qfp.gz`. Check the wrap and direct seeks. A null parity result means there was no independent reference. Use studio/README.md to compare an editable selection with connected colour regions before trusting a model mask.

## Move a silhouette one pixel without warping it

For foliage, grass and broken reflections, try paired edge stencils from [Mark Ferrari’s Q&A](https://www.effectgames.com/effect/article-Q_A_with_Mark_J_Ferrari.html). Use two temporary marker colours or two masks to distinguish sides. Keep the markers out of the shipped palette.

1. Trace the visible silhouette on the final grid. Reserve the core, contact points, foreground occluders and gaps between neighbouring shapes. At a crossing, sample the material actually visible behind the subject. Reject ambiguous spans instead of borrowing a colour across a boundary.
2. On each eligible row mark the first and last inside pixel and their immediate outside neighbours. For a rightward beat fill the left inside pixel from the local background and the right outside pixel from the local subject. Reverse both roles for the left beat. Give each side of the exchange the same phase and use the clean plate at rest. The two sides move together, so the row shifts one pixel while keeping its width. Pin short tips and narrow runs; the reference compiler only animates runs at least four pixels wide.
3. Offset groups by branch or reflection fragment. Carry the delay along the stem in small increments, and leave a brief neutral pose between directions. Lock reflected light to the source before applying this local motion. The reference compiler samples neighbour colours from the still plate: use it only over a static background. If the background moves or another subject can pass behind the edge, split or mask that span and author its visible background explicitly; this compiler has no layer-ID lookup at playback.
4. Inspect both extremes, the neutral pose and the wrap at 1×. Check every pair changes together, no pixel is owned twice, the protected core stays intact and both directions occur. Compare with the untouched still at viewing distance. A useful negative control is to freeze one member of a pair and verify that the pair check fails.

### Worked example: cove grass

Start with the opaque `demo.png` plate and a binary mask on the final pixel grid. White marks the moving subject; black leaves the background. The built-in cove mask is a reproducible example of grass and a broken reflection:

```sh
work=$(mktemp -d)
python3 experiments/longform/paint.py demo.png "$work/demo.qfp.gz" --cove \
  --ticks 96 156 372 913 43200 1036800
PP_PACK_DIR="$work" "$PLAYER" --check
PP_PACK_DIR="$work" "$PLAYER" --seek demo 0 > /dev/null
```

For a single clump or a different still, replace `--cove` with `--mask silhouette.png`; the still and opaque grayscale mask must both be 1720 × 720. Keep the mask off contacts and neighbouring shapes. The compiler skips narrow or crowded row runs, delays connected fragments by row groups, and samples each outside colour from the adjacent pixel in the still. Review the saved plate beside the neutral frame, then compare the left and right beats, the neutral interval and ticks around the 97-tick edge wrap. If the visible background changes, author an occlusion mask or choose another motion method rather than reusing a stale still colour.

To replay the shipped cove fixture and its independent native edge oracle, run `python3 experiments/longform/check.py "$PLAYER"` from the checkout root. It checks paired writes, duplicate ownership, protected interior pixels, the still plate and seeks across the edge period. Its `--inject` mode is a deliberate clock-control failure, not a stencil-specific negative check.

See `experiments/longform/paint.py` for the static-background example and `check.py` for native controls. The 384-pose stock score and a QFP pack with CLKS differ. For CLKS, sample each track around its own period boundary and jump ahead by hours. The entire painting can legitimately differ after tick 384.

## Choose a phase model by what moves

Inspect still, quarter-cycle and wrap views in the actual player. For a translating edge, compare 16, 96 and 384 starting positions before increasing the curve count. Compare the packed bytes as well as error. The optional shared-ramp layout can be larger when grouped addresses compress poorly. For mixed motion, try a larger curve budget and check the temporal residual separately.

For distant water or cloud interiors, use the [phase studies](../../experiments/directions/) to test a directional band on an eroded mask. Compare the best shifted correlation against zero and verify a stationary control. A shimmer can score as travel with a fixed contour. Use authored poses or displacement for breaking waves, articulated people and silhouettes crossing other materials. Inspect whole composition and close views for repeated figures, uniform canopy spacing and contact shadows. Check the same light in the water and sky.

For a periodic palette-only pack establish final ownership before summing per-track changes. Inspect the predicted worst transition with the native player. Keep chance-driven details out of exact periodic claims. For a normal-lit painting, review the predicted normal map before baking. Treat emissive surfaces, water and painted highlights separately.

## Design a gradient that moves

Use these six checks when painting a cycle. The time cues refer to the supplied
notes on Mark Ferrari’s 2016 GDC talk.

1. At a fixed turn rate, speed is inversely proportional to phase change per pixel. A longer spatial gradient travels farther per turn (51:59). Mark two landmarks and time a crest between them before retiming a whole clock.
2. Paint the return from the last colour into the first (53:16). Inspect a strip across the seam. `seam` in `experiments/directions/bank.mjs` flags unusually large RGB jumps for review.
3. Stagger the starting phases of neighbouring cells along the flow (58:32). Watch a wide view for a mass flash and a close crop for checkerboard texture.
4. Across adjacent materials, reuse a phase map and match gradient length and direction (55:04). Give each material a separate colour row so a crest crosses a shadow without losing its place.
5. Stencil one or two pixels on opposing leaf or reflection edges (56:25, 65:32). Match half the moving band to the core and half to the local surround. Pair the expanding side with a receding side and offset neighbouring clusters.
6. Vary range lengths and clocks in fire (66:46). Share a source between flame, reflected light and sparks. Check the silhouette at the slow and fast wraps.

For a changing sky, blend the day keys before cycling each row. Split matching
inks by light arrival only where their later histories diverge. Compare a
noon crop and a whole day against full-history grouping. Inspect ordered
phase rounding on smooth ramps and keep hard edges protected. For held
poses supply exact named ratios to the scene lab, test each pose boundary
independently, then check transitions at the actual delivery rate. Record
signed speed error when exporting integer periods.

## Test independent drivers

On a Node 24 Phasepaint checkout with npm dependencies, inspect an existing Living project with phasepaint_inspect or use the CLI. For the station example named night, freeze snow and seek the train.

```sh
node studio/agent/cli.mjs inspect '{"project":"night","phases":{"weather":[1,8],"train":[4,8]},"pixel":[28,37]}'
node studio/agent/cli.mjs review '{"project":"night","target":"headlamp"}'
```

Inspect the occluders and active events. A heatmap shows variation from phase zero. A diff compares revisions. Use the latter to test unintended movement after a repair. See studio/agent/README.md for the edit and review calls.

When recovering a moving mark from aligned motion and clean plates, check `studio/agent/fitting/README.md`. A synchronized clip can fit two clocks equally well. Ask for the distinguishing phase vector before committing a driver. For a returning highlight, use the pixel and light intervention in `studio/agent/lights.md`. Render specific independent poses with `moments` in a loop or sheet. The loop's `delay` is milliseconds per frame.

For exact PNG frames use `generate` recipe `translation` on a clean painting. Supply known slots and complete phase vectors. A selection in the first frame supports several inks moving as one. If `next` is returned, obtain that view and append it to the earlier observations. A failed match needs diagnosis before staging. See `studio/agent/inputs.md` for the skiff and its 87 held-out views.
