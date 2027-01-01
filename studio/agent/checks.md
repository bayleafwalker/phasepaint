# Verify the behaviour an edit is meant to preserve

A playback match shows that two readers agree. Both can paint the wrong thing. Give Studio the intended behaviour as data when staging a proposal. Another session can repeat those checks without guessing which part of the change mattered.

This example deliberately tries a colour change that leaves the lamp on the wrong clock. Studio saves the proposal and its evidence. Acceptance fails. After the repair the watch controls the lamp and the foreground post still covers it at the specified turn.

```sh
python - <<'PY'
from tempfile import TemporaryDirectory
from pathlib import Path
from studio.agent.phasepaint import Studio, StudioError

with TemporaryDirectory() as home:
    artist = Studio(home)
    dock = artist.open("quay", example="harbour")
    phases = {"watch": [6, 8], "tide": [0, 8]}
    checks = [
        {"kind": "driver", "target": "lamp", "clock": "watch"},
        {"kind": "owner", "pixel": [8, 4], "phases": phases,
         "visible": "post", "includes": ["lamp", "water"]},
    ]
    assert not dock.verify(checks)["ok"]
    first = dock.propose("Try warmer ink", [
        {"op": "set", "id": "lamp", "field": "color", "value": "#ffbb66"}
    ], checks=checks)
    print(first.verify()["checks"][0])
    try:
        first.accept(actor="synthetic")
    except StudioError as error:
        assert "checks failed" in str(error)
        first.reject(actor="synthetic", reason="The lamp still follows tide")
    else:
        raise AssertionError("Unexpected acceptance")
    fix = dock.propose("Bind the lamp to watch", [
        {"op": "set", "id": "lamp", "field": "clock", "value": "watch"}
    ], checks=checks, protect=["post", [8, 0, 1, 12]])
    assert fix.verify()["ok"]
    saved = fix.accept(actor="synthetic", reason="Clock and hidden paint checked")
    reviewer = Studio(Path(home) / "second")
    copy = reviewer.open("quay-copy", bundle=saved.bundle())
    print(copy.verify())
    assert copy.digest == saved.digest and copy.verify()["ok"]
PY
```

## What to check

Add a `checks` array to `edit` or `review`. Use 1–16 records. Each record has a `kind` plus the fields below. The same [schemas](schemas.mjs) apply to the CLI, MCP and both language clients. No expressions or callbacks are evaluated.

| Kind | Inputs | Meaning |
| --- | --- | --- |
| `driver` | `target`, `clock` | The named layer is driven by this clock. Use null for static paint. A disabled reflection retains its authored driver. |
| `owner` | `pixel`, `phases`, `visible`, optional `includes` | The frontmost owner has this ID. Null requires a transparent pixel. All IDs in `includes` appear somewhere in the stack, including covered paint. |
| `light` | `pixel`, `phases`, `target`, `reason`, optional `source` and `contributor` | Switch the emitter off and on. Expect `responds`, `covered`, `outside-footprint` or `same-colour`. Inspect [the actual observations](lights.md) to see both colours and any covering layers. |
| `event` | `id`, `phases`, `active` | The named event exists and its half-open interval does or does not include this moment. |
| `signal` | `field`, `value`, optional `state`, `cue`, `ms` | Compare the actual timing model's `period`, `propagation`, `margin`, `measuredMargin`, `nextVoltage`, `action`, `violation` or `recovery`. |
| `object` | `target`, `field`, `value`, optional `cue`, `ms`, `snapshot` or `state` | Check a rendered component value, text, cue visibility, link endpoint or accessible route description. Use `visible` to check cue membership. Use `description` for the directed route in reading order. |

A paint observation requires a complete phase vector and native source coordinates. Each expectation describes its own moment. For diagrams the optional settings override the source only for that observation. The following pair checks both the stale report and the live reaction to the same fault.

```json
[
  {"kind":"signal","state":{"delay":3,"freeze":true,"heldMargin":1},"field":"measuredMargin","value":1},
  {"kind":"signal","state":{"delay":3,"freeze":true,"heldMargin":1},"field":"recovery","value":"Retry"}
]
```

## How decisions travel

Each `review` with checks returns a `checkViews` list for the selected project or proposal, in check order. Pass an entry's `inspect` or `render` arguments directly to the respective tools. Pixel checks also have a magnified `crop` for `render`. A standalone review shows the first failed pixel when available. `checkImage` is its zero-based index. A comparison keeps its original sheet. The desk's **Show moment** opens a checked pixel, event, signal or object in the interactive preview. A driver check concerns a binding across all phases and has no single moment.

With alternatives, `review.matchingCandidates` lists all indices satisfying every check, including 0 for the opened work when applicable. An empty list means no source fulfilled the brief. If several pass, use the distinguishing views to look for a meaningful difference before adding another requirement. Studio never selects or accepts one on its own.

* `edit` returns `evidence.verification`. Each entry has `expect`, `actual` and `ok`. A missing target fails even when the expected event is inactive or the expected driver is null. A failed expectation remains reviewable and rejectable. An invalid request or violated protection creates no proposal.
* `history` with `action:"accept"` reruns the saved checks and confirms the candidate and checks are unchanged when it commits. The [browser desk](desk.md) also shows the failed observations and disables acceptance. Bundle import recomputes evidence and refuses a recorded acceptance with failing checks.
* `review` on a proposal or its accepted revision repeats the stored checks in `review.verification`. Additional checks are temporary and share the 16-record limit. They cannot change what was required at staging. A new edit has its own brief. Supply its requirements explicitly. An undo, restore, branch or source-only export does not inherit acceptance checks.
* With candidate sources, `review.verification` describes the baseline and `review.comparisons[i].verification` describes each alternative. The [example kit](examples/kit.mjs) distinguishes sixteen lamp implementations and uses two pixel expectations to select exactly one.
* `verifyPlayback:true` adds the checked painting moments to the reader comparison. It requires the [Wasm vector limits](parity.md), including 16 distinct observations across checks and review witnesses. The optional grid estimate excludes the separate checks. Batched pixel and light checks have a shared 64-million layer-pixel budget.

A sampled expectation cannot guarantee every phase. Use layer and rectangular protections for invariants, the full comparison for every joint phase cell, and checks for particular claims about intent.
