# Which layer should I inspect next?

This opt-in CPU experiment ranks up to three visible regions and suggests a Studio `set` field for each. It takes an explicit direction for each moving subject. The reviewer supplies the replacement value and decides whether to stage an edit. The [ranker](ranker.mjs) has no access to the project store.

## Ask Studio for suggestions

Supply `directions` on a painting `review` for up to 16 directly authored pose layers in a two-clock scene. Each object needs `id`, `driver`, `motion` (smooth or pulse) and `tone` (bright or quiet). Studio uses the [frozen study model](tree.json) with authored boundary sampling. It does not collect the project for training. Check `advice.suggestions`, `advice.unobserved` and `advice.warning`. A model leaf's vote share is not a probability. The reviewer supplies the intended value. A review creates no proposal.

```sh
node studio/agent/cli.mjs review '{"project":"dock","directions":[{"id":"lamp","driver":"watch","motion":"smooth","tone":"bright"}]}'
```

The example assumes the harbour project from [Studio](../README.md). Treat the result as a lead to inspect. The training fixtures cover a small number of gestures and palettes.

## Reproduce

From the repository root with Node 24 and the Studio dependencies installed, run the following commands. Each invocation generates its own original [motion studies](fixtures.mjs) in a temporary Studio database and removes that database on exit. There is no model download, user corpus or network call.

```sh
node studio/agent/repair/study.mjs run
node studio/agent/repair/study.mjs follow-up
node studio/agent/repair/study.mjs fit > /tmp/phasepaint-tree.json
node --test studio/agent/repair/ranker.test.mjs
```

The first command reports the original fixed-sample study with all misses and alarms. The second repeats it and adds a post-hoc boundary sweep. The third fits only the five training works. To try the saved tree on a held-out study, run

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {trials} from './studio/agent/repair/fixtures.mjs'
import {observe,rank} from './studio/agent/repair/ranker.mjs'

const tree=JSON.parse(readFileSync('/tmp/phasepaint-tree.json'))
const {source,subjects}=trials('inlet').find(t=>t.variant==='mixed')
console.log(rank(tree,observe(source,subjects)))
JS
```

For a new study, supply a validated two-clock Living v2 scene and 1–16 directions of the form
`{id:'buoy-2', driver:'air', motion:'smooth', tone:'bright'}`. Each ID names a pose layer. Choose its intended driver, `smooth` or `pulse` motion, and `bright` or `quiet` tone. A suggestion carries the observed union of contributing pixels as `[x,y,width,height]`, a field such as `path`, the leaf vote fraction, its training support and the decision path. The vote fraction is uncalibrated. A layer can deserve review even if the model abstains.

## First measurement

The [study](study.mjs) trained on 40 variations of five paintings and evaluated 27 variations of three other paintings. All subjects in a work stay together. The test panel contained 39 accepted layer and field corrections across 24 faulty trials and three clean controls. Each trial had six subjects. The over-budget cases each need four corrections. A three-item response can recover at most 36 of the 39 corrections.

| Fixed sampling, same held-out panel | Exact first pick | Exact within three | Right layer within three | Unaffected layers flagged | Clean trials flagged |
| --- | ---: | ---: | ---: | ---: | ---: |
| Largest centroid jumps, always suggest path | 5 | 14 | 20 | 61 | 3/3 |
| Pixel features alone | 4 | 7 | 15 | 34 | 3/3 |
| Pixel features with direction | 16 | 31 | 32 | 14 | 1/3 |

An exact hit matches the layer ID **and** field among the accepted operations. The first three count columns use 39 target operations as denominator, including simultaneous faults. Predictions on unaffected subjects count as false alarms among 123 unaffected instances. A wrong field on the right layer counts as a miss. The direction-aware model made 46 suggestions, including one wrong field on a faulty layer. It flagged none of the 42 unaffected deliberate pulses. The largest-jump heuristic flagged all 42. A clean and a faulty variant have exactly the same artwork with different directions for one pulse.

The [original failure ledger](measured.json) preserves the misses and false alarms. All 14 false alarms with direction came from the same two festival kites across seven variants. A foreground post made the visible centroid jump. A valid bright ink exceeded the learned brightness split. A unanimous leaf vote on either case would have damaged the painting if applied automatically.

### Follow-up on the same panel

The fixed sweep missed all three single-tick path defects between samples. After seeing those misses we changed only the sweep, using each clock's authored boundaries with other clocks frozen at zero. The same fitted tree recovered those three cases, reaching 34/39 exact suggestions within three, with the same 14 false alarms and five remaining misses. This is a diagnostic on the existing panel. A new panel would be needed to estimate transfer.

| Sampling | Phase samples | Renders | Median observation and ranking time |
| --- | ---: | ---: | ---: |
| Eight turns per axis | 432 | 3,024 | 319.5 ms |
| Authored boundaries per axis | 480 | 3,360 | 368 ms |

Each sample uses a composite plus six leave-one-out renders. Both axes sample the origin. Times cover all 27 trials on the local workstation, four paired repetitions alternating order, excluding Studio history, fitting and scoring. Timings vary with machine load. The [record](measured.json) contains individual times. Neither sweep covers every clock combination. A defect visible only during coincident motion can escape both.

## Evidence and limits

- Each original miniature has an independent reference source. Scripted synthetic decisions reject an alternative that flattens an accent. On faulty variants the fixture author also accepts the authored repair through Studio. All 59 acceptances and 67 rejections carry rendered comparison evidence, source digests and intent through `export corpus`. The final source must exactly match the untouched reference. This verifies the scripted repairs. The ranker only recommends fields.
- Features come from the original render compared with each subject omitted. They measure visible area, occlusion, luma and centroid steps. Direction adds expected motion and tone flags and separates travel on intended versus other axes. A bounded decision tree uses weighted Gini impurity, depth up to six and at least two training rows per child. Leaves require a strict majority. Ties in ranking prefer greater support and then input order.
- Labels are accepted fields or `keep` under the fixture's exhaustive adjudication. Real unedited subjects cannot automatically be treated as approved. No IDs, positions, correction values, after frames or proposal evidence enter the split search. The split also rejects renamed source copies.
- Three unseen miniature paintings from the same procedural family are weak evidence about unfamiliar artwork. Variants reuse subjects, so the counts are correlated. The study does not measure artist preference, repair values or general visual quality. It grants no training rights to other works.
