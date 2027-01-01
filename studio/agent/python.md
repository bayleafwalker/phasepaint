# Studio from Python

Use Python 3.10+ and [the same Node 24 setup as the CLI](README.md).
The Python client needs only the standard library. Run these examples in
order from the repository root in one shell. Each call sends JSON over
stdin to a fresh CLI process. An existing `PHASEPAINT_HOME` or
`Studio(home=...)` keeps revisions available across sessions. This
exercise uses a fresh temporary directory.

See the [material library recipe](library.md) to remember a painted layer,
search by behaviour, capture a specific revision and reuse the result in
another project through a structural proposal. For a diagram, [move a
queue, its worker and their connector](drawing-material.md) and check
the counters again after transfer.

## Ask about a work

To compare saved alternatives without sending paint back through the client, see [the two-view lamp exercise](candidates.md#compare-from-another-session). A project, a proposal or a compact view from `project.history(detail="summary")` can go directly into `project.distinguish(...)`.

Use [the train crossing](visibility.md) for a complete example of `explain(pixel, at=phases)`, `dependencies(target)`, `occlusions(target)` and `next_change(region, clock=...)`. All four work on selected revisions and proposals. For a diagram, `dependencies("monitor")` follows a feedback path in both directions. Use `inspect` to supply a simulated state or presentation cue.

## Find the lamp's driver and stage a repair

```sh
export PHASEPAINT_HOME=$(mktemp -d)
python3 - <<'PY'
from studio.agent.phasepaint import Studio

studio = Studio()
print(studio.discover("lamp", compatible_with=["independent-clock"])["materials"])
dock = studio.open("dock", example="harbour")
phases = {"tide": [0, 8], "watch": [6, 8]}
print(dock.inspect(pixel=[2, 4], phases=phases)["owners"])
fix = dock.propose(
    "Move the lamp with watch. Keep water and post intact.",
    [{"op": "set", "id": "lamp", "field": "clock", "value": "watch"}],
    checks=[{"kind": "driver", "target": "lamp", "clock": "watch"},
            {"kind": "owner", "pixel": [8, 4], "phases": phases,
             "visible": "post", "includes": ["lamp"]}],
    protect=["water", "post", [8, 0, 1, 12]],
)
assert fix.verify()["ok"]
alternatives = dock.distinguish([fix], target="lamp", observation_budget=1,
                                checks=[{"kind": "driver", "target": "lamp", "clock": "watch"}])
assert alternatives["review"]["matchingCandidates"] == [1]
assert fix.review()["review"]["comparisons"][0]["changedFrames"] == 48
assert fix.inspect(pixel=[2, 4], phases=phases)["visible"] == "water"
(studio.home / "difference.png").write_bytes(fix.render("diff", scale=16))
print(fix.id, studio.home / "difference.png")
PY
```

Open the difference image and check the post. The [behaviour checks](checks.md)
also verify that the lamp is behind the post at this moment. The proposal persists but
the current project still points at the original. To accept this exercise
from another Python session, recover the proposal by ID. The example uses
the only proposal in the fresh project.

```sh
python3 - <<'PY'
from studio.agent.phasepaint import Studio

studio = Studio()
dock = studio.open("dock")
row, = dock.history()["proposals"]
fix = dock.proposal(row["proposal"])
saved = fix.accept(actor="synthetic", reason="Watch witness checked")
assert studio.open("dock").digest == fix.candidate_digest
assert saved.compare(dock.revision)["comparisons"][0]["changedFrames"] == 48
assert saved.undo().digest == dock.digest
PY
```

## Rename a shared diagram object

```sh
python3 - <<'PY'
from studio.agent.phasepaint import Studio

studio = Studio()
mail = studio.open("letters", example="mail")
change = mail.propose("Name the sorter", [{"id": "worker", "set": {"text": "Sorter"}}],
                      protect=["inbox"])
print(change.inspect(cue="retry", snapshot="valid")["objects"])
assert change.review()["review"]["cues"] == ["normal", "retry", "drain"]
saved = change.accept(actor="synthetic", reason="Checked all three cues")
(studio.home / "letters.html").write_bytes(saved.export("portable"))
PY
```

## Continue or transfer

- `studio.generate("night", "A passing train", flakes=10, light="#ffdb99")`
  runs the local station recipe. The brief records intent.
- `project.export()` returns editable source. Create a separate structural
  project with `studio.open("copy", kind=project.kind, source=source)`.
  Use `studio.open("transferred", bundle=project.bundle())` to transfer
  project history. Keep bundles private because they include alternatives.
- `project.history()`, `project.corpus()` and `project.bundle()` read the
  whole project. Inspect, review, render and source exports stay pinned
  to the handle's revision. Render returns bytes. Review returns the
  CLI result including the report and any inline image.
- Mutations carry the original revision and digest. On `StudioError` for
  stale work, reopen, inspect the new head and create a fresh proposal.
  Use `change.reject(reason="...")` to record a rejected alternative.
  Accept, undo, restore and branch return new project handles.

Run `python3 -m unittest studio.agent.test_phasepaint -v` for the process
boundary, protections and recovery checks. Use `Studio(node="/path/to/node")`
if the Node executable is outside PATH.

## Inspect both light sources and keep the player separate from editable source

```python
from pathlib import Path
from studio.agent.phasepaint import Studio

studio = Studio()
scene = studio.generate("halt", "The last train", recipe="night-train", flakes=0)
stacks = scene.inspect(pixels=[[36, 60], [74, 55]],
                       phases={"train": [5, 12], "weather": [0, 4]})["samples"]
print([(s["visible"], s.get("lightTest")) for s in stacks])
Path("halt.html").write_bytes(scene.export("player"))
print(scene.export("living")["version"])
```

`scene.bundle()` retains the editable composition and decisions. For a provider proposal use [queue_mask and mask_job](jobs/).

## Images from another tool

Read [From a PNG to a moving painting](inputs.md) for a runnable example. `studio.import_plate` takes PNG bytes or a local `pathlib.Path`. It returns a project and a report including preview bytes. `project.lift` first returns a writable mask. Supplying the request digest and a replacement produces a pending proposal. `project.fit_motion` takes phase and PNG pairs over a clean background and can request an additional phase in `next`. Keep the clean plate, pose count and all previous observations fixed between calls. When either method returns `status == "fit"`, review `result["proposal"]` before deciding.
