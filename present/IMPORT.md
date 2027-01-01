# Bring a drawing into a show

In the [drawing desk](../experiments/materials/studio/README.md), choose
**Save drawing**. Keep the saved JSON for further edits. To include a
queue observation, save the recording at the desired time from the talk.
Choose **Open local files** in the presentation picker and select both
files, or drop them together. Choose how to use the recording.

- **Keep the saved reading** holds the saved count on every cue. Each cue lasts eight seconds.
- **Play the recording** creates one shared step track per bound signal. Counts change at the original 100 ms sample positions. The cues divide the run evenly with at least one second per cue for short clips. The last sample holds after the recording ends. Drag the recording bar to time-travel or select the counter to return to the saved sample.

Playback includes the full history of the bound counts in the exported files.
Only import data you intend to share. For a count above one million, a
recording too dense for the [show budgets](FORMAT.md), or a drawing with
no bindings, use the saved reading instead. An invalid recording is rejected
in either mode.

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
Pass `{replay:true}` as the third argument to animate the recording.
Pass a `Uint8Array` of UTF-8 recording JSON. A malformed capture fails
the conversion. A valid zero remains visible. The show contains the
displayed values but omits the capture name and recording payload.
Review the labels and counts before sharing.

Shared objects keep their IDs and persist
through cue changes. Local items appear only on their own cue. Connector
marks follow the independent animation clock. Arrowhead angles use
thousandths of a degree to avoid last-bit differences in trigonometry
between hosts. Elbow turns round to the nearest millisecond, and moving
marks require whole-millisecond periods.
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
