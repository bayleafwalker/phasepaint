# Give a material a second life

For diagrams, see [Move a working queue into another diagram](drawing-material.md). The same library keeps drawing groups and painted layers.

Use a painted shape and its behaviour in a new composition. Here a distorted streak of window light on the snow becomes a reflection in harbour water. The lamp, receiver, clock and foreground come from the harbour. The shape, projection, attenuation and distortion offsets come from the station.

## Try it in two workspaces

Run at the repository root with the [Studio prerequisites](README.md) and Python 3.10 or later. Each Python SDK call uses a separate CLI process. This example keeps the projects in a temporary directory.

```sh
python - <<'PY'
from pathlib import Path
from tempfile import TemporaryDirectory
from studio.agent.phasepaint import Studio

with TemporaryDirectory() as home:
    studio = Studio(home)
    windows = studio.open("windows", example="platform")
    windows.remember("reflection-14", "streak", "Warm streak on wet snow")
    found = studio.discover("wet snow", scope="saved", preview="frame",
                            compatible_with=["indexed", "independent-clock"])
    entry, = found["materials"]
    print(entry["fields"], entry["dependencies"], entry["inputs"])
    brush = studio.capture(entry)
    assert brush["sourceDigest"] == windows.digest
    dock = studio.open("dock", example="harbour")
    move = dock.propose("Let harbour water catch the lamp", [
        {"op": "bindLight", "id": "lamp", "intensity": 1, "unlit": "#303749"},
        {"op": "useMaterial", "material": brush, "id": "gleam", "at": [1, 9],
         "clock": "tide", "source": "lamp", "receiver": "water",
         "before": "post", "occludedBy": ["post"]}
    ], mode="structure", protect=["post", [8, 0, 1, 12]])
    assert move.inspect(target="gleam")["target"]["material"]["source"] == "lamp"
    assert move.review(verifyPlayback=True)["playback"]["ok"]
    kept = move.accept(actor="synthetic", reason="Post protected through all phases")
    windows.forget("streak")
    second = Studio(Path(home) / "another-store")
    copy = second.open("canal", bundle=kept.bundle())
    assert kept.digest == copy.digest
    assert not second.discover(scope="saved")["materials"]
    dark = copy.propose("Extinguish the harbour lamp", [
        {"op": "set", "id": "lamp", "field": "intensity", "value": 0}
    ])
    assert "gleam" in dark.evidence["comparisons"][0]["changedLayers"]
    print(copy.digest, dark.inspect(target="gleam")["target"]["active"])
PY
```

The harbour exercise deliberately starts with a lamp driven by the tide. This example keeps its existing timing. A moving source and its distortion share a clock and pose count. To use different clocks for light and water, use a stationary emitter with independently driven distortion.

## Find and capture

| Call | Result |
| --- | --- |
| `discover` | Shipped examples by default. `scope:"saved"` searches the local library. `scope:"all"` returns saved materials first. Queries match every term in the description, key, member IDs, dependencies or editable fields. Use `editable:false` to find fully locked groups. |
| `history` with `action:"remember"` | Supply the current project, revision, digest, `target`, `name` and `description`. The name is unique within this project. A duplicate fails. |
| `export` with `format:"material"` | Supply a painting selection and `target`. Returns a `phasepaint.material/1` object with a layer, its control if any, the source digest and a checksum. A proposal can also supply the paint. |
| `history` with `action:"forget"` | Supply the current project, revision, digest and `name`. Only the local library entry disappears. |

Within one workspace, pass the card's `reference` directly as the `material` in a `useMaterial` operation. It pins the key, exact selection, donor revision and source digest. Studio resolves it when staging the proposal and saves a concrete copy in history. If a name disappears or points elsewhere, discover the material again. A staged proposal survives the donor's removal. Try the [direct queue example](drawing-material.md) or inspect the [one-project recipe](examples/retry.mjs).

For transfer between workspaces, export the actual material. Local example cards include `open` for a fresh donor project. Use the card's `inspect`, `preview` and `capture` arguments with the corresponding tools (`render` for a preview). For a saved card these refer to the accepted revision at registration, even after subsequent edits. Python's `studio.capture(entry)` checks the source digest. In JS use `(await run('export', entry.capture)).material` and check `sourceDigest` against the card. From a selected Python view use `view.export("material", target="lamp")`.

The `indexed` filter covers fully opaque example frames convertible with the [Living indexer](../../experiments/living/materials.mjs). Saved paintings qualify when a full plate guarantees coverage and the palette fits the indexer's memory budget even if every layer has a distinct colour. The card's `cost` describes one RGBA frame of the donor scene. Set `preview` to `frame` or `loop` to see the first match. Diagram examples have frame previews. Cards with the `drawing` capability support item capture.

## Place and inspect

Pass `useMaterial` in a `structure` edit with the exported `material`, a fresh `id` and `at` as the destination top-left pixel. Optional `before` places it behind another layer. Each painting card lists the required destination `inputs`.

* A plate or mask keeps its paint and shape. A bound emitter also keeps its unlit colour and intensity.
* A pose or ripple requires an existing destination `clock`.
* A reflection requires a bound `source`, a static `receiver` and an explicit `occludedBy` list, possibly empty. Supply a `clock` for distortion. [Lighting checks](lights.md) validate every pose against the receiving surface and layer order. A lantern can be bound in the same edit. A following `set` operation can adjust the copied layer or its binding. The [river recipe](last-reach.mjs) uses this to replace train motion with a short eddy.

The checksum detects accidental transfer damage. It cannot authenticate the origin. Studio validates the receiving composition before saving a proposal. A copied material becomes ordinary editable layers and relationships. The receiving bundle includes the operation and paint. The donor project, its history and the local library stay behind.

The library is host-persistent within `PHASEPAINT_HOME` and visible to local CLI, SDK and trusted stdio clients. Project-scoped HTTP sessions can export a material from their project and use supplied paint or public example references. They see only the built-in catalogue. They cannot resolve saved references or open new donor projects.
