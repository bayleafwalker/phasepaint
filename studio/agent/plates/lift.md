# Move paint from a still image

The [pure lift helper](lift.mjs) turns a selected foreground and an authored path into a request for the paint that will show through. Supply that paint to get ordinary Living v2 `addLayer` operations. The helper does no file access, image generation or project writes.

```js
import {lift} from './studio/agent/plates/lift.mjs'

// rgb is the full original frame of an opaque, static painting.
const input = {
  rgb, width, height, baseLayers: scene.layers.length,
  id: 'sail', clock: 'wind', rect: [12, 8, 24, 16],
  path: [[0, 0], [1, 0], [2, -1], [1, 0]]
}
const request = lift(input)
// Fill request.coverage in a full-frame copy of rgb to make replacement.
const {operations, report} = lift({...input, replacement})
```

Both RGB buffers are tightly packed row-major RGB8 `Uint8Array` values. The rectangle is `[left, top, width, height]`. Its optional `coverage` is canonical base64 of one 0 or 255 byte per local pixel. At least one pixel must be selected. Supply a new layer ID, an existing clock name and 2–384 integer translations relative to the original, starting at `[0,0]`. Each offset moves the whole rectangle within the frame. Repeated offsets hold a pose.

The returned `coverage` is a full-frame binary Buffer. A byte is 255 precisely when its pixel belongs to the original selection and at least one translated selection leaves it uncovered. This includes pixels seen through moving holes. The original holes and the overlap that stays covered through every pose need no backing. Only requested replacement pixels are read. Unchanged pixels need no added mask.

The completed operations append cropped static backing masks followed by the moving inks. Each ink gets an exact colour and a common path. The most frequent foreground ink keeps `id`, with ties broken by ascending RGB value. Other IDs carry the role and ink colour. At the initial hold the foreground covers every added backing pixel, reproducing the original frame exactly. A still path or a completed edit with no visible change fails.

Apply the operations in Studio's structure mode over the same base. The project caller checks the base revision, existing IDs, clock membership, protections and review cost. `poseLayers(input)` returns just the foreground layers for [motion fitting](../fitting/). It accepts a nonzero first offset when the selected RGB frame anchors a different hold.

## Costs

`report` counts `selectedPixels`, `exposedPixels`, `poses` and `work` (selected pixels × distinct nonzero translations). The canvas limit is 262,144 pixels and 4,096 per side. Work is capped at 16 million visits. Supply the actual `baseLayers` count, default 1. The completed scene must fit 64 layers and 16 million full-canvas coverage bytes.

`foregroundLayers` and `backingLayers` list IDs. The completed report gives `operationCount`, `operationBytes` for compact JSON, `maskBytes` for new cropped coverage and `renderBytes` for full-frame coverage including the base. The backing list and final costs stay null until the replacement is supplied.

Run `node --test studio/agent/plates/lift.test.mjs` from the repository root with Node 24 and Studio dependencies.
