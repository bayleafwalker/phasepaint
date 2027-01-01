# Phasepaint Present · The last crossing

[Play the seven slides](https://kotona.app/phasepaint/) · [Open a painting](https://kotona.app/phasepaint/painting/) · [Read the experiment](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/#sorting-office) · [Results and limits](FINDINGS.md)

**Can an artist give a talk with the same painting they put on a wall?**
Stop the ferry on the first slide. Advance to the cabin windows. The boat
stays where you left it. Watch the water, switch the cabin lights off and
look below the hull. The reflected light goes with them.

[Last Ferry](../../experiments/living/ferry/) is an existing Phasepaint work.
Two new works ask harder questions of the same player.

* [The Last Collection](https://kotona.app/phasepaint/#post) gives the viewer
  time to count 57 letters. The lighthouse keeps turning. Move one step on
  the slider and eight slots empty. [How the rack works](post/).
* [Night Shift](https://kotona.app/phasepaint/#split) follows one envelope
  through two recorded histories. Choose **Compare outcomes**, then move on
  and run the two chutes separately. [Where the ticks come from](letter/).

## Start with a single drawing

[Which letter went first?](https://kotona.app/which-letter/) follows eight
envelopes on two belts. The counters matched at every sample. The orange
envelope still went from last to first. [See how the diagram works](counter/)
or [download the editor, recording exercise and six-file website](https://github.com/bayleafwalker/phasepaint/releases/download/present-readings-2027-01-01/Which-letter.zip).
Try turning scripting off. The first pickup and four captions still
tell the story. [See the cost of the reading view](counter/#what-if-the-player-script-never-arrives).

## Give a talk

Use the arrows, Page Up and Page Down, swipe across the picture or select
a numbered step. Space pauses the whole view. Individual holds survive a
global pause. Press F for fullscreen where the browser allows it. The
slide list includes **Inside the talk** on small screens. With reduced
motion on, press Play to start.

**Copy link** saves the last picture drawn, including the integer position
and hold state of each clock, the palette and the slide. Running clocks restart on
open. Pause first for an exact still. **Open painting** takes the artwork
out of the slide. On return the slide restores its crop.

## Make a version of your own

[Download the talk and editor](https://github.com/bayleafwalker/phasepaint/releases/download/present-readings-2027-01-01/Phasepaint-Present.zip)
to work offline, or follow these steps directly in the hosted talk.
The [download exercise](#package-the-talk-for-offline-use) includes a
second project that changes how many attempts each letter gets.
Try [the four-language harbour](cross/) to see the same artwork with new
captions and print a handout.

1. Set the ferry, wind and water on [slide three](https://kotona.app/phasepaint/#clocks).
   Open **Inside the talk → Make a copy**. Change the heading and caption.
   Keep the view and select **Add as next slide**.
2. Open **Edit this slide** from the same menu. Change paintings, choose
   a closer view or move the slide. To adjust clocks, preview, move the
   controls and open the editor again.
3. **Save project** keeps a small `.phasepaint.json` file. Choose **Open
   project** under **Inside the talk** to keep editing. Until saved,
   changes live only in this tab. Choose **Get offline editor** to take
   the full workshop and paintings with you in one HTML file.
4. **Offline HTML** makes one file to open directly. **Website ZIP** gives
   you a folder with relative links. Extract it, serve it at any path and
   send the link. Both contain the selected works, player, text, controls,
   handout and licences. Keep the project for future edits.
5. **Inside the talk → Handout → Print / PDF** prepares one landscape sheet
   per slide. Each picture uses its authored opening view. If the audience
   asks for a particular moment, save that view in a slide first.

**Save offline** also works without editing. It starts at the current view.
No drawing, recording or draft goes to a server. Select the public source
links only when connected.

### Change the recording without redrawing the rack

On [slide four](https://kotona.app/phasepaint/#post) choose **Make a copy**.
Expand **Queue recording**. Try **One attempt**, name the slide and
choose **Add as next slide**. The first run allowed three attempts. The
second empties the waiting rack at the cost of more dead letters. An empty
rack alone cannot tell you whether the letters were delivered.

The two downloadable examples match the [queue kit](../../experiments/materials/README.md#edit-the-slide-against-its-own-data).
Use either of its `.queue.json` files directly. The reader validates the
recording, takes the first eleven seconds of waiting counts and rejects
any selected sample beyond the sixty available slots. It never silently
clips a count. Each edited slide keeps only those 111 numbers. Titles
and captions are yours to check against the new reading.

The [editable project](project.mjs) references the built-in views and the
SHA-256 of each painting it needs. It can select positions, holds and ink
variants. It cannot change a path or supply programs. Keep the matching
offline editor with the project to carry both to an unconnected computer.

## Inspect one frame

[Hold the ferry at a quarter turn](https://kotona.app/phasepaint/#clocks/0.288h.0.0).
Open **Inside the talk → Inspect this frame**. The first clock reads 288 / 1152.
The ferry holds pose 8 of 32 and the event list includes `east-turn`.
The water drives two sets of layers, one with six poses and one with eight.
Close the panel, let the water move
and open it again. The values come from the last frame drawn when you opened
the panel. Reading them does not advance a clock or deliver an event.

## What does the picture say?

On the [first pickup](https://kotona.app/which-letter/#first), use the
upper slider to move to the end. Its accessible value identifies the
envelope in the window. The lower belt still holds B8. In the handout
the second sheet keeps the original B1 and B8 comparison. Save a new
view first if you want to print the changed picture.

A [work](counter/score.mjs) can give a track an `eventText` dictionary
that pairs event names with sentences. The [player](time.mjs) reads the
active names for the frame being drawn. It uses a view's `alt` for a
crop, selects the description for the current palette and reads bound
values after applying the slide's recording. When a pickup ends, its
sentence disappears. The handout asks for the same information at each
authored cue. These descriptions belong to the edition. Existing
paintings and editable project files work without any changes.

These are author-written descriptions of selected features. They do
not describe every intermediate movement or translate a new caption.
The canvas is outside the live region. An animation should not read a
new sentence aloud at every change of pose.

## What is shared?

The [native compiler](../../blood-native/life/) emits ordinary LFB1
programs. Phasepaint Present and Phasepaint Player call the same
[Phaseblood engine](../../ARCHITECTURE.md) through the
[common reader](../../experiments/living/lifeblood/program.mjs).
Lifeblood selects poses and events. Phaseblood also composes the pixels.
One WebAssembly module carries both functions.
Each open work gets private memory. A document fetches the Wasm bytes once.
[Embed a living diagram](../../EMBED.md) without the presentation controls.

| Part | Responsibility |
| --- | --- |
| [Artwork](talk.mjs) | Masks, ink, layer order, paths, clock periods and event membership live in the compiled painting. |
| [Playback](time.mjs) | Measure elapsed time, apply holds, bind a recorded value to a phase and estimate when the next pose might change. |
| [Projector](projector.mjs) | Keep the loaded works across slides, stop scheduling when hidden and select a crop of the returned RGBA buffer. |
| [Slide host](stage.mjs) | Titles, text, controls, navigation, reading order and links. |
| [Embedded figure](figure.mjs) | Run that same reader in a module worker. The article requests a frame only when visible or edited. |
| [Publisher](build.mjs) | Check the cues, copy the programs and engine byte for byte, generate static preview images, split the optional tools and list every file. |

A slide is a view of a work. For example, this cue holds only the first
clock. The other clocks keep their previous state.

```js
{
  id: 'questions', work: 'station', chapter: 'Recorded data',
  title: 'How many are waiting?', body: 'Count the empty spaces.',
  vector: [[100, false]],
  controls: [{tracks: [0], cue: 100, cueLabel: 'Jump to 10 s'}]
}
```

The sample number selects 57 from the verified recording. The input turn
is 57/61. Each of the six shutters is part of the drawing. The host never
places an envelope or decides which way a letter travels. The sorter uses
the [event ledger](../../experiments/materials/event/) for exact times and
ordinals. Its 32 poses spread out the decision for the audience.

## Build and serve

From the repository root with Node 24, use a fresh destination.

```sh
npm ci
dir="$(mktemp -d)"
npm run build:stage -- "$dir/site"
python3 -m http.server 8024 --bind 127.0.0.1 --directory "$dir/site"
```

Open [the talk](http://127.0.0.1:8024/) or [the painting](http://127.0.0.1:8024/painting/).
The publisher needs Node. Visitors need a modern browser with WebAssembly,
Canvas 2D and gzip DecompressionStream. No player install, account, remote
font, third-party script or application service is required. There is no
service worker. Use the single-file export for disconnected playback.

On a static host serve JavaScript modules as JavaScript and Wasm as
`application/wasm`. Serve the `.qfp.gz` files as intact gzip files. An HTTP
`Content-Encoding: gzip` on these already packed bytes would remove the
program wrapper before the reader sees it. Only the files in `assets/`
have versioned names and can take long immutable cache lifetimes. Keep
the directory structure, both entry pages, licence and edition together.
Serve the exported ZIP's plain filenames with revalidation.

The hosted edition and website export accept the following policy.

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
```

For a figure, send the [worker](figure.mjs) a book containing the engine
descriptor and a one-element works list from `edition.json`, with `at: 0`.
Send subsequent `{at}` times in visible milliseconds. Use `position` and
`play` to scrub or run the first clock. Each reply includes the pixel
buffer, current view, picture description in `alt`, optional first-clock
`detail` and delay to the next possible pose. Keep one
outstanding draw, coalesce scrubs and stop requesting frames off screen.
See [Kotona's figure](https://github.com/bayleafwalker/kotona.app/blob/main/src/components/PhasepaintFigure.astro).

## Reproduce the checks

Use a local Playwright-compatible Chromium and Python 3. Set `PLAYER` to
include native comparisons. The proof directory also requires Poppler's
`pdfimages`, `pdfinfo` and `pdftotext`.

```sh
export CHROME="$(command -v chromium)"
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
npm run test:stage
node present/stage/check.mjs --out "$dir/proof"
node present/stage/verify-site.mjs --folder "$dir/site" --url https://kotona.app/phasepaint/ --kotona-search
node present/stage/check.mjs --url https://kotona.app/phasepaint/ --out "$dir/served"
```

The last two commands expect the same edition on the server. The first
checks every asset, cache behavior and MIME types. Omit `--kotona-search`
for a strict byte comparison. The switch permits only the [specific
metadata insertion we observed](FINDINGS.md#what-did-the-host-change)
at that origin. Any further difference fails. The last command opens
the talk in Chromium. On Kotona it also follows the article figure to
the slide, the painting and back, checking the cache and the pixels.
The [other browser checks](cross/) and [physical
display trial](device/) are separate so a headless run can never stand in
for a reading from the compositor or power meter.

### Package the talk for offline use

With the same tools and the fresh local build above, run

```sh
node present/stage/check.mjs --folder "$dir/site" --kit "$dir/Phasepaint-Present.zip"
```

The [packager](kit.mjs) starts with the editor downloaded on the first
slide. It checks every asset against the local edition, prepares three
editable projects and includes the single-file reader and website export.
Before saving the ZIP it extracts a copy, opens the projects and reader
offline and serves the enclosed website on loopback. The command refuses
an existing output file or a remote source. Use a fresh destination.

Extract **Phasepaint-Present.zip**. Open **Editor.html** and choose
**Inside the talk → Open project → Compare-attempts.phasepaint.json**.
Compare slides four and five at ten seconds. Reopen
**Original.phasepaint.json** to restore the seven-slide talk. Open
**Harbour.phasepaint.json** to try Finnish, Japanese, Arabic and English
captions. Each heading and caption follows its own writing direction.
Line breaks in captions carry through to the handout. Check print preview
for long passages, especially if you add many short lines.
To publish a copy, extract the eight files from **Website.zip** into
one directory on a static host. Readers only need a browser.

The [motion study](VIDEO.md) compares these paintings with H.264 and
lossless animated WebP. It measures the bytes a publisher could save
by choosing a fixed loop, then checks which poses survive the choice.
