---
name: phasepaint-review
description: Inspect a living painting or moving diagram, diagnose a wrong clock or occlusion, compare candidate edits and verify that protected pixels and unrelated behaviours survive a repair.
---

# Review a change

Use the Phasepaint checkout with Node 24 and npm dependencies, or the corresponding phasepaint_* MCP tools. Read studio/agent/README.md for arguments. To reproduce a fault in an isolated example, run from the root with a fresh project name.

```sh
node studio/agent/cli.mjs open '{"project":"dock","example":"harbour"}'
node studio/agent/cli.mjs inspect '{"project":"dock","phases":{"tide":[0,8],"watch":[6,8]},"pixel":[2,4]}'
```

The brief says the lamp follows watch. At this moment the visible lamp should have left (2,4). Inspect its driver. Synchronized playback alone cannot distinguish the two drivers. Use review with a proposal or alternative sources and a small observation budget. Inspect the returned phase vector in both versions, then render the diff and a native crop around its bounds.

For several saved alternatives, use `history` with `detail:"summary"`. Pass up to 15 of its `view` objects to `review` as `candidates` with the same project and baseline revision. The baseline is #0. Read `candidateViews` and `review.observations` together. Reopen a named proposal at one of the returned phase vectors before deciding. Use common checks to test the brief. See `studio/agent/candidates.md` for the sixteen-lamp exercise.

For a bounded repair use edit with the opened revision and digest. Protect layer IDs for source invariants and rectangles for visible invariants. A solo render can reveal hidden changes. Check the composite too. If the phase product exceeds the review limit, report the missing coverage. Only accept a verified change within the requested scope. Reopen and check the same witness. The executable example in studio/agent/workflows.test.mjs also checks stale proposals and an independent scoring oracle.

When the brief marks several pixels, inspect all of them at the requested phases **before editing**. Read each owner stack through foreground occluders. Two identical-looking marks can be separate materials. If the bindings are already correct, leave them alone.

Turn specific claims from the brief into `checks`. For the watch exercise pass `[{"kind":"driver","target":"lamp","clock":"watch"}]` to `review` on the original and to `edit` on each attempt. Include an independent phase observation when the desired outcome concerns visible or hidden paint. Read the actual values in `evidence.verification`. Reject a failed proposal with the observed reason and preserve the checks on the next attempt. See `studio/agent/checks.md` for light, event and diagram examples.

On a dense scene, request `detail:"focus"` with the selected layer, clock or pixel coordinates. Inspect upstream inputs and downstream effects separately. Run `review` with `estimate:true` before comparing many candidates. A joint cell count may be large even when an ordinary loop is short.

```sh
node studio/agent/cli.mjs open '{"project":"crossing","example":"night-train"}'
node studio/agent/cli.mjs inspect '{"project":"crossing","pixels":[[36,60],[74,55]],"phases":{"train":[5,12],"weather":[0,4]}}'
```

Compare `changedBindings` as well as `changedFrames`. In a proposed revision, check `impact` for both ownership stacks and run `suggestions[].tool` with its `args`. Request `verifyPlayback` for Wasm witnesses and check the returned `ok` fields. For live reflections, `lightTest` renders the selected light off and on with all other phases held. Check its `reason`, `contributor` and `coveredBy` fields before concluding that a light is disconnected. See `studio/agent/lights.md`.

In a checked review, use `checkViews[i].inspect` to investigate expectation `i` and `checkViews[i].render` to recover the full frame. When present, `checkImage` gives the zero-based index of the failed pixel shown in the crop.

For disappearing paint, inspect with a layer `target`, `over:"full-cycle"` and `budget:2`. Follow `inspection.coverage.views[i].inspect` to the actual pixel. Check the owners, light response and `changedClocks` before assigning a cause. An empty footprint, covered paint and an extinguished light need different repairs. See `studio/agent/visibility.md`.

Only ask for experimental repair advice when intended driver, gesture and tone are known. Check each region against that intent. Never apply the suggested field automatically. In the synthetic test a foreground post made a correct movement look like a jump.
