# Predicting linked motion

Can a few known connections improve short forecasts of a mostly static portrait?
Here a moving head drives two three-link pendants. The simulator uses damped
springs and an unobserved sinusoidal drive. A simple renderer draws a soft
head, two eyes and six beads on a 64 × 64 grayscale canvas.

Run from this directory with Python and CPU PyTorch (tested with 2.8.0).
Everything runs in memory. There are no downloads or saved weights.

```sh
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python -B -m unittest -v
python -B predict.py
```

The predictor receives two exact sets of landmark offsets from rest.
A shared network estimates the correction to constant velocity at each node.
It sees position, velocity, a head flag, relative displacement
of the parent and the summed relative displacements of the children.
The independent control trains with both neighbor inputs zeroed, using the
same initialization and minibatches. A 20-parameter linear control fits
the same graph features by least squares. The width-6 compact graph has 74
parameters, compared with 290 for the width-24 graph; both are trained from
scratch on the generated trajectories below.

Training uses all adjacent triples from 512 trajectories (seed 1). Each method
feeds back its own predictions without correction during evaluation.

## Held-out generated evaluation

Training uses 512 trajectories from seed 1. Evaluation uses four disjoint
cohorts of 128 trajectories each, from seeds 2–5, and begins at frames 8 and 9.
Each cell gives cohort-mean Euclidean landmark error in pixels and mean absolute
image error over all pixels on a 0–1 scale, each as mean (population SD). Lower
is better. These are repeated held-out samples from the simulator's same rig
and dynamics distribution, not evidence of cross-rig generalization.

| Method | 1 step | 4 steps | 12 steps |
| --- | --- | --- | --- |
| Hold last frame | 0.8490 (0.0123) / 0.010667 (0.000101) | 3.0387 (0.0390) / 0.029550 (0.000116) | 3.6882 (0.0993) / 0.048273 (0.001232) |
| Constant velocity | 0.5114 (0.0084) / 0.005893 (0.000091) | 3.9699 (0.0163) / 0.030173 (0.000438) | 10.5332 (0.1190) / 0.063858 (0.001106) |
| Independent network | 0.3897 (0.0085) / 0.004659 (0.000099) | 2.3189 (0.0105) / 0.024411 (0.000201) | 4.0097 (0.0362) / 0.045245 (0.000715) |
| Linear graph | 0.0407 (0.0003) / 0.001205 (0.000015) | 0.2609 (0.0054) / 0.008515 (0.000155) | 2.4763 (0.0579) / 0.039122 (0.000804) |
| Compact independent (width 6) | 0.3880 (0.0074) / 0.004652 (0.000088) | 2.3300 (0.0105) / 0.024693 (0.000227) | 4.1364 (0.0415) / 0.046559 (0.000670) |
| Compact graph (width 6) | 0.0307 (0.0005) / 0.000821 (0.000026) | 0.2041 (0.0078) / 0.006275 (0.000213) | 2.0713 (0.0336) / 0.035708 (0.000383) |
| Graph network | 0.0299 (0.0004) / 0.000768 (0.000027) | 0.1947 (0.0078) / 0.005891 (0.000239) | 1.9442 (0.0575) / 0.033591 (0.000633) |

Across all four held-out cohorts, the graph network improves on the linear
graph at every measured horizon. Most of the short-range gain is already
available from the linear graph. By step 12 even the graph network misses by
about two pixels, more than the 1.6-pixel standard deviation of each bead.
Background pixels dilute image error. The independent network falls behind
holding still on landmark error at that horizon, and constant velocity is much
worse than holding still there. These are useful negative controls against
assuming either learned motion or extrapolation always helps.

The compact graph also beats the linear graph at all three horizons while
using 74 float32 parameters (296 parameter bytes), 74.5% fewer than the 290
parameters (1,160 bytes) of the width-24 graph. Its mean landmark error is
about 3% higher at step 1 and 6.5% higher at step 12. At the same compact
width, removing graph features raises 12-step error to 4.1364 pixels, worse
than holding the last frame at 3.6882. The script asserts the
compact-versus-linear result and retains the deliberately weak hold-last,
velocity and independent-network controls. Parameter bytes exclude runtime
and container overhead; inference speed is not measured here.

This is a favorable synthetic test. The supplied connections match the
simulator and all trajectories share the same rig and dynamics. Only the
motion update is learned. Tracking, grouping, appearance, occlusion,
generalization to other rigs and runtime savings remain untested.

## Repair hidden pins in the joint editor

The [repair tool](repair.mjs) fills missing landmarks in an original [joint project](../living/rig/). Run from this directory with Node 24, Python and CPU PyTorch. The examples below use a fresh destination. Setting `PLAYER` enables native compilation and verification.

```sh
export PY=python3
export PLAYER="$(nix build ../..#blood --no-link --print-out-paths)/bin/phasepaint"
work=$(mktemp -d)
node repair.mjs --dusk willow lamp --slip "$work/bell"
"$PY" -m unittest -v
```

Open `repaired.rig.json` in the joint editor. Inspect pose five of the lamp and its reflection. The original demonstration has a deliberate [3,3] slip on that key. The command hides it and estimates its position from the neighbouring poses. All methods restored [0,0] in parent coordinates. The original project stays intact. The optional native Blood check compares the repaired scene with the reference at every pose and the loop seam, holding other clocks at zero. The test matched all 13 inputs. `demo.qfp.gz` is the resulting LFB1 program.

For a new rig, export its project and the selected joint's numeric track. In the track array replace unobserved canvas pins with `null`, leaving one entry for every pose. Supply exact integer coordinates, keep at least one observation and leave at most 12 consecutive gaps including across wrap. Use a source joint, since the editor regenerates linked reflections and shadows. For example, with a bough selected in a saved project:

```sh
node repair.mjs my.rig.json willow bough observed.json "$work/repair"
```

For a visual comparison, open **Review pins** in the [joint editor](../living/rig/#review-proposed-repairs) and load `review.json` against the original or repaired project. The editor displays alternatives ranked by pose disagreement, regenerates linked layers and stages chosen pins as one undoable correction. The report binds both revisions and includes an integrity checksum. Regenerate older unbound reports.

Alternatively paste the returned `points.json` array into the numeric track field and preview at full weight, or reopen the complete new project. Compare against `review.json`, which lists zero-based repaired indices and RMS error in pixels. The automatic choice hides other fully observed windows with the same width as the longest gap, reducing width if needed. With no suitable window it defaults to interpolation and reports null scores. Ties favour interpolation. To choose another suggestion, append `hold`, `interpolate`, `hermite`, `harmonic`, `linearGraph`, `compact` or `graph` to the command using a fresh destination. Check the motion and reveal manually. A proposal outside the rig's canvas fails validation.

The predictor uses offsets from the moving socket before the selected joint's own turn. Original turns and observed canvas pins survive. The harmonic method fits a constant and one sine/cosine pair to the visible loop. It falls back to local interpolation with fewer than four observations or a poorly conditioned fit. The graph methods train only on the synthetic trajectories above and predict forwards and backwards from the two gap edges. In this coordinate frame the parent is fixed at zero. Child reactions are unknown and set to zero. This projection tests whether the simulator fits a different kind of motion. No network weights ship with the painting.

### Held-out movement on Evening Bell

The example also hides every cyclic window of one through four poses in the hand-authored bough path. Each cell gives RMS position error after integer rounding over all 12 window starts. The source path never enters the training tensors. These are simulated missing observations on one artwork.

| Method | One pose | Two | Three | Four |
| --- | ---: | ---: | ---: | ---: |
| Hold | 0.816 | 1.155 | 1.414 | 1.633 |
| Interpolate | 0 | 0.707 | 0.816 | 0.866 |
| Hermite | 0 | 0.577 | 0.882 | 0.957 |
| Harmonic | 0.577 | 0.707 | 0.745 | 0.500 |
| Linear graph | 0 | 0.577 | 1.202 | 1.225 |
| Compact graph | 0 | 0.577 | 1.202 | 1.414 |
| Graph | 0.577 | 0.577 | 1.269 | 1.581 |

The graph models' simulator advantage did not transfer to longer gaps on this bough. A single harmonic captured the longer swing better. Linear interpolation recovered every isolated pin. This comparison does not address automatic tracking, hidden rotation, actual camera occlusion or other artists' rigs.

## Transfer beyond the willow

Run `node check_transfer.mjs` with `PY` and `PLAYER` set as above. The test removes offsets from selected keys before repair. It retains quarter turns because those are authored inputs. It compares all observed pins and pixels, checks live links, and verifies Blood against the repaired source at every pose plus wrap.

The transfer set includes the original North Mole signal, its moving beam converted to a rig, and a new three-link gauge with a moving base, a turning elbow, a rotating sliding tip and a mirrored copy. Pose numbers in this table start at one as in the editor.

| Hidden detail | Poses concealed | Automatic choice | Pin RMS px | Changed pixels across loop | Peak spread px |
| --- | --- | --- | ---: | ---: | ---: |
| Signal arm | 6, 1 | Interpolate | 0 | 0 | 0 |
| Beam | 10, 1, 2 | Harmonic | 1 | 16 | 4 |
| Gauge tip | 12, 1, 2 | Harmonic | 0.577 | 4 | 2 |
| Gauge tip | 4–7 | Harmonic | 0 | 0 | 2 |

All 44 native phase queries reproduced the repaired sources. Two repairs still differed from the original artist keys. Check `review.json` under `inspect` for the hidden pins ordered by disagreement among methods. Each row has a one-based editor pose, every proposed canvas point, and the maximum distance between any pair of proposals. Large spread suggests a place to look. It does not estimate probability or guarantee an error. For example, the last two rows have the same maximum disagreement and different actual errors. Automatic choices reflect cross-validation on the supplied path and may vary with numerical libraries.

## Transfer of correction preferences

The [joint editor](../living/rig/#reuse-a-local-correction) can explicitly import local correction decisions. Each accepted position supplies a score for every method, equal to squared distance from the chosen point divided by squared proposal spread and rounded to thousandths. Equal positions get the same score. A zero-spread decision contributes nothing.

The ranker compares like joint roles (root or child) and circular gap lengths (one, two, three or more). Within a role and length, each imported rig contributes the mean of its scores. Each rig therefore has equal weight regardless of how many choices it contains. The current report's held-out squared error divided by the current squared spread and capped at one adds one local vote where available. Lower total loss ranks first. No evidence leaves the original choice first. Reordering does not change the underlying report, the selected method or the applied project.

To reduce feedback, the importer refuses repeated scene IDs and repeated rig fingerprints within the set or against the target. Structural fingerprints use pivots, parent indices, local part masks and attachments, ignoring IDs, colours and paths. This can exclude genuinely separate paintings with identical rigs. A renamed project with changed geometry can evade the comparison. Neither checksums nor fingerprints authenticate independent authorship. Choose unrelated projects deliberately.

Run `node check_choices.mjs` from this directory. Set `PLAYER` to a Phasepaint Player build with `--phase-stream` for the native check. The evaluation uses eight original 16-pose synthetic rigs, half with quarter-turn parents. Each loses one pose, two consecutive poses and four poses crossing the seam in separate trials. The estimator receives visible observations only. An idealised reviewer on other rigs chooses the proposal nearest the concealed truth. The target rig contributes no corrections to its ranking, even from its other trials. No artist decisions, private imagery or real trajectories enter this evaluation.

| First suggestion | RMS position error across 56 hidden pins | Improved vs original | Worsened vs original |
| --- | ---: | ---: | ---: |
| Predictor's own held-out selection | 0.954 px | — | — |
| Local correction ranking | 1.217 px | 5 | 20 |
| Local preference only among equal validation scores | 1.018 px | 0 | 3 |

The tie comparison was added after observing the poorer first result and uses the same data. The local score did not generalise reliably across these rigs. The editor therefore keeps it as an explicit comparison. The native test compiled all 24 revisions using the first local suggestion and matched the reference at all 408 pose inputs including wraps. Exact playback verifies rendering of the chosen edits. It does not establish that the estimates reconstruct the original movement.

## Selective transfer on unseen rigs

**Keep the predictor’s own selection.** On two further sets of unseen rigs, neither smoother motion nor better agreement reliably identified the corrections worth transferring. The closest comparison improved four positions but lost more squared distance on two others. The editor and ordinary repair command retain their original selection.

To examine the difference on a local project, use a repaired project with its matching review and one to 32 correction files from other rigs. Run from this directory. Choose fresh output folders. Both commands keep the input project untouched.

```sh
node selective.mjs repaired.rig.json review.json compare other-pin-choices.json
PY=python3 node selective.mjs --matched repaired.rig.json review.json nearby other-pin-choices.json
```

Open `suggestion.rig.json` in Joint review and inspect `comparison.json` beside it. Each row describes a complete gap in playback order, wrapping through pose one if needed. The selected methods use the order in `poses`. The output is an editable alternative. Review it against the original repaired project before keeping the change. The normal command uses only Node. The matched command runs CPU PyTorch locally and checks that every recomputed proposal agrees with the supplied review. It masks the filled offsets again before invoking the predictor. The same source and donor checks as Joint review apply, with the extra requirement that the target be the repaired revision containing the observed pins.

### Decision rules

- **Unrestricted** uses the first imported suggestion at each position, following the original rig-balanced voting rule above.
- **Motion** measures RMS second differences in the parent frame through a whole gap and its two joins, using the adjacent visible keys where available. **Disagreement** measures RMS distance to all seven proposals. The three graph models together have one analytic method's weight. The combined comparison requires neither feature to worsen and their mean reduction to exceed any increase in held-out RMS. The single-feature comparisons apply this rule to just one measure. These are heuristic comparisons across different physical quantities.
- **Matched** is a separate rule developed after the 24-key results. It finds three equally long validation gaps on the visible part of the target rig nearest in endpoint displacement per step and RMS proposal spread. Transfer requires improvement on at least two of those windows and no regression on any. Fewer than three windows keeps the incumbent. No true hidden positions enter prediction or scoring of the alternatives until the evaluation step.

### Independent synthetic evaluation

Each cohort contains 64 fresh rigs with distinct part masks. There are 16 each for an ellipse, a twice-per-turn pendulum, a stepped latch and a multi-frequency drift. Half have a quarter-turn parent. Each rig loses one, two and four consecutive keys in separate repairs. Some gaps cross the loop boundary. The eight earlier 16-pose rigs supplied the only synthetic correction decisions, grouped by role and gap length. Neither cohort supplied corrections. The second cohort used a fresh seed and a different pose count but the same four motion families. Within each cohort, 448 pins come from 64 rigs and are correlated.

| Selection | 24 keys · RMS px | Better / worse pins | 20 keys · RMS px | Better / worse pins |
| --- | ---: | ---: | ---: | ---: |
| Predictor | 1.0554 | — | 1.2055 | — |
| Unrestricted | 1.4985 | 51 / 176 | 1.7048 | 44 / 193 |
| Motion | 1.1990 | 17 / 36 | 1.3338 | 15 / 43 |
| Disagreement | 1.2419 | 23 / 51 | 1.3847 | 13 / 58 |
| Both | 1.1952 | 15 / 35 | 1.3321 | 13 / 47 |
| Matched | — | — | 1.2073 | 4 / 2 |

On the 24-key cohort the combined rule accepted gaps covering 64 positions. The latch accounted for 89 of its 141 extra squared pixels of error. A smoother join can erase an intended hold. On the 20-key cohort the matched rule accepted gaps covering 14 positions. Its two regressions were both in the drift family. The baseline had 651 squared pixels of error and matched transfer had 653. These are synthetic reconstructions with idealised donor choices. The measurements do not establish a perceptual preference or generalisation to artists.

```sh
export PY=python3
node --test selective.test.mjs
node check_choices.mjs
node check_selective.mjs
node check_selective.mjs --matched
```

Set `PLAYER` to a native Blood executable for full-frame comparison. Each held-out study runs 192 repairs and prints JSON with splits by role, family, seam and gap length. Tests replace hidden offsets with placeholders to catch accidental reliance on the filled positions. The native player matched the reference for all 4,800 inputs of the combined rule on 24 keys and 4,032 inputs of the matched rule on 20 keys, including one wrap per repair. These checks cover playback of selected positions, independently of estimation accuracy. Numerical libraries can affect tied proposals.

## Which pin should I add?

Open **pin-guide.html** from a repair folder. It recommends a one-based pose where competing estimates change the finished painting. The initial pink marks show the pixels that differ between the displayed alternatives. Switch between the two buttons to see each frame unmarked. Click the **observed** joint location or type its integer canvas coordinates. Use an independent observation if you have one. Neither proposal is known to be correct.

Try the original Evening Bell painting with four consecutive bough positions hidden. This requires Node 24, Python and CPU PyTorch. The guide runs offline, with the two preview frames and sparse observations embedded in the file. Keep generated files with your local project.

```sh
export PY=python3
work=$(mktemp -d)
node repair.mjs --dusk willow bough --arc "$work/bell"
echo "$work/bell/pin-guide.html"
```

Choose **Save observations**. The downloaded array adds one pin, preserves the other observations and leaves every other missing entry `null`. For example, after saving to your Downloads folder, run the following command using the same shell.

```sh
node repair.mjs --continue "$work/bell" \
  "$HOME/Downloads/evening-bell-willow-bough-observed.json" "$work/revised"
```

Open the newest guide after each repair. **Visible change** jumps to the highest-scoring pose. **Largest pin spread** finds the widest disagreement in joint positions, even behind another object. If every method agrees, **Middle of longest gap** offers an independent check. **Open poses** lets you choose any remaining gap. Switching poses keeps your draft coordinates in this page until you close it. Only the displayed pose enters the download.

For further observations continue from the latest folder. For example, after downloading the next two observations separately, use these commands in turn.

```sh
node repair.mjs --continue "$work/revised" \
  "$HOME/Downloads/evening-bell-willow-bough-observed-2.json" "$work/two"
# Inspect the new guide and download the third observation before continuing.
node repair.mjs --continue "$work/two" \
  "$HOME/Downloads/evening-bell-willow-bough-observed-3.json" "$work/three"
```

Each continuation checks the previous review checksum and repaired rig, rejects changes to prior observations and requires exactly one new measurement. It predicts the remaining positions again with automatic method selection. The new review records the added poses in order and the preceding review checksum. Earlier folders remain available if a measurement needs changing. Use the original repair command with revised observations to start a different history.

When the last pin is known, **Save complete track** produces the final array. Paste it into the joint editor or use `--continue` once more to rebuild the linked rig from observations alone. The finished folder has `completed.json` in place of another review. The optional native check still runs.

A guide with no visible disagreement still allows independent observations. It shows a single reference image for each such pose. Additional preview images share an 8 MiB raw pixel allowance beyond the leading comparison. Numeric entry remains available for omitted previews. A skipped analysis due to the overall work budget emits `pin-guide.json` but no HTML. Agreement can hide a shared mistake. Inspect the motion at turns and joins.

### How the recommendation works

At each missing pose, the [guide](pin-guide.mjs) groups identical canvas points. It repositions the joint and regenerates linked layers, including shadows and reflections. A candidate that fails project validation is excluded and recorded. The score counts pixels where two candidate RGBA images differ **after compositing**. A fully obscured branch can still matter if its reflection is visible.

Each method starts with weight `1 / (1 + heldOutRMS²)`, using one for missing validation. The three graph models divide their weights by three because they share a simulator. Sum weights for identical points and normalise over valid alternatives. Each distinct pair contributes twice the product of those weights times its differing pixel count. These weights are heuristic. The guide shows the largest contributing pair at the highest-scoring pose. Ties favour the earlier pose. It never silently changes the chosen repair method.

The joint clock is sampled at the beginning of each tested pose. Other clocks, when present, are sampled together at quarter turns. Scores average over those four views. Other combinations can expose different pixels. Analysis skips work over 128 million candidate layer pixels summed across the sampled frames. The budget limits this optional analysis, with ordinary repair and review still available. Brightness, contrast, artistic intent and how easy a pin is to observe remain outside the score.

### What one additional observation changed

[The fixed comparison](check_guide.mjs) uses 48 new 18-key synthetic rigs. Half have a rotating parent. Each loses five consecutive positions, including wraparound cases. An opaque moving pier crosses the joint for two positions in that gap. After each strategy chooses a pose, the harness reveals that exact hidden pin, refits the remaining positions and compares all five against the concealed original. The uncovered control removes the pier **only during selection**. Each strategy after the first asked for 48 pins.

| Choice | Requests during crossing | Wrong pins | Visibly wrong poses | Differing pixels | RMS px | Missed reversals / 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| No new pin | 0 | 166 | 92 | 1,734 | 1.869 | 10 |
| Middle of gap | 29 | 115 | 72 | 1,054 | 1.049 | 8 |
| Largest proposal spread | 17 | 119 | 65 | 1,002 | 1.228 | 6 |
| Guide with pier removed | 22 | 110 | 65 | 1,073 | 1.321 | 8 |
| Guide after compositing | 0 | 120 | 52 | 760 | 1.321 | 8 |

A visibly wrong pose differs by at least one final pixel. Reversals count strict sign changes across adjacent parent-local offsets, per axis, excluding plateaus. The guide left 13 fewer visibly wrong poses than raw spread, but missed two more reversals. The midpoint gave the lowest joint RMS. Use the guide for visible repair priority. These exact synthetic observations do not measure artist time or actual corrections saved. The same chosen pin can affect multiple poses.

```sh
export PLAYER="$(nix build ../..#blood --no-link --print-out-paths)/bin/phasepaint"
CHROME="$(command -v chromium)" PY=python3 node --test pin-guide.test.mjs
PY=python3 node check_guide.mjs
```

With `PLAYER` set, all 912 native inputs for the guide-selected repairs matched the reference, including loop closure. The browser test opens the generated file offline, compares frames, enters a pin and runs another repair from the downloaded track. Other controls cover hidden geometry, a visible reflection, invalid alternatives, independent moving cover, over-budget abstention and zero visible disagreement.

### After two and three observations

Run `PY=python3 node check_guide.mjs --three` with the same optional `PLAYER`. The comparison continues on the same 48 rigs. A method chooses the next pose before the harness reveals its exact value. Each update fits the still-hidden keys afresh. Different strategies share inference only when they have revealed the same positions on the same rig. Errors always use the original 240 concealed keys, including newly observed positions.

| Strategy | Round | Total pins requested | Visibly wrong poses | Differing pixels | Wrong joints | RMS px | Missed / extra reversals |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| No observation | 0 | 0 | 92 | 1,734 | 166 | 1.869 | 10 / 7 |
| Visible change | 1 | 48 | 52 | 760 | 120 | 1.321 | 8 / 10 |
| Visible change | 2 | 96 | 20 | 268 | 83 | 0.931 | 5 / 8 |
| Visible change | 3 | 138 | 0 | 0 | 58 | 0.739 | 4 / 10 |
| Visible first, then independent | 3 | 144 | 0 | 0 | 53 | 0.698 | 4 / 12 |
| Initial visual order held fixed | 2 | 96 | 19 | 287 | 82 | 0.973 | 4 / 8 |
| Initial visual order held fixed | 3 | 144 | 0 | 0 | 55 | 0.698 | 4 / 10 |
| Middle of longest gap | 2 | 96 | 47 | 625 | 73 | 0.785 | 4 / 13 |
| Middle of longest gap | 3 | 144 | 20 | 291 | 39 | 0.655 | 5 / 3 |
| Largest pin spread | 2 | 96 | 48 | 708 | 78 | 0.824 | 2 / 5 |
| Largest pin spread | 3 | 144 | 27 | 357 | 46 | 0.616 | 2 / 4 |

There are ten strict turns in the original missing segments. A missed turn loses the correct direction at that pose. An extra turn introduces a direction absent there. A reversed direction counts in both columns. The position RMS is in parent coordinates. The visual comparison counts exact final RGBA differences, without a perceptual threshold.

Two of the five missing poses pass behind a pier. Three observations can therefore cover every exposed pose. The visible policy abstained six times at round three. Continuing in those six cases with the independent control recovered five more joint keys overall and added two false turns. Fixed initial priority also reached exact visible frames. Re-ranking did not consistently save more corrections than holding that priority fixed. For hidden movement, the widest spread produced fewer wrong joints and fewer missed reversals. These repeated measurements are on the same synthetic population. No artist time, independent human observations or unseen-scene generality was measured.

Native Blood matched 5,472 sampled frames across all three rounds of the visible and continued strategies. The offline Chromium test adds all four hidden Evening Bell observations through successive guides, checks that earlier pins survive, and verifies the completed track. Negative tests cover altered reviews, replaced projects, edits to old observations, missing observations and multiple newly filled positions.

### Check the joint behind the paint

Use **Visible change** for the finished image. A visually perfect frame can still leave an arm in the wrong place. Two extra review orders are available in the offline guide. They change which observation the guide asks for. They leave the prediction method and every existing measurement alone.

1. Choose **Joint accuracy** to inspect pins that could constrain several positions across the same gap. The open poses menu lists the whole ranking. For a simpler baseline, compare **Largest pin spread**.
2. Choose **Reversals** to look for competing peaks and dips. Open **Motion through this pose** to compare each path's previous, current and next X and Y offsets. These use the moving parent frame. A parent turning a quarter turn does not create a reversal by itself. A high Y value points down in canvas coordinates before the parent turn.
3. If foreground paint masks the alternatives, turn on **Isolate source layer** when available. It displays the two most separated valid positions without the background, foreground or linked effects. Turn it off to return to the actual composition. The additional images share the existing preview budget.
4. Record a pin only from an independent observation. The form still needs **canvas coordinates**, even though the path table explains local motion. Save one observation and use `--continue` to recalculate the rankings. Avoid treating a generated proposal as a measured pin.

#### How the two orders work

[Pin priority](pin-priority.mjs) works on each circular gap bounded by observations. It uses complete paths in the moving socket frame and the same method weights as the visual comparison. A method with an invalid candidate anywhere in the gap drops out of that gap's path table. The `priority` object in `pin-guide.json` includes both pose orders, their scores and the local triples.

For **Joint accuracy**, let `C(i,j)` be the weighted mean dot product of the centred offsets at keys i and j, plus a bridge term `min(i,j) × (L+1−max(i,j)) / (L+1)` for a gap of L keys numbered 1 through L. The bridge adds one unit of variance per step before conditioning on the boundaries. It allows for uncertainty even when the methods agree. Rank key i by `sum_j C(i,j)² / C(i,i)`. This estimates the reduction in position variance across the gap under a shared scalar covariance model. Its scale is heuristic.

For **Reversals**, compare each ordered pair of paths at the proposed key. Multiply the distance between their pins by both method weights and by the number of axes on which their strict extrema disagree. Count the central key fully and each adjacent missing key in the same gap at half weight. Sum over pairs. A held key has no strict turn. The score focuses on disagreement the requested observation can distinguish. If every path misses a reversal, it cannot identify that turn. Both orders break ties by raw spread and then by pose number.

#### Gains and counterexamples

Run both commands with the same optional native `PLAYER` as above. The first uses the earlier 48 rigs. The second uses a different seed, 48 new part masks and 22-key tracks from the same motion families. The ranking rules were unchanged. Each row below uses three successive observations per rig and scores all 240 originally missing pins.

```sh
PY=python3 node check_guide.mjs --ranked
PY=python3 node check_guide.mjs --fresh
```

| Keys | Priority | Wrong joints | RMS px | Missed turns | Extra turns | Differing pixels |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 18 | Largest spread | 46 | 0.616 | 2 / 10 | 4 | 357 |
| 18 | Joint accuracy | 38 | 0.433 | 4 / 10 | 4 | 287 |
| 18 | Reversals | 50 | 0.671 | 1 / 10 | 5 | 429 |
| 22 | Largest spread | 43 | 0.602 | 2 / 6 | 0 | 346 |
| 22 | Joint accuracy | 46 | 0.606 | 4 / 6 | 3 | 327 |
| 22 | Reversals | 50 | 0.701 | 3 / 6 | 1 | 413 |

On the 18-key controls, joint priority lowered squared error on 15 rigs and raised it on seven. Rig 178 alone accounted for 30 of the 46 squared pixels saved. On rig 166 it raised squared error from two to six even while reducing visible differences from 24 to 12 pixels. Reversal priority recovered a missed turn on rig 167 but introduced a miss on rig 165. The fresh set weakened the case for changing defaults. On rig 210, joint priority raised squared error from two to eleven. On rig 235, reversal priority missed a turn where raw spread recovered all five pins.

The JSON output includes those individual examples, selected pose numbers and all intermediate rounds. Native playback matched 8,208 inputs on the 18-key controls and 9,936 on the 22-key controls across the visual, joint and reversal strategies. These comparisons support offering different ways to inspect a gap. They do not establish that one strategy generalises or that artists recover turns faster.
