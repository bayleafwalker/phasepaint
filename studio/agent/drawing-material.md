# Move a working queue into another diagram

![An inbox with 57 messages, a worker, a delivery route and a retry timer](examples/retry.png)

A queue has both a position and a meaning. In [Reading a queue](examples/retry.mjs) the first proposal shows the 900 messages that have arrived. Its inbox check fails because only 57 still await pickup. The next proposal connects the waiting count. The [offline demonstration](README.md#generate-an-offline-demonstration) exports both decisions in `retry.bundle.json` and the accepted diagram in `retry.html`. Switch cues and compare **Retries**, **Valid** and **No signal** while the marks travel.

## Transfer the pickup route

Run this from the repository root with the [Python SDK](python.md) prerequisites. The temporary workspaces keep the demonstration independent of existing projects.

```sh
python - <<'PY'
from tempfile import TemporaryDirectory
from pathlib import Path
from studio.agent.phasepaint import Studio

with TemporaryDirectory() as root:
    studio = Studio(Path(root) / "donor")
    entry, = studio.discover("queue", compatible_with=["drawing", "queue-signal"])["materials"]
    studio.open(**entry["open"])
    block = studio.capture(entry)
    dest = studio.open("counter", example="blank")
    proposal = dest.propose("Keep the queue and directed transfer", [{
        "op": "useMaterial", "material": block,
        "ids": {"inbox": "line", "worker": "consumer", "take": "fetch"},
        "at": [65, 210], "signals": {"waiting": "waiting"}
    }], mode="structure", checks=[
        {"kind": "object", "target": "line", "field": "value", "value": count, "snapshot": view}
        for view, count in (("retries", 57), ("valid", 0), ("missing", None))
    ])
    assert proposal.verify()["ok"]
    assert proposal.dependencies("fetch")["target"]["description"] == "Inbox → Worker"
    saved = proposal.accept(actor="synthetic", reason="Waiting, empty and missing verified")
    other = Studio(Path(root) / "recipient")
    copy = other.open("resumed", bundle=saved.bundle())
    assert copy.digest == saved.digest and copy.verify()["ok"]
    print(copy.dependencies("fetch")["target"]["description"])
PY
```

## Select items and wire the copy

Use `discover` with `compatibleWith` set to `["drawing"]`, then narrow with `"directed-connection"` or `"queue-signal"`. An example card supplies `open` for a fresh project. Run `inspect`, `render` and `export` with the card's `inspect`, `preview` and `capture` arguments. Check the source digest before inserting a copy. A saved card already refers to a specific local revision.

Use `target` and an optional `include` array on `export` with `format:"material"` or on `history` with `action:"remember"`. For example, `source.remember("inbox", "intake", "Inbox and directed pickup", include=["worker", "take"])` registers the pickup in the [local library](library.md). Choose 1–32 different items shared across views or drawn in one cue. The selection keeps authored order, locks, geometry, styling, motion and typed bindings. The resulting `phasepaint.drawing-material/1` carries the original source digest and its own checksum.

Pass the copy to `useMaterial` in a [structural proposal](diagram-structure.md). The card lists the inputs it needs.

| Field | How to choose it |
| --- | --- |
| `ids` | Map every original ID in `members` to a fresh item ID. Internal links follow this map. |
| `at` | Set the top-left corner of the group on the 960 × 540 page. Leave it out for links alone. |
| `ports` | Map each outside endpoint to an item visible in the destination scope. For `mail/hold`, wire `worker` and `inbox` to the destination worker and queue. |
| `signals` | Map each existing signal explicitly, even when keeping the original name. Its type and unit must match. |
| `cue` | Omit for a shared group. Set to a destination cue to keep the whole group in one overlay. |

Studio validates the original items, applies the mappings, then checks the result in the receiving drawing. Every inserted item counts towards the 32-operation batch limit. You can rename, rebind or move the resulting items individually under the existing locks. The accepted project retains the edit and [checks](checks.md) when transferred. It needs no connection to the donor.

The queue example uses the fixed observations supplied by Drawing desk. Its moving dots illustrate routes. Pausing the dots leaves the measurements unchanged. The separate [timing explanation](timing.md) has its own feedback model and cannot supply Drawing desk items.
