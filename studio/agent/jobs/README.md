# Pull a mask proposal on a trusted workstation

A project session queues a request for a specific revision. A local
worker takes one explicit project and job ID and returns a binary
selection. Studio validates that selection against its original request
before staging a reversible proposal. The worker never accepts the edit.

Use Node 24, the [Studio setup](../README.md) and Python with the
[offline authoring packages](../../requirements.txt). Run from the
checkout root in a single shell. Each command below starts a new process.

## Tint a window

```sh
export PHASEPAINT_HOME=$(mktemp -d)
job=$(python3 - <<'PY'
from studio.agent.phasepaint import Studio

project = Studio().open("night", example="station")
queued = project.queue_mask(
    "Tint the upper pane", provider="connected", layer="pane", color="#ffd886",
    phases={"train":[0,1], "weather":[0,1]}, box=[14,23,18,29],
    points=[[15,24]], protect=[[14,23,1,1]], maxPixels=7,
)
print(queued["job"])
PY
)
python3 -m studio.agent.jobs.worker night "$job"
python3 - "$job" <<'PY'
import sys
from studio.agent.phasepaint import Studio

studio = Studio()
project = studio.open("night")
status = project.mask_job(sys.argv[1])
assert status["state"] == "staged" and status["provider"]["changedPixels"] == 7
candidate = project.proposal(status["proposal"])
print(candidate.evidence)
(studio.home / "diff.png").write_bytes(candidate.render("diff", scale=6))
assert project.inspect(pixel=[15,24])["visible"] == "window-14"
assert candidate.inspect(pixel=[15,24])["visible"] == "pane"
assert candidate.inspect(pixel=[14,23])["visible"] == "window-14"
PY
```

Open `$PHASEPAINT_HOME/diff.png` and inspect the submitted coverage.
Decide explicitly using `candidate.accept(reason=...)` or
`candidate.reject(reason=...)`. The job stays staged for provenance.
Use project history to read the proposal's decision.

## Request and result

The CLI, SDK and MCP generation operation use `recipe="mask"`.
The queue action takes the project, revision, digest, brief and
`mask` object. The Python helper supplies the matching handle.
Use an opaque painting at most 1720 × 720 and 65,536 pixels total.

- Set `provider` to `connected`, `difference` or `sam2`. Supply a
  complete named `phases` map of integer fractions in [0,1). For
  connected or SAM use one to eight seed `points` inside the box.
  Difference requires a second map under `alternate` and no seeds.
  For example, compare train turns [0,1] and [4,8] with weather held
  at [0,1]. Integer RGB tolerance defaults to zero.
- Set `box` to [left, top, right, bottom] with exclusive end coordinates.
  Optional `allowed` contains canonical base64 of one row-major byte per
  canvas pixel. Use 255 to allow a write and 0 to deny it. Optional
  `protect` holds up to 64 [x,y,width,height] rectangles. These always
  override the allowed mask. `maxPixels` caps changed coverage bytes.
- A new `layer` ID and `color` stage a structural addition above all
  existing layers, using the request box as the new layer bounds. For
  an existing static mask, omit colour. Its coverage is replaced inside
  the writable intersection with its own rectangle. That includes
  clearing previously covered pixels. All other bytes survive. Use an
  independent mask target rather than a derived reflection footprint.
- The worker receives a random claim, dimensions, one or two RGB
  frames, prompt data and a binary write boundary. A frame uses three
  bytes per pixel. The worker returns only the claim and one full-canvas
  binary selection in canonical base64. Studio rejects out-of-scope
  selection, malformed data, stale claims, unchanged or over-budget
  masks, and a revision or source digest mismatch. A within-scope result
  still needs visual review.

## Recovery and trust

Use `project.mask_job(job)` to read status. A failed or interrupted
worker leaves a claimed job. Use `project.mask_job(job, "retry")`
then start the worker again. Retry revokes the previous claim.
Use `project.mask_job(job, "cancel")` on queued or claimed work.
If the head advanced, cancel the stale job and request a new one
after reviewing the new revision. A lost finish response can be
recovered from status without staging a second edit.

The project-scoped HTTP runner withholds worker pull and finish.
This local CLI worker runs with access to the trusted SQLite workspace.
Use separate homes for distinct trust boundaries. No network listener,
cloud dispatch or polling daemon is installed. No job carries an
executable, pathname or URL for the worker to follow. For SAM,
only a local operator can pass `--sam-models PATH` on that assignment.
See [providers](../providers.md) for licence, verification and memory
limitations. The worker never downloads weights or changes providers.

Jobs persist on this host. A project bundle carries the staged edit and
its provider record. The original request and pending queue remain
local. Replay verifies the source link, layer, operation, coverage
digest and changed count. Request and RGB fingerprints describe what
Studio sent. They cannot establish who ran a model or its accuracy.

```sh
node --test studio/agent/jobs/mask.test.mjs
python3 -m unittest studio.agent.jobs.test_worker -v
```
