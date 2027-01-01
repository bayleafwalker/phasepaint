# Agent authoring track

[Run the local tools](README.md) · [Product direction](../../NEXT.md) · [Feature roadmap](../../ROADMAP.md)

The unit of progress is a work another session can understand, change, verify and reopen. Studio owns proposals and assets. Present owns explanatory views. The SDK, CLI and MCP share one dispatcher. The existing Living renderer and Drawing desk supply the reference observations. Phaseblood and Lifeblood retain playback and temporal semantics. Keep model inference out of Player.

## Delivery and remaining work

| Area | Available evidence | Next acceptance case |
| --- | --- | --- |
| Shared authoring | [Three fresh sessions](rehearsal/) repaired a painting and diagram, resumed both, then authored a new work with a transplanted light. [The desk](desk.md) and [bundle replay](bundle.test.mjs) preserve decisions and pending work in independent stores. | Exercise transfer on physically separate machines and reopen in the native editor. |
| Observation | [Driver diagnostics](painting.test.mjs) reproduce 0/144 synchronized and 48/64 independent differences. [Two views separate 16 lamp variants](candidates.md). [Native checks](parity.md) cover every Aava and Last Reach cell. [Focused inspection](focus.test.mjs) follows causal connections and estimates joint review cost. [Batch inspection](diagnosis/) measures what the local worker does with the evidence. | Test unfamiliar multi-step repairs with matched budgets across model families. |
| Materials | The [local library](library.md) keeps selections by revision. [Transfer tests](library.test.mjs) move lights, masked paint and linked reflections. [Reading a queue](drawing-material.md) reuses a worker, queue and routes with explicit endpoints, typed counters and a cue-specific retry path. | Reuse an assembly across different signal models. |
| Access | [Nine tools](schemas.mjs), JS and [Python](python.md) SDKs, CLI, four [skills](../../skills/) and [stdio tests](mcp.test.mjs). | Verify the same behavior on a hosted service with established workspace identity and project limits. |
| Shared preview | The [desk](desk.md) exercises clock holds, diagram controls, proposal decisions and selection sharing in Chromium. The [painting](player.md) and [interactive explanation](timing.md) run offline. | Verify a live ChatGPT host. The current HTTP process is loopback only. |
| Generation | Three painting recipes, [PNG import and lifting](inputs.md), [spatial paint recovery](backing.md) and [mask jobs](jobs/) with cancellation, retry, stale checks and proposal-only results. The skiff needed 76 writable pixels. Untrusted changes to the other 28,148 had no effect in any pose. | Evaluate the optional local model on cleared real plates. Keep model access on the worker side. |
| Repair learning | Opt-in corpus export includes source versions, intent, operations, locks, alternatives, evidence and decision provenance. [Held-out synthetic work](repair/) measures relevant suggestions and false alarms. | Collect independently reviewed examples with explicit rights. Check whether results transfer across styles and intentional accent choices. |
| Independent factors | [Intervention pairs](interventions.mjs) preserve phase vectors, events, material relationships and ownership. [Translation fitting](fitting/) distinguishes competing drivers with a requested observation. The [three-ink skiff](examples/skiff.test.mjs) matched 87 unobserved combinations after transfer. | Compare other motion families, noisy inputs and incomplete background plates. |

![A two-view intervention distinguishes 16 lamp implementations](examples/lamps.png)

For a paired example pipe JSON containing source, phases, clock and value into `node studio/agent/interventions.mjs`. Only the named clock changes. The exports grant no training rights. Keep raw artwork, corrections and generated observations local unless cleared for the intended use.

Review enumerates the Cartesian product of the union of each clock's authored boundaries. It greedily chooses the next frame that separates the most remaining candidate pairs. Groups left together are unresolved under the selected observations. This measures rendered equality, including true coverage. It cannot establish intent, distinguish equal-colour owners by pixels alone or prove a globally minimal observation set. Over 4,096 cells or 64 million estimated layer-pixel evaluations the review refuses the comparison. A timed clip alone misses wrong dependencies.

## Check an edit against its brief

[Visibility inspection](visibility.md) counts the frontmost occluders and selects same-pixel comparisons over independent phases. [Tests](visibility.test.mjs) cover an equal-colour obstruction, two moving blockers on different clocks, a switched-off light and a foreground shadow that persists throughout the crossing.

[Behaviour checks](checks.md) give the agent and the reviewer a common record of the expected result. The [offline demonstration](examples/kit.mjs) selects the intended lamp out of sixteen, verifies the train headlight before the crossing and exercises the controller's response to a stale measurement. [Negative cases](verification.test.mjs) include a wrong binding that passes playback, a missing target, a modified review record and a bundle carrying an invalid acceptance.

## Matched authoring study

The [matched harness](benchmark.md), [first workstation pilot](study/pilot-worker-fast.md) and [diagnostic follow-up](diagnosis/) build on the [harbour pilot](../../experiments/applications/tasks/) with unfamiliar scenes, repairs, diagrams and multi-session recovery. Freeze independent acceptance criteria, attempt and time budgets, model settings and held-out task IDs before starting. Randomise the order in fresh sessions. Include a distinct task ID for each repeat. Keep evaluation and blind reader judgments outside author context.

1. Give the docs arm the source contract and brief.
2. Add skills and executable examples for skills.
3. Add structured diagnostics and editing for sdk.
4. Add visual observations, retrieval and available generators for visual.

Supply a JSON array to `node studio/agent/benchmark.mjs`. Each trial records model, arm, task, budget, attempts through first acceptance or exhaustion, total seconds, usd and boolean accepted. Optional boolean observations are unintended changes, preferred in blinded comparison, resumed in a fresh session, understood by a reader and editable after recovery. Use keys unintended, preferred, resumed, understood and editable. Omit unmeasured judgments. Record local costs under a declared accounting convention.

The summarizer rejects unpaired tasks, missing arms, duplicate trials and unequal attempt allowances. Compare first and eventual success separately. Report each model's total cost and time including failures per accepted result. Compare the frontier minus local success rate under docs with the same difference under visual. Publish the absolute change and uncertainty over paired tasks. The synthetic regression rows test accounting only. The local measurements cover a single service alias. A paired frontier comparison remains unmeasured.
