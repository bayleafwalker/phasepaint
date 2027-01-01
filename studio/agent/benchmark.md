# Matched authoring trials

[Measured worker-fast pilot and offline replay](study/pilot-worker-fast.md)

Run from the repository root with Node 24 and the [Studio setup](README.md).
The controls invoke only local code. They use no model or inference service.

```sh
node studio/agent/benchmark.mjs demo
node --test studio/agent/benchmark.test.mjs
```

The demo runs two **scripted controls** in each of four arms on three tasks.
One returns the corrected source immediately. The other delays until the
second attempt outside the visual arm and leaves one binding broken.
The resulting 24 trials and 33 submissions test the accounting, including
a failed trial. Timings cover constructing the scripted replies. They have
no bearing on model speed or on the value of the visual tools.

## Prepare a run

Freeze the checkout, model settings, resource limits, attempts, elapsed
time allowance, price convention and seed before dispatch. The first
model is the reference for paired gaps. Use a fresh directory.

```sh
work=$(mktemp -d)
echo '{"models":["reference","local"],"seed":"study-01","budget":2,"secondsPerAttempt":300}' > "$work/config.json"
node studio/agent/benchmark.mjs plan < "$work/config.json" > "$work/private.json"
```

The private plan contains one `{model,arm,task,sheet}` per combination,
ordered by a seeded hash. Keep the plan and oracle in the evaluator
workspace. A trusted runner calls `checkSheet(config, sheet)` before
sending exactly **one sheet** to each fresh session. The check regenerates
the sheet and rejects extras and altered source. The hash includes the
budget, brief and source. It provides reproducibility, not access control.
Exclude the evaluator, tests, answer files, other sessions and historical
results from the author's environment. This separation is the runner's
responsibility.

All authors receive the brief and editable source. Require one complete
source JSON object per attempt. Supply resources cumulatively as specified
in the [study design](TRACK.md#matched-authoring-study).

| Arm | Additional resources |
| --- | --- |
| docs | Format contract |
| skills | Authoring skills and worked examples |
| sdk | Editing and structured diagnostics |
| visual | Rendered observations, material discovery and available generators |

Hold the retry prompt and feedback policy constant. Keep the same author
session for a retry. The runner stops each attempt at the time limit and
records every attempt, including failures. Do not send evaluator
diagnostics back as hidden hints.

## Evaluate

The runner records `{id,attempt,seconds,usd,source}` with the opaque
sheet ID, one-based attempt index, positive elapsed seconds and actual
nonnegative cost. Use `source:null` for no usable answer. A trusted runner
must meter time, token use and cost externally. A submission cannot set
its own acceptance, edit count, budget or preference label.

```js
import {plan,checkSheet,grade,evaluate} from './studio/agent/benchmark.mjs'

// Supply a trusted runner and a frozen config as described above.
export async function collect(config, runner) {
  const attempts = []
  for (const {model,arm,task,sheet} of plan(config)) {
    checkSheet(config,sheet)
    const session = await runner.start({model,arm})
    try {
      for (let attempt=1; attempt<=sheet.budget; attempt++) {
        const {seconds,usd,source} = await session.submit(structuredClone(sheet))
        attempts.push({id:sheet.id,attempt,seconds,usd,source})
        if (seconds<=sheet.secondsPerAttempt && grade(task,source).accepted) break
      }
    } finally { await session.close() }
  }
  return evaluate(config,attempts)
}
```

The CLI takes JSON on stdin. Use `grade` with `{task,source}` for one
decision and `evaluate` with `{config,attempts}` for the whole matrix.
Missing cells, changed budgets, skipped attempt numbers, extra retries
after success, duplicate attempts and author-supplied result fields fail
evaluation. Overruns count as failed attempts. The original CLI with no
action still summarizes a JSON array of independently evaluated rows.

- **Canal** checks the isolated binding and every RGBA pixel across 64
  independent turns. The wrong binding matches all eight synchronous
  combinations and disagrees in 56 of 64 joint cells.
- **Dispatch** checks the exact source change and revision, shared
  visibility in three cues, four accessible routes and the held queue
  count. This semantic check cannot measure text legibility.
- **Recovery** checks the station's moving light across 64 phase pairs.
  For a correct answer, separate CLI processes save the source to a
  fresh project, reopen it and stage another edit. This measures artifact
  editability. Measuring a second author's ability to resume requires a
  separate observation.

`trace` records keyed timings, costs, source fingerprints, changed source
leaves relative to the starting sheet, diagnostics and decisions. Missing
or added subtrees count once. Counts describe the submitted artifact.
They exclude unobserved editing gestures. `unintendedPixels` counts pixel
positions across frames changed where the reference leaves them untouched.
Exact source checks also catch invisible edits. `rows` count unintended
changes on any submitted attempt. `summary` includes failed time and cost.
`gaps` records the reference success rate minus each other model's rate
for docs and visual, separately for first and eventual success. Reduction
is docs gap minus visual gap. Standard error uses the sample variance of
the paired reductions divided by task count, then takes the square root.
Three fixtures are too few for a population claim.

Keep blinded preference, comprehension and independent author continuation
judgments external. Join them by opaque ID to the evaluated rows before
calling `summarize`. Omit missing observations. These public control tasks
can be learned from the repository. Use independently held-out variants
for comparative claims and keep raw submissions private.
