# From a PNG to a moving painting

A generator, an artist or a renderer can supply ordinary images. Studio needs no connection to that provider. Import the clean plate or select a subject in a still. Keep the originals in your asset collection. The project keeps the editable paint, input digests and evidence.

## See the two workflows

Open **One boat, two ways** in the [offline examples](README.md#generate-an-offline-demonstration). Move the two sliders. The caption identifies the views that Studio saw. Choose **Lifted from one still** to hold all the water, or **Requested paint behind the boat** to see where new background paint can appear.

The [skiff exercise](examples/skiff.mjs) starts from the same 125-pixel selection in both cases. This is a controlled reconstruction with exact synthetic observations, a known silhouette and a reference background.

| Given | What Studio recovered | Independent check |
| --- | --- | --- |
| A still, the selection and eight offsets | A request for 76 background pixels. Three moving inks and six backing inks make the approved change. | A mock provider paints all 28,148 other pixels magenta. All eight frames match the original with the current held. |
| A moving clean background, eight synchronized views and a marked first frame | Both clocks initially explain the movement. Studio asks for current 1/8 with boat zero. The ninth PNG identifies the boat clock and all three inks. | All 87 unobserved combinations match the complete reference frame. Reopening repeats the comparison. |

The generator study does not call an image service. It tests recovery when the right samples exist. A real repair still needs inspection for bad paint **inside** the mask. Nothing here establishes a generator's quality on other artwork.

## Try it from Python

Run this from a checkout with the [local prerequisites](README.md). The script uses a clean reference from a second project to simulate a provider. You can substitute your own PNGs as bytes or `pathlib.Path` objects.

```sh
python - <<'PY'
from tempfile import TemporaryDirectory
from studio.agent.phasepaint import Studio

with TemporaryDirectory() as home:
    studio = Studio(home)
    art = studio.open("example", example="last-reach")
    still = art.render()
    clean = art.export("living")
    clean["layers"] = [l for l in clean["layers"] if l.get("clock") != "boat"]
    river = studio.open("river", kind="painting", source=clean)
    plate, report = studio.import_plate("copy", still, "Evening at the weirs",
                                        scene_id="pool", clocks=["current", "boat"])
    assert report["error"]["changedPixels"] == 0
    # The red cap occupies (99,82) and (100,82). Move it alone as a small probe.
    move = dict(brief="Lift the two-pixel cap", layer="cap", clock="boat",
                rect=[99,82,2,1], path=[[0,0],[1,-1],[0,-1]],
                protect=[[0,0,224,80]], checks=[dict(kind="driver", target="cap", clock="boat")])
    request = plate.lift(**move)
    assert request["status"] == "needs-backing"
    assert request["report"]["writablePixels"] == 2
    # request["image"] contains the writable mask. river.render() supplies the missing paint.
    answer = plate.lift(**move, request_digest=request["requestDigest"], replacement=river.render())
    change = answer["proposal"]
    assert change.verify()["ok"]
    assert change.render() == still
    edited = change.accept(reason="Only the cap moves in this probe", actor="synthetic")
    assert studio.open("reopened", bundle=edited.bundle()).digest == edited.digest
PY
```

For the whole skiff, the [executable exercise](examples/skiff.mjs) also includes the shadow, hull and oar. A controlled one-colour example with no silhouette is in the [lantern study](fitting/).

## Shared operations

Use `run("generate", args)`, `phasepaint_generate` in an editor session, or `node studio/agent/cli.mjs generate -` with JSON on standard input. Supply a short `brief` and project name for each call. Every `png` field holds canonical base64 inside the request. Server paths, file URLs and data URLs are invalid. Python reads a local file before invoking the same CLI. These adapters do no network I/O.

### Import a plate

Create a new project with `recipe: "plate"` and `plate: {id, clocks, png}`. The scene `id` and 1–8 clock names are lowercase Living slugs. The result includes a project handle, a PNG preview and a report. A duplicate project name fails. Keep the returned `revision` and `digest` for subsequent edits.

The [decoder](plates/) accepts an opaque 8-bit RGB or RGBA PNG of up to 4 MiB, 4,096 pixels per side and 4,194,304 pixels total. It ignores ancillary profile and orientation data. The default preserves stored RGB values. Each distinct colour becomes one layer, so separate marks sharing that colour move together until selected more narrowly. The most common ink fills a solid base. There is no inference of hidden surfaces or material identity.

Explicit `size: [maxWidth,maxHeight]` enables nearest-neighbour reduction. Explicit `colors: 12` permits palette reduction. Inspect `report.originalSize`, `size`, `processed` and `error`. Error compares the palette against the resized raster. The final canvas can contain up to 262,144 pixels and 64 inks, subject to the 16 million layer-pixel ceiling. Leave free layers for motion and backing.

### Lift selected paint

Use `recipe: "lift"` with the current `revision`, `digest` and a `lift` object.

- Supply `id`, `clock`, `rect: [x,y,width,height]` and a `path` of 2–384 integer offsets. Start at `[0,0]`. Each translated rectangle must fit. Optionally supply `coverage` as base64 of one row-major byte per pixel in the rectangle, 255 selected or 0 clear. An omitted mask selects the entire rectangle.
- Use `protect` for named layer definitions or rectangles whose visible pixels must stay fixed. Use [checks](checks.md) for expectations about the proposal. Studio supports static, opaque Living v2 paintings here.
- The first result has `status: "needs-backing"`. It contains a full-sized mask PNG. White means that some pose exposes a selected pixel and the location is writable. Black means keep the original backing. Use the pinned `sourceView` with `render` for provider context. No proposal exists yet.
- Supply the **same request** with `lift.requestDigest` and `lift.png` added. Pass an opaque replacement of the original dimensions. The [cut](plates/lift.md) copies only the permitted samples. A moving mark crossing a protected pixel still fails the all-pose comparison. All existing static definitions remain editable below the new backing and pose layers. If you later change the path to expose more paint, repeat the lift from the original still.

### Fit supplied motion

Use `recipe: "translation"` with the current `revision`, `digest` of a clean painting and `motion: {id, slots, observations}`. Optional `protect`, `checks` and `selection` also live inside `motion`. Python calls `project.fit_motion(brief, layer=..., slots=..., observations=[(phases, png), ...])`.

Each observation is `{phases, png}`. Supply every clock as an exact fraction in [0,1). The clean scene renders at each vector, so its background may move. Supply 1–768 observations of matching native size, up to 4 MiB of PNGs and 16 million sampled pixels altogether. Choose a known 2–384 equal-duration slots per turn.

- Without a selection the fitter finds a single constant-colour stencil. A matching ink anywhere on the clean plate makes ownership ambiguous.
- With `selection: {rect, coverage}` in the first image, multiple inks can move together and can match the background. Every changed pixel must belong to the selection translated by the same integer offset. The first image can be at any slot. A rare changed colour narrows the possible positions. Studio tests the full selection at every remaining candidate, with a cap of 16 million visits. If two positions match, it declines the fit.
- For `ambiguous` or `incomplete`, obtain the image at `next`, append it and resubmit all observations. For `unsupported`, inspect `reason`. Studio never invents missing poses. A changing silhouette, rotation, transparency or noisy video usually calls for a different representation.

### Decide and reopen

Both `lift` and `translation` return `status: "fit"` and a pending proposal on success. Use `review` with the proposal ID, look at the proposed change and test other moments before deciding. Python returns a `Proposal` in `result["proposal"]`. Authored expectations must pass for acceptance.

Bundles contain no original PNGs. The initial plate note pins the input file digest and the resulting editable source. Confirming the original import requires the separately held file. For translation the receipt records phase vectors and RGB digests. Acceptance and bundle replay re-render them and repeat the fit, including driver identification. For a lift, replay derives the allowed mask and reconstructs the sanitized background from the static additions, then cuts the original ink again. Digests detect inconsistent inputs and decisions. They cannot establish who supplied an image.
