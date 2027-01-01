# Local material proposals from plates

Use [the Python SDK](python.md) with the optional
[Studio dependencies](../requirements.txt). The client itself stays
standard-library only. From the repository root, call
`studio.agent.providers.discover()` to list prerequisites without importing
Torch or opening a checkpoint. Pass a local model directory to check the
presence of SAM files. Only an explicit `provider="sam2"` proposal loads a model.

| Provider | Required observations | Selection |
| --- | --- | --- |
| `connected` (default) | One opaque plate, 1–8 seed pixels | Four-connected fill within the per-channel tolerance of a seed |
| `difference` | Two aligned opaque plates | Pixels where any absolute RGB channel difference exceeds tolerance |
| `sam2` | Plate, seeds and a local model directory | SAM 2.1 tiny proposes components for the [existing Studio colour snap](../README.md) |

Use aligned RGB or opaque RGBA PNG paths or bytes, up to 1720 × 720.
`box=[left, top, right, bottom]` excludes the right and bottom edges.
`tolerance` defaults to 0 and accepts integers through 255. Optional
`allowed` and `lock` are aligned binary grayscale PNGs. White allows a
write in the former and forbids a write in the latter. The intersection
with the box is enforced after snapping. A lock constrains the result,
while colour connectivity can still pass through it.

## Direct a window

This example opens an editable copy with a new mask, then stages a
coverage change on that copy. The sash remains protected. Run the snippet
with Node 24 on PATH and the Studio Python dependencies available.

```sh
export PHASEPAINT_HOME=$(mktemp -d)
python3 - <<'PY'
import json
from studio.agent.phasepaint import Studio
from studio.agent.providers import discover, propose

print(discover())
studio = Studio()
scene = studio.generate("night", "Light in the waiting room", flakes=0)
frame = scene.render()
proposal = propose(scene.export(), frame, layer_id="lit-pane", color="#ffd886",
                   box=[14, 23, 18, 29], points=[[14, 23], [14, 26]])
assert not proposal["operations"]
copy = studio.open("pane", kind="painting", source=proposal["source"])
(studio.home / "pane.json").write_text(json.dumps(proposal))
upper = propose(copy.export(), frame, layer_id="lit-pane", points=[[14, 23]])
change = copy.propose("Keep the upper pane lit", upper["operations"],
                      protect=[[14, 25, 4, 1]])
print(upper["provenance"], change.id)
(studio.home / "pane-diff.png").write_bytes(change.render("diff", scale=4))
PY
```

A new ID requires an RGB colour and a free layer slot. It produces a
cropped static mask at the top of a cloned Living v2 scene. Review its
paint order around moving objects. For an existing static mask, omit
`color`. The output contains one typed coverage operation. Inside the
writable part of its existing rectangle the selection replaces coverage,
including deselection. Outside it every original coverage byte survives.
An empty selection or unchanged result fails. Geometry, bindings,
existing colours and unrelated layers stay intact. Use the source and
the project handle from the same revision. The SDK checks the revision
and digest when staging. Nothing is implicitly accepted.

Keep the proposal JSON with the editable work. Provenance records the
provider, prompts, hashes of decoded inputs, a source JSON fingerprint,
coverage hash and changed pixel count. For SAM it includes the local
model manifest, raw mask hash and model score. The source fingerprint
reflects Python serialization and is separate from the SDK revision digest.

## Resource and licence boundaries

All three run on local CPU with no service fee. Memory scales with pixels
and seed count. The connected helper also allocates its fixed demo mask.
The adapter code uses the repository MIT licence. Input rights remain with
the provider of each plate. The optional model requires the CPU packages
in [requirements-models.txt](../requirements-models.txt) and the four local
`sam/` files listed in [SHA256SUMS](../SHA256SUMS). Use
`provider="sam2", models="studio/models"` with the connected example.
[Studio inference](../inference.py) verifies the files before local-only
loading and configures process-wide offline settings and Torch threads.
Use a dedicated Python process if other work shares that interpreter.
Upstream model terms apply. The repository gives no precise SAM licence,
memory budget or standalone latency estimate. Missing prerequisites fail
the request. Choose a fallback explicitly.

Run `python3 -m unittest studio.agent.test_providers -v`. The tests use
real connected and difference proposals and a deliberately overbroad
synthetic model mask. They do not measure SAM accuracy or run its weights.
