# Letters after dark

Open a drawing in an article, ask a question in the middle of a talk, or
leave the painting running while listening to something. Each host has a
different reason to keep time. The drawing keeps its identity.

[Research note and interactive experiment](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/) ·
[Measurements and open questions](PROGRESS.md)

For the [queue kit](https://github.com/bayleafwalker/phasepaint/releases/download/editions-2027-01-01/Phasepaint-queue-kit.zip),
extract the ZIP, open `README.txt` and start in `Drawing-desk.html`.
The [lab](https://github.com/bayleafwalker/phasepaint/releases/download/editions-2027-01-01/Phasepaint-lab.zip)
adds a gallery of six offline experiments and four served examples.
Open its `index.html`. Both downloads and their checksums live with the
[project release](https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01).

This workshop combines editable SVG drawings and Phasepaint paintings.
It uses the shared program reader for three paintings and a separate
reader for two Listening Room works. For a diagram drawn entirely by
the same engine as the ferry, try [Night Shift](https://kotona.app/phasepaint/#split)
in [Phasepaint Present](../../present/stage/). The two workshops can
exchange queue recordings. Each has its own editable document.

## Run it

With Node 24, from the repository root, build a small static edition.

```sh
cd experiments/materials
node publish.mjs
node offline/bundle.mjs
python3 -m http.server 8024 --bind 127.0.0.1 --directory dist
```

Open [the talk](http://127.0.0.1:8024/materials/#retries), then
[the figure](http://127.0.0.1:8024/materials/figure.html#retries),
[the handout](http://127.0.0.1:8024/materials/handout.html) or
[the room](http://127.0.0.1:8024/materials/room.html).
Alternatively open `offline/out/Letters-after-dark.html` straight from disk.
It contains the talk, seven recorded runs, three paintings and the drawn
routes. There is no need to run an application service. Generated outputs
are disposable. Edit the sources outside `dist` and `out`.

At the **Retries** cue there are 57 letters waiting. Go to **One attempt**
and return directly to **Retries**. The counts come back. The painting's
phase continues. Prepare all views before disconnecting a served talk.
A figure reads only one run. The handout loads every run without a painting.
In **Drawn route**, the sorting office reads six signals from the same
recording. The moving dots are illustrations. Hold the ferry, seek to the
end of the queue, switch to **Recorded run** and press **Reset**. Both
views share that position. A missing reading says **Unavailable**.

### Edit the slide against its own data

Both the desk and the talk can cold-start disconnected. To make the
[desk](offline/desk.mjs) alone run `node offline/desk.mjs`. Its complete
editor is `offline/out/Drawing-desk.html`. The standing example and the
two fixed samples are part of the editor. Open a file to supply a different
drawing or a queue recording.

For a small kit with the two HTML files, editable drawing, two recorded
runs, licences and [exercise](offline/exercise.txt), use Node 24 and Python 3.
Run from `experiments/materials`.

```sh
node publish.mjs
node offline/field.mjs
```

Extract `offline/out/Phasepaint-queue-kit.zip`. You can start with the
included example files or save your own from the talk.

1. Open **Drawn route** and expand **Drawing layers and sharing**. Save
   the drawing for editing. Drag the queue to a time of interest and
   **Save recording for preview**. Each file has a separate purpose.
2. Open the drawing first in the [desk](studio/README.md), then its
   `.queue.json` recording. Choose **Worker** and change the name to
   **Sorter**. The arrows still meet the same object. Scrub or change
   **Queue readout** to test a different binding. Save the drawing.
3. Back in the talk choose **Open drawing**. A matching layer opens by
   ID. Pick a layer for this view or **Use on all views** if you started
   with a different drawing. **Restore drawing** undoes these overrides.
4. Choose **Download talk**. Open the resulting HTML on another machine.
   It contains all drawing layers, the mapping, the seven published runs
   and three paintings. It starts at the selected view's pinned time.
   The three small painting choices travel with the file. If you selected
   a larger scene, the offline file opens on Last Ferry.

If an optional painting fails after the talk has opened, the recording and
navigation remain usable. The browser harness in `host/edit-check.mjs`
corrupts one painting, observes the local failure notice, advances the queue,
and then recovers the same painting without reloading. The native handout
bundle makes the equivalent portable: `manifest.json` records each cue's
large-world seek, camera and RGBA digest, while an invalid recording is kept
as **Unavailable** and can be repaired by exporting to a new directory.

The desk's local recording is a preview. Neither a saved drawing nor an
exported reader carries that recording. The talk supplies its own data.
Inspect all layers before sharing. Text on a different cue is still part
of the drawing. Downloaded files are local until you share them.

To make that drawing the default for a static site, keep the source outside
`dist` and run the following from `experiments/materials`.

```sh
node publish.mjs --drawing=/path/to/office.drawing.json
node offline/bundle.mjs
```

The publisher builds the site and offline download in a temporary directory
before replacing `dist`. Errors during validation or bundling leave the
previous build intact. Publishing again without `--drawing` restores the
[default drawing](host/office.mjs). See the [walkthrough](acceptance/)
and [counter reader for C99](recording/FIFO.md).

### Bring the harbour and the waterfall

Build the two optional packs using the verified inputs and pinned Python
dependencies in [the harbour instructions](harbour/README.md). Then run
`node publish.mjs --harbour` to include them in the static edition. For a
full workshop run `node lab.mjs` instead. It builds the large edition and
adds the editor, history comparison, offline queue, standalone talk, drawn
route and a WebGL2 window onto two large procedural worlds. Serve
`out/Phasepaint-lab` or open its index for six direct-file examples.
The workshop ZIP at `out/Phasepaint-lab.zip` includes [One tick later](event/README.md)
and two independently verified event histories. Run `node acceptance/lab-check.mjs`
after packaging to exercise the extracted workshop.

### Put one figure on a page

Keep the published relative paths under `materials/`. Load the module once.
The source is a same-origin manifest. A view can be addressed independently.

```html
<script type="module" src="/materials/host/figure.mjs"></script>
<phase-figure src="/materials/runs/views.json" view="retries">
  At ten seconds, 57 messages are waiting and 66 are dead letters.
</phase-figure>
```

Use the `ready`, `sample` and `unavailable` events, change the `view` attribute,
call `seek(integerMilliseconds)` or read `positionMs`. Direct navigation
uses the cue's absolute pin. [The presentation](talk.json) keeps captions,
view names, focus targets and pins separate from [the rules](queue/model.mjs)
and [the recording](recording/FORMAT.md). The reader checks the version,
bounds, known signal order, worker limit and conservation of messages.
A failed load reports the missing view. The C99 reader checks the binary
structure independently and reads the same integer signals.

### Keep the room public and the library private

The default build has no station. A visitor can choose a local audio file
and press **Listen**. A file stays in the browser. The room has its own
painting clock, a history selector on compatible scenes, local pause and
optional UTC visual phase. UTC does not synchronise media buffers.

A publisher with permission to link a station can build with
`node publish.mjs --station=/path/to/station.json`. The example uses a
reserved domain. Omit `stream` for a link to the provider's own player.

```json
{
  "name": "Example station",
  "origins": ["https://radio.example"],
  "home": "https://radio.example/",
  "stream": "https://radio.example/live"
}
```

Use a stable, public HTTPS address. Every supplied origin and both URLs
become public. No tokens, personal paths, local services or signed links.
The room rejects credentials, queries, fragments and off-list origins.
Its generated policy allows direct media from the selected streaming origin
only, plus local media. The visitor initiates a connection. Check permission,
browser compatibility and the provider's behaviour on redirects. The room
has no proxy, audio capture, analysis, provider extraction or autoplay.

## Work on the parts independently

- [Queue](queue/README.md) has two FIFO lanes, a shared worker pool, an
  outage, classified failures, a branch cursor and individual message histories.
  [The sweep](queue/SWEEP.md) asks when a retry lands after recovery.
- [Drawing desk](studio/README.md) has native text input, geometry, ink,
  paths, undo, a protected source, reviewable edit proposals and a detachable
  HTML reader. The saved source remains editable offline.
- [Two histories](harbour/README.md) explores cancellation, propagation and
  late seeks with measured RGBA comparisons against the external reference.
- [Spatial explorer](spatial/README.md) compares bounded redraws with full
  viewport redraws and checks extreme world coordinates. It uses a deliberately
  bounded moving region over the trusted Night Mail plate.
- [Standalone talk](offline/README.md) checks cold offline starts, keyboard
  presentation and browser painting parity. A portable compiled edition is
  separate from its authoring tools.

## Check the build

Install the repository development dependencies once with `npm ci` at
the root. The following commands run from `experiments/materials`.
Use a C99 compiler and a local Chromium executable. Optional harbour tests
need their generated data for full coverage.

```sh
export CHROME="$(command -v chromium)"
export TEST_CHROME="$CHROME"
node --test */*.test.mjs
node publish.mjs
node check.mjs
node host/audio-check.mjs
node offline/bundle.mjs
node offline/check.mjs
node studio/check.mjs
node studio/capture-check.mjs
node studio/offline-check.mjs
node acceptance/field-check.mjs
node acceptance/check.mjs
node host/edit-check.mjs
node queue/browser.mjs
node spatial/render-check.mjs
node spatial/browser.mjs
node recording/bench.mjs
```

For the five paintings repeat `node publish.mjs --harbour` and
`node check.mjs`. Build the standalone offline file again after a change to
any of its inputs. To roll back a publication, restore the previous complete
static directory. Keep different revisions in separate directories to avoid
mixing new view descriptions with earlier recordings. No database or schema
migration is involved.

For the final cross-host check, run the browser recovery and native handoff
checks as well:

```sh
TEST_CHROME="$CHROME" node host/edit-check.mjs
CHROME="$CHROME" LIBGL_ALWAYS_SOFTWARE=1 node native-host/check.mjs
```
