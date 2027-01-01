# Import an opaque background plate

The [offline importer](import.mjs) takes one PNG already in memory. It returns an editable Living v2 scene and a conversion report. It opens no files, fetches no URLs and stores no project.

```js
import {importPlate} from './studio/agent/plates/import.mjs'

const {source,report}=await importPlate({
  png:pngBytes.toString('base64'), // a Node Buffer
  id:'breakwater',clocks:['signal','tide']
})
console.log(report)
```

By default every RGB sample must survive exactly. The most frequent ink covers the entire canvas. Other inks become tight rectangles or cropped binary masks. Equal counts are ordered by ascending RGB value. Each `plate-rrggbb` layer groups all occurrences of its colour, including disconnected marks. Moving a mark reveals the underlying solid ink. The importer cannot infer hidden scenery or object boundaries. Clocks start unbound so you can attach motion in a later edit.

- Use canonical base64 for one fully opaque, 8-bit RGB or RGBA PNG up to 4 MiB, 4,096 pixels per side and 4,194,304 pixels total. Animation and transparency chunks are rejected. The decoder reads stored samples in raster order and discards metadata including colour profiles and orientation. `await readPlate(png)` returns `{width,height,rgb}` with tightly packed row-major RGB8 bytes at the original size.
- Supply a Living scene ID and 1–8 distinct clock names. Each is a lowercase slug of 1–48 letters, digits or hyphens, starting with a letter.
- Optional `size: [maxWidth,maxHeight]` fits the aspect ratio inside the box, rounding to whole pixels without enlargement. Nearest-neighbour sampling at pixel centres keeps the palette intact. Each limit is an integer from 1 to 4,096. Output is capped at 262,144 pixels.
- Optional `colors: 12` permits reduction to at most 12 inks. Values from 2 to 64 are accepted. Living also limits the product of pixels and layers to 16,000,000, allowing at most 61 inks at 512 × 512. If the exact palette exceeds the applicable limit, omission of `colors` makes the import fail. With permission the importer splits colour groups along their highest-variance channel and maps pixels to the nearest rounded group mean.

The report pairs `originalSize` with `size` and counts distinct inks in `originalColors`, `resizedColors` and `colors`. The flags `resized`, `quantized` and `processed` indicate actual changes. `error.changedPixels` counts changed pixels against the resized RGB raster before palette reduction. `error.meanAbsolute` and `error.maxAbsolute` measure absolute channel differences on a 0–255 scale across all RGB samples. A resized plate can have zero palette error. `inputBytes` counts PNG bytes, `pixels` counts output pixels, `maskBytes` counts cropped coverage bytes and `renderBytes` counts full-canvas coverage bytes for the reference renderer. `layers` lists IDs back to front.

Run `node --test studio/agent/plates/import.test.mjs` from the repository root with Node 24 and Studio dependencies installed.
