# Agent authoring track

[Run the local tools](README.md) · [Product direction](../../NEXT.md) · [Feature roadmap](../../ROADMAP.md)

The unit of progress is a work another session can understand, change, verify and reopen. Studio owns proposals and assets. Present owns explanatory views. The SDK, CLI and MCP share one dispatcher. The existing Living renderer and Drawing desk supply the reference observations. Phaseblood and Lifeblood retain playback and temporal semantics. Keep model inference out of Player.

## Delivery and remaining work

| Area | Available evidence | Next acceptance case |
| --- | --- | --- |
| Shared authoring | [Three workflows](workflows.test.mjs) cover an existing painting, a multi-view diagram and a generated station. [The desk](desk.md) and [bundle replay](bundle.test.mjs) preserve decisions and pending work in independent stores. | Exercise transfer on physically separate machines and reopen in the native editor. |
| Observation | [Painting tests](painting.test.mjs) reproduce 0/144 synchronized differences and 48/64 independent differences. A separate eight-position fixture separates 16 driver and offset variants in two observations. | [Native and browser checks](parity.md) cover selected station vectors. Extend them to other scenes and trace a surviving baked highlight to its material. |
| Materials | [Five entries](materials.mjs) supply searchable examples with fields, dependencies, preview calls and frame cost. | Reuse a reflection in a second scene with explicit source, receiver, occluders and light dependency. Verify that turning off the light removes every contribution. |
| Access | [Nine tools](schemas.mjs), JS and [Python](python.md) SDKs, CLI, four [skills](../../skills/) and [stdio tests](mcp.test.mjs). | Run a hosted session using the same handles and error semantics as [project-scoped local HTTP](http.test.mjs). |
| Shared preview | The [local desk](desk.md) exercises clock holds, diagram controls, proposal decisions and selection sharing in Chromium. | Verify a live ChatGPT host. Scope hosted workspaces per project, keep interactive calls direct and have local workers pull authorised heavy jobs. Check cross-project denial, cancellation and reconnection before exposure. |
| Generation | Editable station recipe, [bounded spatial plate adapter](backing.md) and [local mask providers](providers.md). | Connect optional [offline inference](../inference.py) and hosted proposals through declared input, output, licence, resource and cost metadata. Reopen accepted assets with providers disconnected. |
| Repair learning | Opt-in corpus export includes source versions, intent, operations, locks, alternatives, evidence and decision provenance. | On rights-cleared work, rank three regions and repair actions. Hold out entire paintings and include deliberate accents as negative controls. Report missed faults and false alarms separately. |
| Independent factors | [Intervention pairs](interventions.mjs) contain the source digest, phase vectors, active events, layer metadata, rendered frames and ownership maps. | Measure off-axis changes on held-out interventions. Recover an editable material from a predicted response and compare every independent cell before considering model integration. |

For a paired example pipe JSON containing source, phases, clock and value into `node studio/agent/interventions.mjs`. Only the named clock changes. The exports grant no training rights. Keep raw artwork, corrections and generated observations local unless cleared for the intended use.

Review enumerates the Cartesian product of the union of each clock's authored boundaries. It greedily chooses the next frame that separates the most remaining candidate pairs. Groups left together are unresolved under the selected observations. This measures rendered equality, including true coverage. It cannot establish intent, distinguish equal-colour owners by pixels alone or prove a globally minimal observation set. Over 4,096 cells or 64 million estimated layer-pixel evaluations the review refuses the comparison. A timed clip alone misses wrong dependencies.

## Matched authoring study

Extend the [harbour pilot](../../experiments/applications/tasks/) with unfamiliar scenes, repairs, diagrams and multi-session recovery. Freeze independent acceptance criteria, attempt and time budgets, model settings and held-out task IDs before starting. Randomise the order in fresh sessions. Include a distinct task ID for each repeat. Keep evaluation and blind reader judgments outside author context.

1. Give the docs arm the source contract and brief.
2. Add skills and executable examples for skills.
3. Add structured diagnostics and editing for sdk.
4. Add visual observations, retrieval and available generators for visual.

Supply a JSON array to `node studio/agent/benchmark.mjs`. Each trial records model, arm, task, budget, attempts through first acceptance or exhaustion, total seconds, usd and boolean accepted. Optional boolean observations are unintended changes, preferred in blinded comparison, resumed in a fresh session, understood by a reader and editable after recovery. Use keys unintended, preferred, resumed, understood and editable. Omit unmeasured judgments. Record local costs under a declared accounting convention.

The summarizer rejects unpaired tasks, missing arms, duplicate trials and unequal attempt allowances. Compare first and eventual success separately. Report each model's total cost and time including failures per accepted result. Compare the frontier minus local success rate under docs with the same difference under visual. Publish the absolute change and uncertainty over paired tasks. The synthetic regression rows test accounting only. No new model comparison or training result is claimed.
