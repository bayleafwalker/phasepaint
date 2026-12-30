# A letter in transit

[Drawing desk](index.html) · [Reader](reader.html) · [Research programme](../)

One drawing explains three routes through a sorting office. Change the name on
the blue box once. All three views pick up the new name and the arrows keep
their endpoints. Add a red pencil mark to the second view and it stays there.

The Inbox count comes from the [queue model](../queue/). The travelling dots
follow roads the author drew. Pause the dots and change **Queue simulation**
from **Retries** to **All valid**. At the same ten-second instant, 57 waiting
letters become zero. **No signal** leaves the label in place and shows
**Unavailable**. A host can also supply observations from a
[sampled recording](../recording/). Existing painting decoders need no changes.

## Try it locally

For a single offline file, run `node offline/desk.mjs` from
`experiments/materials` and open `offline/out/Drawing-desk.html`. Both
the editor and the queue recording control work from a cold start.
[The small kit](../offline/README.md) includes a talk to edit.

For the modular version, serve the public files on loopback from the repository root.

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [the desk](http://127.0.0.1:8080/experiments/materials/studio/).
Only the static HTML, CSS and JavaScript files are needed. The editor runs in
memory and works after disconnection. To start it again, keep the local server
available. No package install, account, model, font service or network endpoint
is needed for editing.

1. Choose **Try again**. In the **Object** menu choose Worker. Type a new
   name in **Text**, or double-click the label and type on the page. Return
   to **Delivery** to check the shared change. The name can contain multiple
   lines, combining marks, emoji or right-to-left text.
2. Return to **Try again**. Set **New objects** to **This cue only**. Choose
   **Ink** and draw under Wait. Use **Move** to pick it up. Adjust its colour
   or stroke width. Switch cues and back.
3. Pick the Wait → Inbox connector. Drag the clock while paused. Change the
   period in milliseconds, turn the moving mark off and on, or reverse its
   direction. Changing cues holds the same clock. A period controls the
   travel time of a mark along one arrow.
4. **+ Cue** adds a view of the shared layer. **Duplicate** also copies the
   current overlay and gives its objects fresh IDs. Both default to adding
   cue-local objects. **Copy to cue** gives one selected object an independent
   copy. Its original stays in place. The **All cues** or **This cue only**
   badge beside the Object menu identifies the object being edited.
5. **Present** hides the tools. Use the arrow keys to advance and Escape to
   return. **Print** takes a still of every cue at the same instant.
6. **Save drawing** downloads an editable JSON source. **Open** restores it.
   **Export reader** writes a single HTML file opening on the current cue.
   Double-click that file without an HTTP server. The separate
   [reader](reader.html) can open a source JSON without the editor.

Save before closing or reloading. The desk keeps up to 50 undo steps for the
open drawing. Opening a different file starts a fresh history. Downloads
contain the drawing, with no pending proposals, editor history or clipboard
contents. An exported reader also omits lock flags. The material remains
inspectable in its HTML. Treat every cue as public when sharing.

### Bind a count without writing code

1. Choose **Worker** in the Object menu. Under **Queue readout**, choose
   **Busy · workers**. The box still says Worker. Its readout shows 5 busy
   workers for **Retries**, 4 for **All valid**, and **Unavailable** when
   you choose **No signal**. Try changing its name to Sorter.
2. **Undo** and **Redo** apply to the binding like any other edit. Choose
   **Text only** to remove the binding. A locked object keeps its binding.
   The lock leaves the host free to update the value.
3. Save and reopen the drawing JSON. The label keeps its ID and signal
   reference. It stores no observation values. The desk starts the preview
   again at **Retries**. When using a fixed sample, a standalone HTML export
   opens on that sample. The reader can change it, view the full text under
   **Read labels and routes**, and print every cue with its sample named.

The two built-in snapshots each use 90 arrivals per second, five workers and
a 50 ms service time. The retry run has one permanently invalid letter per ten
and allows three attempts. The other run has valid addresses throughout.
Both are held samples of a simulation, taken after events at 10 seconds.

| Sample | Arrived | Waiting | Busy workers | Delayed | Done | Dead |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Retries | 900 | 57 | 5 | 8 | 764 | 66 |
| All valid | 900 | 0 | 4 | 0 | 896 | 0 |

The slider controls the travelling marks. Moving it cannot change the held
queue sample. The selector changes the observation without editing the
drawing or moving the animation clock. Ordinary drawings with no visible
bindings show no sample selector. No queue simulator ships in the reader.

### Preview a recording while editing

1. In the presentation choose **Drawn route** and find the queue state
   you want to examine. Expand **Drawing layers and sharing** and choose
   **Save recording for preview**. This saves a `.queue.json` file with
   the recording and the position you chose.
2. Open the drawing first. Choose **Open recording** under the canvas,
   beside **Queue simulation**. The control appears when a visible label
   has a queue readout. The run name and time replace the fixed samples.
3. Drag **Queue**, or focus the slider and use the arrow keys to step
   through the run in tenths of a second. **Reset** returns to the saved
   instant. Watch Inbox while changing cues, editing a label, or binding
   another readout. The lower slider and **Play** still control only the
   travelling marks.
4. **Close recording** restores your previous fixed sample. Opening another
   drawing or starting a new one also releases the recording. A broken
   replacement leaves the current view intact and shows the reason.

The recording stays in memory. Loading or scrubbing it leaves the drawing
revision and undo history alone. Save the drawing to keep your labels and
bindings. Keep the recording as a separate file to repeat the preview.
During preview the desk prints and exports with **No signal**, so no
recorded counts or run names accompany the drawing.

The desk loads [the recording reader](../host/capture.mjs),
[signal mapping](../host/signals.mjs) and [trace reader](../recording/trace.mjs)
at startup. After **Open recording** appears, you can disconnect and still
open a local file of up to 2 MB. Serve these three modules at their original
relative paths to enable the control. Hosting the studio directory alone
still supports drawing and the two fixed samples. A missing recording
reader can produce a 404 for the optional module at startup.

### Draw from scratch

Choose **New**. Place boxes, ovals or text by clicking for a standard size,
or drag to choose the bounds. A new text tool placement opens a native text
area. Ctrl or Cmd + Enter commits it, Escape discards the text change.
Drag an object or its square corner handle. Use the inspector for exact
position, dimensions, type size, alignment and language. The overflow warning
applies to the selected label. Enlarge it, shorten the text or reduce the size.

For **Connect**, choose the start and end objects on the page or in the Object
menu. An all-cue connector needs two all-cue targets. A cue-local connector
can use any two distinct shapes visible in that cue. Remove attached connectors
before deleting a target. A locked object can still be selected. Unlock it
explicitly before editing. A locked link still follows its endpoints.

To work from the keyboard, tab to a placement tool and press Shift + Enter.
Use the geometry fields for precise layout. With the canvas focused, press
arrows to move by one unit, Shift + arrows for ten, Enter to write and Delete to
remove. Use Ctrl or Cmd + Z for undo, add Shift for redo. Text controls retain
their native keyboard handling. Freehand strokes require a pointer.

## Review a change from another tool

Open **Review a proposed edit** and choose **Use selected object**. That gives
you a starting proposal for the current drawing and revision. You may instead
paste data from a person, a script or an assistant. For the unedited example
this single transaction changes the shared label and one connector.

```json
{
  "drawing": "mail",
  "revision": 1,
  "edits": [
    {"id": "worker", "set": {"text": "Sorter"}},
    {"id": "deliver", "set": {"period": 2200}}
  ]
}
```

Preview holds the clock and shows both pictures and the old and new values,
including the affected scope. Apply accepts the whole change as one undo
step. Discard leaves the drawing alone. A stale revision, wrong drawing ID,
duplicate target, locked target, invisible target, invalid value or unknown
field rejects the transaction. Undo and redo advance the revision so an old
proposal cannot quietly reapply in that editing session.

An edit can change label text, size, alignment, language and colour. A link
allows colour, period, motion and reversal. Ink allows colour and width. No
proposal can edit the model, bindings, geometry, target IDs, locks or cues. The protocol
takes up to 32 edits. Revisions are a local concurrency check. Two independent
copies can reuse the same ID and revision, so always review the shown changes.
Anyone able to edit source JSON can also change the locks.

## Reuse a material

Serve the original modules together. Pass a container whose children belong to
the drawing and a time in milliseconds. Use a new drawing object when editing.
The host owns navigation, timing, clipping and animation scheduling.

```js
import { drawScene, validateDrawing } from './reader.mjs';
import { example } from './example.mjs';

const root = document.querySelector('#diagram');
const material = validateDrawing(example);
const sample = { waiting: { type: 'u32', unit: 'messages', value: 57 } };
drawScene(root, material, 'retry', 620, sample);
drawScene(root, material, 'retry', 840, sample);
drawScene(root, material, 'drain', 840, null);
```

`drawScene` returns the responsive SVG. The first call validates the input.
Time and signal changes update the retained nodes in place. A new drawing,
revision or cue rebuilds the tree. Jumping straight to a view does not depend on prior cues.
Positions use the fractional part of time divided by the link's period,
measured along the path length. The sample hosts start at 620 ms, honour
reduced motion by starting paused and stop visual timers while hidden,
outside the viewport, paused or displaying a still.

### Signal interface

Only text, boxes and ellipses accept a binding. The example uses this exact
optional property on the `inbox` object.

```json
{"binding":{"signal":"waiting","type":"u32","unit":"messages"}}
```

All three fields are required. No extra fields are allowed. The six public
signals are `arrived`, `waiting`, `busy`, `delayed`, `done` and `dead`.
The unit for `busy` is `workers`. All others use `messages`. Source files
with invalid bindings fail validation. Earlier drawings without bindings
remain valid.

Supply a plain signal map as the fifth argument to `drawScene`. A usable
observation supplies its own type, unit and integer value from 0 to
4,294,967,295. Unrelated signals and extra observation metadata are ignored.
Each call is a complete sample. Omitting the argument or removing a field
clears any previous count for that signal. A wrong type, mismatched unit,
fractional value or out-of-range value displays **Unavailable**. A valid
zero displays **0**. Decimal strings are never coerced to numbers.

The SVG group retains its `data-id`. Bound groups expose `data-signal`,
`data-available` and an accessible name with the original label, signal,
value and unit. A child `[data-readout]` contains the exact count or
**Unavailable**. A separate line keeps it visible even when the main text
clips. On very narrow shapes this line can extend outside the shape, so
leave space around small labels. Use an ordinary label for a static
annotation. Reserve a readout for a value the host can supply.

Every authored box, oval or text object is also exposed as `role="img"` with
its stable `data-id` and authored label, including objects without a binding.
Links replace that label with their endpoint route (for example, `Inbox →
Worker`); bound objects add the signal and current value or **Unavailable**.
Ink remains `aria-hidden` because its geometry is a visual annotation rather
than a second spoken description. The offline check exports a 375-pixel reader
and verifies these labels, the missing-signal state and the decorative ink
boundary after a cold start.

### Publish

To publish from an ordinary static build, run these commands from this folder.

```sh
node publish.mjs > letter.html
node publish.mjs mail.drawing.json retry > try-again.html
```

The first command uses the example. The second uses a saved source and an
optional opening cue ID. The exporter embeds trusted reader functions and
escaped JSON. Serve the original JavaScript modules directly for this
experiment. A minifier or bundler that renames the functions can break the
standalone export. A host enforcing an HTTP policy against inline scripts
should use the separate modules. In the HTML edition the document policy
blocks external resource loading.

### Source limits

The provisional JSON format is `phasepaint.drawing/1`. See
[the example](example.mjs) and [the validator](reader.mjs). The root has
an ID, revision, title, shared items and 1–24 ordered cues. A cue has an ID,
title, caption and its own items. Object and cue IDs are unique in the
document. Each is a lower-case letter followed by up to 62 lower-case
letters, digits or hyphens. The all-cue layer and one overlay are drawn
together in three passes. Links go behind shapes. Ink goes above both.

| Item | Properties beyond ID, type, colour and optional lock |
| --- | --- |
| `box`, `ellipse`, `text` | x, y, w, h within a 960 × 540 page, up to 2,048 UTF-16 code units, 12–84 unit type size, alignment and language tag |
| `link` | from and to IDs, direct or single-elbow route, 400–30,000 ms period, reversal flag and optional moving flag |
| `ink` | 2–1,024 ordered coordinate pairs, 1–24 unit width |

The palette names are pine, ocean, amber, rust, plum and graphite. The drawing
budget is 256 objects and 20,000 ink points total. The file loader caps source
JSON at 2 MB. Text uses browser shaping with local system fonts, explicit line
breaks, wrapping and automatic direction. Reader text and route descriptions
remain available in **Read labels and routes**, expanded on small screens.
A long label can clip. The transcript preserves its text. A very long caption
can change print pagination. Test the final fonts and paper size.

This subset has no arbitrary SVG import, embedded code, free-form styles,
grouping, obstacle avoidance, native text engine or live data binding. Ink
has no inferred meaning. Describe important pen marks in the cue caption.

## Reproduce the checks

Use Node 24. The browser check uses the repository's existing Playwright
development dependency and a local Chromium executable. From this folder run

```sh
node --test studio.test.mjs
CHROME="$(command -v chromium)" node check.mjs
CHROME="$(command -v chromium)" node capture-check.mjs
node sizes.mjs
```

The browser check creates its own loopback server and temporary files. Set
`SCREENSHOT` or `PDF` to an output path to keep a visual sample. The PDF
includes the edits made during the test.

The ten source tests cover scope and identity, duplicate cues, geometry,
transactions, stale and invalid proposals, malformed drawings, export
escaping and binding validation. They compare all 12 held counts with the
event model. The Chromium check compares 36 fresh SVG renders with retained
updates through an eight-hour time jump. It checks 17 absent or malformed
observations, zero and the maximum u32, retained node identity and a clipped
label at the bottom right corner of the page. It exercises editing, undo, resize,
native text, clipping, ink, a locked object, proposal review, source
round-trip, malformed input, a new drawing, a standalone offline file and
three PDF pages. It checks widths from 320 to 1,280 CSS pixels. No HTTP
requests were observed after disconnecting through the offline export checks.

The recording check opens a file after disconnection and compares all 171
waiting counts with the queue model. It exercises keyboard seeking, editing,
proposal review, rejected replacements, narrow layouts and the studio-only
fallback. It checks the source, print view and offline HTML for unintended
recording details.

These are functional checks in one browser. They do not measure an eight-hour
session, mobile power, typing speed or cross-platform type layout.

| Asset | Files | Raw bytes | Gzip bytes |
| --- | ---: | ---: | ---: |
| Shared SVG renderer and validator | 1 | 11,970 | 4,686 |
| Example drawing JSON | 1 | 3,035 | 943 |
| Standalone HTML with example | 1 | 23,101 | 8,396 |
| Separate reader with example | 5 | 25,023 | 10,287 |
| Editor with example | 7 | 71,811 | 25,706 |
| Editor with example and recording support | 10 | 78,478 | 28,601 |

These are alternative packages, with some parts shared. The table counts
file contents and sums independent gzip level 9 streams, excluding HTTP
headers, tests and documentation. A typical downloaded HTML file occupies
the raw size. The gzip column estimates a compressed transfer.
