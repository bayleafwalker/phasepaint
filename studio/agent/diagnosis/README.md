# Which light did the artist mean?

The [first local pilot](../study/pilot-worker-fast.md) hit a ceiling on three narrow repairs. This second exercise asks the same local route to identify the subject before editing it. In each tiny painting six amber marks share the same bounding rectangle. Their binary masks determine where the paint lands. The artist names one or two pixels at zero phase, sometimes **behind a pier**, and specifies what should drive the lights there. Preserve everything else. A correct painting needs no edit.

All the lights follow the same path. An incorrect clock produces zero differences across the four synchronized poses. Each defective input fails **12 of 16** independently selected clock combinations. The [grader](panel.mjs) checks the marked owners against actual rendered coverage before the trial. It compares all 16 output frames and the complete expected source after submission. A visually harmless unrelated source change also fails.

## First four layouts

| Inputs available | Requested observations | Correct | Elapsed seconds |
| --- | ---: | ---: | ---: |
| Brief, source and format notes | 0 | 0/4 | 2.88 |
| Also the review skill | 0 | 0/4 | 3.58 |
| Also pixel inspection on request | 0 | 0/4 | 2.41 |
| Also frame and ownership images on request | 6 | 3/4 | 3.79 |

See the [session receipts](receipts.json). **Every request was a pixel inspection.** No frame or ownership image reached the model in this run. The added description of the image tools coincided with a change in tool use. The numbers cannot demonstrate a benefit from seeing an image. On the quay the worker inspected the first marked point, repaired that light, and missed a second wrong clock. That suggested returning the owners of *all* marked pixels together.

## Follow-up with eight new layouts

Each brief names two coordinates. Two paintings were already correct. Every arm could request pixel inspection. In the second and third arms the host read the coordinates from the brief and called `phasepaint_inspect` with `pixels`. This uses one pass over the layers and retains the complete front-to-back stack per pixel. The third arm also supplied a whole-scene ownership map with a colour key.

| Host evidence at the start | Supplied calls | Additional requests | Correct | Input tokens | Output tokens | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| None | 0 | 3 | 1/8 | 13,875 | 241 | 6.78 |
| Both stacks | 8 | 0 | 6/8 | 11,677 | 144 | 6.84 |
| Both stacks and ownership map | 16 | 0 | 5/8 | 13,789 | 188 | 11.71 |

[Follow-up receipts](batch.json) preserve the misses. On the mill, the stack-only author changed unrelated lights. On the cape, it changed a correct light. Its illustrated counterpart submitted existing values for both cape lights, which the editor rejected as a no-op. The response protocol explicitly asks for an empty list in this case. The results support a practical default for this type of repair. Send the exact ownership stacks with the changed regions. Keep an artist or agent decision between inspection and acceptance.

## What was held constant

- Each trial starts a fresh local project and an empty model conversation. The worker sees only the source and assigned context. There is one submission, no grading feedback and no correction pass.
- Each arm has at most four observation calls, including any calls supplied up front. It has 180 seconds, 1,400 completion tokens overall and 480 per response. Temperature is zero with seed 577 and JSON output. The [session](session.mjs) accepts only a pixel, an allowed image mode or a list of clock changes. The model cannot select a project, execute code, or accept a proposal. Observations and typed edits go through the shared MCP dispatcher.
- The [runner](trial.mjs) uses a deterministic shuffled order. Timings cover project setup, observations, inference and staging before grading on a shared workstation. Direct external fees were zero. Energy, hardware cost and model checkpoint identity were unmeasured. The service reported the alias `worker-fast`.
- These are small, related synthetic layouts with one run per condition. They do not measure transfer to unrelated art, human preference or a gap to a frontier model. The first pilot used a different output format and different tasks. Its results cannot be pooled with this one.

## Verify the receipts

Use Node 24 and the repository dependencies. Offline replay regenerates the source, resources, observation and request digests, staged edit, rejection or no-op and independent comparisons. A mismatch fails the run. The receipts are evidence of the recorded session, not a way to authenticate a model.

```sh
node studio/agent/diagnosis/trial.mjs
node studio/agent/diagnosis/trial.mjs studio/agent/diagnosis/batch.json
node --test studio/agent/diagnosis/trial.test.mjs
```

For an explicit live repeat with the local worker already available on loopback, use fresh destinations. The two commands send only the synthetic fixtures to the configured workstation route. They never run during normal tests.

```sh
work=$(mktemp -d)
node studio/agent/diagnosis/trial.mjs --run-worker-fast "$work/first.json"
node studio/agent/diagnosis/trial.mjs --run-batch "$work/batch.json"
```
