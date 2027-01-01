# A local authoring pilot

**All twelve answers passed on the first attempt.** A local worker corrected
three short, explicitly specified sources in each of four conditions.
Even the brief and format notes alone were enough on these tasks. The study
hit a ceiling and cannot estimate how much the tools help on harder work.

[Design and scoring](../benchmark.md) · [Final answers and receipts](pilot-worker-fast.json) · [Prompt builder](local.mjs) · [Runner](local-run.mjs)

## What ran

The workstation's `worker-fast` alias received twelve independent chat
completion requests on loopback. Each request contained a fresh system
message, one user message and the same output requirement, a complete
corrected source JSON object. No other session's messages or evaluator
labels accompanied a request. The runner requested JSON mode, disabled
thinking, set temperature 0 and seed 409, and allowed 4,096 completion
tokens and one attempt within 300 seconds. Trial order used the frozen
seed `worker-fast-01`. The endpoint did not establish a model checkpoint
identity. A future service behind that alias may behave differently.

The four conditions were cumulative.

| Condition | Added input | Accepted | Seconds | Prompt tokens | Completion tokens |
| --- | --- | ---: | ---: | ---: | ---: |
| docs | Brief, source and concise format notes | 3/3 | 27.20 | 3,657 | 2,923 |
| skills | Review or explain skill with examples | 3/3 | 27.77 | 4,657 | 2,923 |
| sdk | Structured dependency or cue and route inspection | 3/3 | 27.42 | 5,512 | 2,923 |
| visual | One PNG with three original frames or views | 3/3 | 85.52 | 6,752 | 6,406 |

The runner precomputed evidence through the actual adapters. Paintings
showed the first clock alone advanced to 5/8 and then the second alone,
alongside both clocks at zero. Chromium rendered the three diagram views.
The model received an image through the chat image field. Before the
pilot it identified a green test patch correctly. A successful answer
cannot tell us whether the worker used the image to solve the task.

There were no interactive tool calls, material retrieval, generator
requests or feedback rounds. This measured the supplied context.
None of the prompts required inventing a composition. The fixtures are
public and small. The briefs name the desired dependency, new label or
colour. One worker and no blinded readers participated. No comparison
between model tiers, preference judgment or inference about the cost
of closing a capability gap is possible.

## Independent checks

- The lockhouse's uncorrected float looks right at all eight synchronized
  samples and disagrees at 56 of 64 independent turns. Every submitted
  binding passed both the source and pixel checks.
- Every dispatch answer changed the shared label, advanced the revision
  and preserved the three cues, four dependent descriptions and queue
  reading. No human legibility or comprehension score was assigned.
- Each station answer passed 64 independent frame checks. Fresh local
  CLI processes saved, reopened and staged another edit on each recovered
  source. This tested the artifact's editability. No second author was
  asked to continue a previous conversation.

No unrelated source changes were observed. All requests reported a normal
stop. The 167.91 seconds include evidence preparation and completion, with
grading excluded. Visual preparation alone took 26.39 seconds. The image
requests returned indented JSON with 1,086 line breaks across three
answers. All nine text-only answers were compact. Output formatting and
browser startup complicate interpretation of the timing difference.
USD is recorded as zero under direct external service fees only. Local
hardware, energy and infrastructure costs were unmeasured.

## Replay the answers offline

From the checkout with Node 24 and the Studio dependencies, run

```sh
node studio/agent/study/local-run.mjs
node --test studio/agent/study/local.test.mjs
```

Replay verifies the routing and answer hashes and recomputes every grade
including the disk recovery. The archive stores the final source strings,
request fingerprints, image fingerprints, usage, measured times and
decisions. It excludes reasoning, conversation history and provider
credentials. The renderer and system fonts may change the image bytes
on another machine.

To repeat live on a workstation already serving the same local route,
use a new destination. This explicit command sends twelve requests.
The runner accepts only the configured loopback endpoint, disallows
redirects and keeps the model's output as data.

```sh
work=$(mktemp -d)
node studio/agent/study/local-run.mjs --run-worker-fast "$work/repeat.json"
```

The [reference directory](reference/) pins the skill texts used in this measurement, so replay can survive future edits to the live skills. For a harder task, see the [masked light trials](../diagnosis/).
