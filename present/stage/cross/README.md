# Cross-browser rehearsal

## Carry the same project between computers

Extract the [multilingual edition](https://github.com/bayleafwalker/phasepaint/releases/download/present-readings-2027-01-01/Phasepaint-Present.zip).
It includes [Harbour.phasepaint.json](Harbour.phasepaint.json) beside
`Editor.html`. The project contains text and cues for two existing
paintings. It has no executable code, fonts or extra artwork. Open it
through **Inside the talk → Open project**. Follow the [four-slide
checklist](../../ASSESSMENT.md#how-portable-is-the-print) on each host.
No developer tools are needed to play, edit or print the project.

For a repeatable Chromium run, use Node 24, the project dependencies
and Poppler's `pdfimages`, `pdfinfo`, `pdffonts` and `pdftotext`. Supply the path
to the extracted editor and a fresh output directory.

```sh
export CHROME="$(command -v chromium)"
node present/stage/cross/field.mjs /path/to/Editor.html /path/to/new-results
```

The Chromium check disables networking and takes screenshots at 320, 960 and
1,440 CSS pixels wide. Chromium reports the system fonts and glyph
counts it actually used for each heading and paragraph. Each run keeps
the editor and project hashes, screenshots, PDFs, extracted text and
font tables together. Each PDF should have four pages and each embedded
painting should match the corresponding handout canvas. The last two
racks must also print at the same scale. The check compares normalized
text, text direction, authored breaks, pixel values and the resolution
Poppler reports for each embedded image. It also checks for embedded fonts.
Inspect the printed text as well. A font name or a successful text extraction alone
cannot establish that every glyph is legible or in the right place.

The [first editor](https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01)
opens this project too. Use it as a negative control. Its captions
collapse the newlines in the Finnish and English slides. The Arabic
heading and paragraph inherit the direction of the surrounding page.
The first attempt at preserving line breaks changed the print scale
between the two racks. The English paragraph crossed the 200-character
threshold by one. The [handout](../handout.mjs) now groups repeated
views before assigning the compact layout. Keep the project as written
when reproducing this check.

### The two belts

The [diagram kit](https://github.com/bayleafwalker/phasepaint/releases/tag/present-readings-2027-01-01)
contains `Which-letter.phasepaint.json` next to `Editor.html`.
Extract both to the same directory. To repeat the four-sheet test
with this drawing, add `counter` after the browser name.

```sh
node present/stage/cross/field.mjs "$editor" "$out/belts" chromium counter
```

The [source rendering](field-views.mjs) uses the pickup order from the
event logs. Each clock has 176 positions. The four expected pairs are
(0, 0), (14, 14), (168, 168) and (168, 14). The test checks the actual
text of both pickup controls, every handout pixel and the scale of all
four pictures on each paper size. A test with the two last pictures
swapped would still count four orange envelopes in the windows across
the four sheets. Their positions matter.

In the [first hosted edition](https://github.com/bayleafwalker/phasepaint/releases/tag/present-evening-post-2027-01-01.2),
[Chromium](../proof/belts-field.json),
[Firefox](../proof/belts-firefox.json), [WebKitGTK](../proof/belts-webkit.json)
and [embedded WebKitGTK](../proof/belts-embed.json) opened the same
published editor and project. The 48 measured layouts fit without
scrolling. Chromium and Firefox printed all four sheets at 34 pixels
per inch on A4 and Letter. The source pixels matched all 16 extracted
images. Both browsers embedded Liberation Sans. Only Firefox tagged
the pictures in this trial. Every picture in those PDFs used the same
general description of the artwork, even when different envelopes
reached the windows. Matching pixels and captions missed that difference.

### Can the picture explain the held position?

The [next edition](https://github.com/bayleafwalker/phasepaint/releases/tag/present-readings-2027-01-01)
uses the active events, the palette and the actual recording sample
from each frame. It keeps both earlier projects. A sheet uses the view
authored on that slide, even if a reader just scrubbed to a different
pickup. The descriptions in these examples are English.

| Linux browser | [Harbour](Harbour.phasepaint.json) | [The evening post](../counter/) |
| --- | --- | --- |
| Chromium 159 | [Layouts and PDFs](../proof/readings/harbour-field.json) | [Layouts and PDFs](../proof/readings/counter-field.json) |
| Firefox 162 | [Layouts and PDFs](../proof/readings/harbour-firefox.json) | [Layouts and PDFs](../proof/readings/counter-firefox.json) |
| WebKitGTK 2.54 | [Layouts](../proof/readings/harbour-webkit.json) | [Layouts](../proof/readings/counter-webkit.json) |
| Embedded WebKitGTK | [Layouts](../proof/readings/harbour-embed.json) | [Layouts](../proof/readings/counter-embed.json) |

Both print engines preserved the pictures, accessible descriptions,
captions and headings of both projects on A4 and US Letter. Chromium's
print call requests tags explicitly. The [paper check](paper.mjs)
uses `pdfinfo -struct-text` to compare each figure's own text with the
handout. It also checks all 32 extracted pictures against the editable
sources and requires embedded fonts. WebKitGTK provided screen views
only. This does not establish a particular screen reader's behavior
or conformance with PDF/UA.

### Compare another host

The [Kotona browser test](https://github.com/bayleafwalker/kotona.app/blob/main/tests/browser/phasepaint-handout.spec.mjs)
downloads the same project in a browser and opens it in the served
editor. Keep `harbour.json`, `harbour-A4.pdf` and `harbour-Letter.pdf`
together. The [host check](host.mjs) compares the project, website
entry and picture digests before inspecting the captured PDFs. Use
the matching local website export and the first host's `field.json`.

```sh
node present/stage/cross/host.mjs "$capture" "$website" "$first/field.json" "$out/other"
```

Different glyph choices, wrapping and file sizes can be legitimate.
Missing text, a reversed paragraph, broken line breaks, a changed frame
or a scaled comparison fail the check. Browser reports alone do not
identify the machine that made them. Keep the corresponding build record.

### Other browser drivers

Run the same exercise with the Firefox and WebKitGTK drivers described
below. From the repository root, set `editor` to an absolute path to the
extracted `Editor.html`. Use a separate output directory per browser.

```sh
out=$(mktemp -d)
for engine in firefox webkit webkit-embed
do
  GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    xvfb-run -a -s '-screen 0 1700x1200x24 -dpi 96' \
    node present/stage/cross/field.mjs "$editor" "$out/$engine" "$engine" || exit 1
done
```

The field test loads the extracted editor from disk and checks the page's
resource entries for sidecars. It compares all four handout canvases
with the [original scenes](field-views.mjs). Firefox prints both PDFs.
WebKitGTK's driver checks the handout on screen. Its browser toolbar
limits the width, so the narrow desktop run requests 480 CSS pixels.
The embedded run puts an unmodified editor in a 320-pixel iframe. It
needs the 96 dpi virtual display for exact integer widths. The checker
compares the document's scroll and client widths and inserts an over-wide
line to prove the check can fail. A short screen can scroll down. The
centre of **Next** must be reachable and each slide must open at the top.
See the [published runs](../FINDINGS.md#can-another-reader-print-the-comparison).

## Exercise Firefox and WebKitGTK

Run from the repository root with Node 24, Firefox and WebKitGTK's
`WebKitWebDriver` on PATH. The optional last argument is `firefox`, `webkit`
or `both` (default). Set `FIREFOX` or `WEBKIT_DRIVER` for alternative binaries.

```sh
out=$(mktemp -d)
node present/stage/build.mjs "$out/site"
GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  xvfb-run -a -s '-screen 0 1700x1200x24' \
  node present/stage/cross/check.mjs "$out/site"
```

The build needs the repository's dev dependencies. The check can also take
any existing build of this talk. It serves the folder on loopback with a
restrictive content policy, launches fresh profiles and captures the link
and offline HTML at the clipboard and download boundaries. It opens the
exported files via `file:`. No package or driver goes into the presentation.

- Check one cold engine request, independent ferry motion, the held 57-letter
  queue with its moving lamp, both sorting outcomes and standalone replay.
  Compare fixed frames to the authoring renderer pixel for pixel.
- Edit the caption with mixed scripts, preserve individual clock holds and
  reopen the saved file. Check all seven handout pictures.
- Save the complete editor and load it directly from disk. Bind the
  one-attempt recording, fill the heading and caption with 80 and 420
  Japanese characters and save an editable project. Restart the editor,
  pass that file back through its file input and compare the empty rack
  with the editable drawing. A sidecar request fails this check.
- Measure all slides at six window sizes. The JSON reports actual CSS viewport
  sizes, body font size, line counts and maximum vertical scroll. GTK may set a
  minimum width. Narrow screens can scroll vertically. Hidden text, horizontal
  overflow, overlapping controls and a scrolled next slide fail the check.

For Firefox print checks, install Poppler's `pdfimages` and `pdftotext`, then
set `export PP_STAGE_PROOFS=$(mktemp -d)` before running the check. It saves
A4 with backgrounds and US Letter without, checks page count, titles and
mixed-script text, and compares each embedded RGB image with the handout
canvas. Repeat with the reloaded project and check that all 500
characters and the artwork credit fit on the fourth page. Use a fresh
directory on each run.

These trials exercise desktop browser engines and the host's available fonts.
Mobile hardware, Safari and other operating systems need separate trials.
