# Can a Phasepaint painting give a talk?

**Keep this path for illustrated talks, live diagrams and explanations
with independent motion.** The strongest result is reversible. Take
[the mail rack](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/#sorting-office)
from the article into [a slide](https://kotona.app/phasepaint/#post) and
then [out to a wall](https://kotona.app/phasepaint/painting/#station).
The same player draws the same envelope positions from the same file.
Leave the rack held during a question. The light keeps turning.

## Can an illustration open a talk in the middle?

On the [project page](https://kotona.app/projects/phasepaint/#evening-post),
take the upper belt to pickup eight. Keep the lower belt at pickup one.
Open [that view in the talk](https://kotona.app/which-letter/#first/p0.168h.14h).
The orange letter sits in both windows. The link carries two positions,
168/176 and 14/176, and two holds. The [check at two widths](proof/belts-project.json)
matched both pictures to the editor, before and after the move.

For the [first hosted edition](https://github.com/bayleafwalker/kotona.app/commit/9712177eacb65b1b5ab0561d139d145082982313)
we compared the [six exported files](https://github.com/bayleafwalker/phasepaint/tree/073d6c6157cbdcd64d7f5afc4db0dd3228327c81/present/stage/counter)
with their HTTPS responses. Five matched exactly. The HTML contained one
reviewed 458-byte insertion of search metadata. Chromium 159 fetched
[37,200 encoded body bytes](counter/hosted.json) on a fresh visit, including
151 bytes of host speculation rules. [Local playback](counter/loopback.json)
used 35,878 bytes. Both totals exclude headers. The folder occupied
70,399 bytes with notices. The article figure and the talk used identical
engine bytes at different addresses, so the browser fetched them twice.

All four hosted frames matched the offline reader. When the script was
blocked, the first pickup still matched the drawing pixel for pixel and
all four captions were readable. A fifth slide changed only the HTML.
The [print comparison](cross/#the-two-belts) exposed a separate gap.
The captions and images survived the trip to paper, but Firefox gave
all four pictures the same description.

## Can an event describe a picture?

The [revised edition](https://github.com/bayleafwalker/phasepaint/releases/tag/present-readings-2027-01-01)
uses the same 11,970-byte engine and four unchanged drawings. The
portable player now takes 19,667 bytes before compression. In the
[local six-file website](counter/readings.json), descriptions and the
link changes below took 292 additional body bytes. The browser fetched
36,170 in total. The [seven-slide version](proof/readings/loopback.json)
fetched 46,122 body bytes for its first view and 86,116 after visiting
all three paintings. These are local gzip results without headers.

1. An event active in the drawing can supply a phrase to the host.
   At the last pickup a reader gets B8 above and B7 below. Rewind just
   the lower belt and it can say B8 above and B8 below. The same
   [416 pairs of positions](counter/counter.test.mjs) now check text,
   event membership and pixels. [Two print engines](cross/#can-the-picture-explain-the-held-position)
   also preserved the descriptions on paper.
2. Comparing descriptions exposed a stale link. After returning to the
   rack at 49 letters and jumping to 57, a direct read of the link
   could still open 49. An ordinary click refreshed it, which hid the
   error. Explicit changes now refresh the link immediately. The test
   follows the destination to Player and back and compares all pixels.
3. A delayed animation callback exposed the opposite error. We advanced
   the browser clock two seconds inside a single task without drawing.
   Copying the ferry link used to select samples (288, 48, 288) on the
   three clocks while the displayed samples were still (0, 0, 0).
   The [projector](projector.mjs) now records when the last picture
   was drawn and uses that instant when sharing, editing and saving.
   A running clock advances again once the recipient opens the link.

## The harbour in four languages

The [source](https://github.com/bayleafwalker/phasepaint/tree/91b59151e034393b46784fa2d73382149e7c5a4f/present/stage)
and [publication](https://github.com/bayleafwalker/kotona.app/commit/35b385e88907cff0748bb84b5dde9fdf8a58e401)
keep the engine and three compiled pictures from the frame inspector
edition. A reader who opened the talk paid 54 additional body bytes
in these two runs. That difference includes the host's compression.

| Route in Chromium 159 | [Local body bytes](proof/harbour-loopback.json) | [Hosted transfers](proof/harbour-hosted.json) | Hosted body bytes |
| --- | ---: | ---: | ---: |
| First slide, fresh profile | 45,549 | 11 | 46,869 |
| Direct to the rack, fresh profile | 50,915 | 11 | 52,235 |
| Visit all three works, cumulative | 85,543 | 13 | 86,863 |
| Open the standalone rack afterwards, additional | 6,325 | 4 | 6,853 |
| Follow the article at 49 letters to the slide | — | 6 | 15,087 |
| Continue from that slide to the standalone painting | — | 3 | 4,192 |

Hosted totals include 151 bytes from the host's speculation request on
each navigation and exclude transport headers. The 11,970-byte Wasm
module took 5,365 bytes on the first visit. The article, slide and
standalone view shared a cached engine and painting. The selected
49-letter frame matched on each surface and after returning to the article.

The full static directory holds 230,459 bytes in 27 files, including
the editor and posters. [Over HTTPS](proof/harbour-kotona.json), 25
responses matched the public build exactly. The two HTML files each
had the [same 458-byte insertion](#what-did-the-host-change).

### Can another reader print the comparison?

Extract the [292,257-byte kit](https://github.com/bayleafwalker/phasepaint/releases/tag/present-harbour-2027-01-01)
and open `Harbour.phasepaint.json` in `Editor.html`. This 1,553-byte
project refers to two paintings already in the editor. Its four
captions use the reader’s own fonts. Two builds and the public download
agreed byte for byte. The original reader is 141,261 bytes, the editor
216,192 bytes and the eight-file website 117,588 bytes before ZIP
compression. It contains the same engine as the talk.

The [rehearsal](cross/) found that the original reader flattened the
Finnish and English line breaks and read the Arabic paragraph from the
left. Preserving breaks exposed another problem. At 201 characters,
the English caption switched to a compact layout. The adjacent Arabic
sheet used a larger picture. Both PDFs preserved every pixel, yet the
racks no longer lined up. The publisher now chooses a shared scale for
repeated views.

| Linux browser | Reported widths in CSS pixels | Printed or displayed handout |
| --- | --- | --- |
| [Chromium 159](proof/harbour-field.json) | 320, 960, 1,440 | A4 and Letter PDFs |
| [Firefox 162](proof/harbour-firefox.json) | 320, 960, 1,440 | A4 and Letter PDFs |
| [WebKitGTK 2.54.3](proof/harbour-webkit.json) | 480, 960, 1,440 | On screen |
| [WebKitGTK inside an iframe](proof/harbour-embed.json) | 320, 960, 1,440 | On screen |

Both print engines embedded fonts and rendered 16 pictures in total.
All channels matched [independent renders of the editable scenes](cross/field-views.mjs).
Both racks printed at 45 pixels per inch on both paper sizes.
Chromium listed Noto Sans CJK KR Thin in its PDF. Firefox listed
Regular and Bold. Text extraction, wrapping and direction passed in
their respective checks. The readers still need native-language and
other operating system reviews. The last slide needs a short vertical
scroll on the narrow screens. The test reached **Next** and checked that
the following slide opened at the top.

The [seven-slide rehearsal](proof/harbour-browsers.json) also checked
84 layouts. The [sustained playback check](device/RESULTS.md) records
failed attempts separately from complete runs.

## The frame inspector edition

The [1 January source](https://github.com/bayleafwalker/phasepaint/tree/c966c3f519019bae1ee80baccdfb0337c915d2ea/present/stage)
and [Kotona publication](https://github.com/bayleafwalker/kotona.app/commit/4de79c5dee71d69fb89c5f6dcd8229fc4b706085)
let a reader inspect the inputs and pose choices behind a picture.
[Hold the ferry](https://kotona.app/phasepaint/#clocks/0.288h.0.0) and choose
**Inside the talk → Inspect this frame**. At 288 / 1152, the cabin holds
pose 8 of 32 and `east-turn` is active. The water clock drives two sets of
layers, with six and eight poses. Change the cabin lights at a fixed time
to see which part of the picture the clock readings cannot explain.

The inspector uses [the same query as an embedding application](../../EMBED.md).
The [test](../../experiments/living/lifeblood/evaluation.test.mjs)
compares all 51 layer indices with the actual draw table. A timing-only
client saves one 65,536-byte Wasm page and one 51,200-byte JavaScript
array for this painting. It still downloads the full 11,970-byte engine.
The three painting files and engine are identical to the earlier edition.

The complete static directory holds 229,473 bytes in 27 files, including
the editor, article worker, posters and licence. [Over HTTPS](proof/current-kotona.json),
25 responses matched exactly. Each of the two HTML files had the same
458-byte search metadata insertion [described below](#what-did-the-host-change).

| Route in Chromium 159 | [Local body bytes](proof/current-loopback.json) | [Hosted transfers](proof/current-hosted.json) | Hosted body bytes |
| --- | ---: | ---: | ---: |
| First slide, fresh profile | 45,480 | 11 | 46,815 |
| Direct to the rack, fresh profile | 50,846 | 11 | 52,181 |
| Visit all three works, cumulative | 85,474 | 13 | 86,809 |
| Open the standalone rack afterwards, additional | 6,309 | 4 | 6,841 |
| Follow the article at 49 letters to the slide | — | 6 | 15,085 |
| Continue from that slide to the standalone painting | — | 3 | 4,180 |

Hosted totals include the 151-byte same-origin speculation response per
navigation. They exclude transport headers. The Wasm response was 5,365
bytes on the first visit. The article path at 360 CSS pixels reused the
engine and rack. The test compared all RGBA channels at 57 letters, at 49,
on both linked surfaces and after returning to the article.

The [local run](proof/current-loopback.json) saved a 140,899-byte offline
reader, a 216,149-byte editor and a 2,384-byte project. The test edit
produced an 83,222-byte website ZIP. [Firefox and WebKitGTK](proof/current-browsers.json)
also opened the three works with a single engine request, preserved the
held rack, advanced to 49 and reopened edits. These tests cover Linux
browser engines and the fonts installed there. They leave system font
fallback on other operating systems and a second artist's revision open.

The [original exercise](https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01)
starts on the original first slide. Two independent builds produced the
same 290,542 bytes. The kit includes a 140,853-byte single-file reader,
a 215,409-byte editor, two small editable projects and an 82,907-byte
website ZIP. The website contains eight files totalling 117,180 bytes.
Its player includes the identical 11,970-byte Wasm module. A fresh reader
doesn't need to download the editor or projects.

The [browser check](check.mjs) extracted the kit and opened each project
with networking disabled. At ten seconds, the original rack held 57
letters. The next slide showed an empty rack. Opening the original
project restored the seven slides. The reader and the extracted website matched
the expected rack pixels and opened all three works. The queue kit and
laboratory have [separate checks](../../experiments/materials/PROGRESS.md#1-january-2027--share-a-recording-across-two-workshops)
for the original SVG editing workflow.

## Earlier edition and measurement method

The following measurements describe the [source edition](https://github.com/bayleafwalker/phasepaint/tree/e077ffdc238c5c982cfc8ab575257f6add61b0d9/present/stage)
before the frame inspector was added. That edition uses LFB1 and the Phaseblood WebAssembly module, including Lifeblood. Its index SHA-256 is
`1b46428ccc76bf9291b49c0ff426e52c2dbba844ae1201c4e6e97a337dcab547`.
No opcode, slide primitive or parallel painting renderer was added.
The shared [program API](../../experiments/living/lifeblood/program.mjs)
now exposes Lifeblood's phase calculation for separate samples. The
[wallpaper and dashboard](../../experiments/applications/hosts/shared-player.mjs)
use the same call. Ordinary host code keeps time and handles the user
interface. The talk needs no queue simulator.

## What did a visitor receive?

In a fresh Chromium 159 profile on Linux, [the local server](check.mjs)
compressed text and Wasm with gzip level 9 and served the PNGs and
already compressed programs intact. [Request record](proof/loopback.json).
These are response bodies the browser received, excluding HTTP headers,
TLS, browser installation and the developer tools. A warm response with
zero transfer adds zero to the totals. A cold link uses its own profile.

| Path through the edition | Network requests | Body bytes | Decoded bytes |
| --- | ---: | ---: | ---: |
| First slide, cold | 10 | 44,831 | 77,223 |
| Direct to the rack, cold | 10 | 50,197 | 82,589 |
| All three works in one talk, cumulative | 12 | 84,825 | 117,217 |
| Open the rack alone after the talk, additional | 3 | 6,275 | 11,970 |

A cold talk includes the first painting, preview, Wasm, style, text and
controls. The first visit made zero external requests. The editor,
download writer and handout are on demand. The second and third works
added only their packed bytes. The separate viewer needed its HTML,
entry script and a poster. Its program and engine came from cache.

| Media | Grid | File bytes | Bytes after unpacking |
| --- | --- | ---: | ---: |
| Phaseblood Wasm | — | 11,970 | 11,970 |
| Last Ferry | 160 × 80 | 20,673 | 69,048 |
| The Last Collection | 256 × 128 | 25,477 | 73,728 |
| Night Shift | 160 × 80 | 14,517 | 55,180 |

These numbers measure files. They exclude the work buffers and per-work
Wasm instances. The complete static publication is 27 files and 224,989
bytes on disk, including manifests, artwork, licences, posters, editor
and export code. A saved HTML file at the rack took 139,252 bytes.
An edited website ZIP took 82,586 bytes. Titles, view settings and the
set of selected works change export sizes. A single file gives up shared
cache entries for a disconnected cold start.

For a fixed loop, a different medium can cost less. [The video
comparison](VIDEO.md) found that a four-second lossless WebP of the
57-letter rack took 10,324 bytes. The two-minute ferry took 548,606
bytes in the same format. The scene earns its keep when you need
multiple readings, different clock holds or a long combined cycle.

## Can an edit leave the machine?

An eight-slide project with both queue policies took 2,395 bytes. The
offline editor containing the paintings and that edit took 212,195
bytes. With networking disabled, Chromium reopened the project, changed
the binding and generated both a standalone reader and a working site.
The test extracted the ZIP, served it with a restrictive policy and
checked the revised heading and envelope pixels. Reducing the project to
just the two rack slides produced a 46,042-byte ZIP. Its six files are
the painting, engine, HTML, JavaScript, stylesheet and licence. Neither
the editor nor unused paintings went along.

## What did the host change?

On 1 January 2027 the [Kotona publication](https://github.com/bayleafwalker/kotona.app/commit/a66cae17f54a07d90e5c8eef543a717494954f8e)
served the ordinary static directory under `/phasepaint/`. The project
page and the queue note both link to it. Each figure uses a same-origin
module worker, keeping the site's normal document security policy.
The [static headers](https://github.com/bayleafwalker/kotona.app/blob/a66cae17f54a07d90e5c8eef543a717494954f8e/public/_headers)
permit the Wasm engine on this path and long-lived caching only on
fingerprinted assets. The release needed no new binding or frame service.

[The HTTPS inspection](proof/kotona.json) compared all 27 response bodies
after HTTP decompression. The manifest and all 24 non-HTML assets matched
byte for byte. Each HTML page acquired the same 458 bytes immediately
before the icon. These are four [Search for Agents metadata elements](https://developers.cloudflare.com/ai-search/how-to/search-for-agents/).
Removing precisely that insertion yielded the published source in both
cases. There was no change to executable code, the slide descriptions
or the paintings. The comparison records both received HTML digests.
It would be wrong to report identical HTML or to infer measured billing
from the asset layout.

Chromium also made a separate request to `/cdn-cgi/speculation` on
the same origin. It added 151 body bytes per navigation in [the
hosted run](proof/hosted.json). The totals below include it. Compression
varied slightly between requests. The Wasm response on the first slide
was 5,365 bytes, expanding to 11,970.

| Published path | Transfers | Body bytes |
| --- | ---: | ---: |
| First slide, cold | 11 | 46,152 |
| Direct to the rack, cold | 11 | 51,470 |
| All three works in one talk, cumulative | 13 | 86,146 |
| Open the rack alone after the talk, additional | 4 | 6,811 |
| From an already open article to the 49-letter slide | 6 | 14,476 |
| From that slide to the standalone painting | 3 | 4,150 |

At 360 CSS pixels, entering from the article reused both the program
and engine. The test read the original 57 slots, advanced one sample,
followed the link at 49 and compared the whole RGBA image at every
stop, including the trip back from the wall. It passed. The cost of
the surrounding article is outside the last two rows.

## What did a physical display do?

On a 143.975 Hz Wayland output the rack held 57 letters across 9,584
canvas writes in 601.838 seconds. Ten measured minutes contained
8,655 changes to the pixels, 9,571 compositor presentations and
16.91 browser CPU seconds. The longest interval between presentations
was 201.4 ms. Complete pauses produced zero writes or presentations.
The [separate display and offscreen reports](device/RESULTS.md)
explain those different counts and why a hidden window failed the trial.

The Radeon board averaged 50.31 W during the hold and 49.81 W in
the pauses. The estimated 30.19 kJ for the ten samples includes other
GPU activity. Neither software counters nor this shared board meter
establish optical timing, whole-machine energy or a power advantage.

## What could have gone wrong?

* **A second engine arrives.** Early preload experiments produced two
  Wasm requests on some browsers. Removing the preload left one on
  Chromium, Firefox and WebKitGTK. The site also checks equality with
  the engine in [River Hours](https://kotona.app/paintings/river-hours/).
* **A frozen lamp looks like a correct hold.** [The rack tests](post/scene.test.mjs)
  count actual marks for all 171 observations and check light and
  reflection landmarks. Forcing a wrong count or a frozen beam fails.
  The talk carries the first 111 observations, through the drain.
* **A replay invents evidence.** The last sort starts at tick 19,640.
  Both runs reach its completion at tick 19,820 and event 1,591. Recovery
  one tick later changes the outcome. The [ledger check](letter/letter.test.mjs)
  rejects rounded recovery and compares the two branches across all
  1,024 pose pairs. Diagram distance and replay speed illustrate the
  sequence. Only tick and ordinal express event timing.
* **Leaving the page loses a change.** A delayed ZIP export used to put
  its older edit back over a new preview. The editor now applies the
  change first and exports a private copy. [The browser check](check.mjs)
  holds the download open across a second edit and checks both versions.
  It also interrupts the engine request, retries and compares the pixels.
* **A PDF moves a label.** Chromium 159 and Firefox 162 each printed seven
  pages on A4 and US Letter. All 28 extracted RGB images matched the
  corresponding browser canvases. A full-size Japanese edit initially
  pushed the credit onto an eighth sheet in Firefox. A smaller picture
  on dense sheets kept the 80-character title, 420-character caption
  and credit together on both paper sizes.
* **A browser result stands in for a platform.** [Firefox and WebKitGTK](cross/)
  ran under Xvfb on Linux with software rendering. They exercised seven
  slides at six window sizes each, cold links, independent motion, mixed
  scripts, saved edits and direct-file playback. In both, a
  [second trial](proof/browsers.json) reopened the offline editor with
  the one-attempt recording, a revised Japanese title and caption and
  no external files. All 14 additional Firefox print images matched.
  Firefox reached 320 CSS pixels. GTK's minimum was about 429.
  Safari, mobile browser file handling and other operating systems
  remain open.

## Where the boundary lies

A clock can hold, seek, loop or take a value from a recording. The native
program chooses poses, compositing and events. New changes to a drawing
belong in the painting source. A slide can change a crop or palette,
add an explanation and group controls. The label layout, accessibility
tree and print pagination belong to the browser. The editor handles
reordering, captions, queue readings and clock settings for available works. It does
not import an office document, lay out arbitrary drawn shapes or round
trip an exported reader as an editable project.

A sampled queue value cannot answer a question about event ordering.
A recording with only the final counts cannot support the sorting
diagram. The [independent policy replay](../../experiments/materials/event/README.md#independent-policy-replay)
is separate from diagram playback. Likewise byte counts cannot establish
energy, smoothness or visible presentation. See the [display protocol](device/).

The [authoring trial](../ASSESSMENT.md#can-one-painting-move-between-hosts)
asks whether an artist can replace the source drawing,
revise a binding and inspect a changed result without assistance.
The scripted edit and undo cases establish mechanical behavior. A trial
with another artist must include their own artwork and a second revision.
A feature that demands a second renderer should first prove a reusable
benefit to ordinary paintings.
