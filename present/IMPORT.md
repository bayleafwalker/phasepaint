# Bring a drawing into a show

In the [drawing desk](../experiments/materials/studio/README.md), choose
**Save drawing**. Keep the saved JSON for further edits. To include a
queue observation, save the recording at the desired time from the talk.
Import that file along with the drawing. The recording’s saved position
determines the readings on **every** cue. To use a later observation,
save a new recording at that point and import again.

For a scripted conversion, run this from `present/` using Node 24. Omit
the last argument to show **Unavailable** on each bound shape.

```sh
node --input-type=module - Sorting-office.drawing.json Retries.queue.json <<'JS'
import {readFileSync, writeFileSync} from 'node:fs';
import {fromDrawing} from './import-drawing.mjs';
const [, , source, recording] = process.argv;
const drawing = JSON.parse(readFileSync(source, 'utf8'));
const show = fromDrawing(drawing, recording ? readFileSync(recording) : null);
writeFileSync('office.show.json', JSON.stringify(show), {flag: 'wx'});
JS
```

The browser API is `fromDrawing(parsedDrawing, captureBytes = null)`.
Pass a `Uint8Array` of UTF-8 recording JSON. A malformed capture fails
the conversion. A valid zero remains visible. The show contains the
displayed values but omits the capture name and recording payload.
Review the labels and counts before sharing.

Each cue lasts eight seconds. Shared objects keep their IDs and persist
through cue changes. Local items appear only on their own cue. Connector
marks follow the independent animation clock. Elbow turns round to the
nearest millisecond, and moving marks require whole-millisecond periods.
The drawing sits below the host’s heading on a 960 × 540 sheet.

The conversion uses the handout geometry and the desk’s six ink colours.
Boxes have square corners. Plain labels wrap on words with estimated
widths, collapse repeated spaces and may shrink to 10 drawing units.
Check the result in the target browser, especially bidirectional text
and font fallback. Editor locks and language tags stay
in the drawing. If a label cannot fit, widen its shape or shorten the
text. Shorten cue titles over 60 characters, captions over 180, show
titles over 80 and IDs over 48. Dense ink and many moving marks can
also exceed the [show budgets](FORMAT.md).
