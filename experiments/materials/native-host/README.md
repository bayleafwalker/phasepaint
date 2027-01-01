# A handout from the drawing desk

Export one view of a saved drawing to a landscape PDF using Cairo and
Pango. The output folder also holds the complete editable drawing, a UTF-8
transcript in authored order and an inspection JSON with the resolved
anchors and recording point. The optional painting page uses a Linux
GLES3 pbuffer. It can start at any supported tick, from a cold process.

## Try it

Run from `experiments/materials` on Linux. Use Node 24, Python 3, Cairo
1.16+, Pango 1.50+, PangoCairo and GObject shared libraries. The painting
page needs Mesa EGL and GLES3. On Debian-family systems the relevant
runtime packages are `libcairo2`, `libpango-1.0-0`,
`libpangocairo-1.0-0`, `libglib2.0-0t64`, `libegl1`, `libegl-mesa0`
and `libgles2`. Package names vary by release. Install local fonts with
Arabic and Japanese glyphs for the multilingual example. The example
uses the local Noto fonts on the tested host. No Python packages are
needed. The handout runs `python3` from PATH. Use `PP_NATIVE_PYTHON` to
point to a different Python executable.

```sh
mkdir -p native-host/out
LIBGL_ALWAYS_SOFTWARE=1 node native-host/handout.mjs --demo \
  --world mail --tick 5760000000137 --out native-host/out/multilingual
```

Open `Handout.pdf` in a PDF reader. Page one is the route, page two
gives its reading order and page three is the frozen painting viewport.
Open `Editable.drawing.json` in the offline drawing desk to change a
label, move a box or choose another cue. Save the drawing and print a
new handout from it. The PDF has selectable text. Use
`Reading-order.txt` for the authored text sequence with no dependency
on the PDF reader's extraction order.

To print an authored cue and bind it to a recording, save a drawing and
a `.queue.json` file from the talk or extract them from the queue kit.
These commands use the starter names from that kit.

```sh
node native-host/handout.mjs --drawing Sorting-office.drawing.json \
  --cue retry --run Retries.queue.json --sample 10137 --time 1170 \
  --out native-host/out/retries
```

The drawing clock here is at 1,170 ms. The queue holds the recording's
10,100 ms observation at the requested 10,137 ms. Omit `--sample` to
use the recording's saved pin. The recording itself and its original
filename stay out of the handout. Missing or invalid recording data
leaves the diagram available, with **Unavailable** on each bound object.
Re-export to a new directory with a repaired recording to recover.
Invalid drawing data terminates the export. An existing output directory
is kept intact. Inspect all cues in the editable source before sharing.

Use `--world field` for Drifting Static. The default camera shows the
moving rectangle. `--view X,Y,W,H` selects an explicit integer
rectangle in either world. The output stays at 860 × 360 pixels and no
world-sized image is created. `inspection.json` records the coordinates,
phase, local GL renderer and RGBA digest. The cropped `painting.png`
also works as a standalone still.

To make a portable handout bundle for every cue in a saved drawing, pass
`--all-cues`. The output is a new directory containing one subdirectory per
stable cue ID and a `manifest.json` listing each cue's title, object IDs and
typed readings. The same recording and painting options apply to every cue.

```sh
node native-host/handout.mjs --drawing Sorting-office.drawing.json \
  --run Retries.queue.json --all-cues --world mail --tick 137 \
  --out native-host/out/all-cues
```

The bundle is deliberately a directory rather than a single PDF: a presenter
can replace one cue, inspect its JSON, or reopen its editable source without
invalidating the others. Existing output directories are rejected.

Each bundle cue also has a `painting` entry when a world was requested. It
records the world identifier, safe-integer tick, world dimensions, camera
rectangle, RGBA digest and native GL driver. That makes a large-world handoff
inspectable from `manifest.json` without opening every PDF, and lets a second
host verify that it sought the same terapixel viewport rather than merely
reusing a screenshot.

## Check both hosts

Use `npm ci` at the repository root. Start the check with Poppler
(`pdftotext` and `pdfimages`), a C99 compiler and Chromium available.

```sh
CHROME="$(command -v chromium)" LIBGL_ALWAYS_SOFTWARE=1 node native-host/check.mjs
```

The check launches the existing standalone browser desk offline. It
changes Arabic text, moves its box and reverses the retry connector,
then downloads the actual editable file. The native host resolves the
four paths and their moving marks. The check compares their anchors with
the SVG desk to 0.0001 drawing units. A fresh offline desk opens the
native output and reproduces the edited state. Finnish, Arabic and
Japanese remain present with explicit line breaks, and combining marks
and angle brackets survive as text. Ink on the retry cue stays outside
the normal cue. The C99 reader, desk and handout agree on 49 waiting
around 10.1 seconds and distinguish the drained zero from unavailable.
The same check exports all three demo cues as a bundle and verifies every
manifest entry against its per-cue inspection report.

The [browser editor check](../host/edit-check.mjs) also corrupts an optional painting resource after the
talk is open. The talk reports that painting as unavailable while the queue
recording remains readable and navigable; removing the fault and selecting the
same painting again recovers it without reloading the document.

The two spatial hosts run the same checked-in procedural shader. The
test checks seven separate views across the 1.98 gigapixel Night Mail
and the 4.95 terapixel Drifting Static, including the edge of motion,
a wide overview and a camera close to the far corner. At tick
5,760,000,000,137 the native output matches tick 137 within the same
renderer. Phase 4,991 produces changed pixels. The check repeats every
WebGL seek, decodes the native PNG and extracts the embedded image on PDF
page three at its original resolution. Both exports must match the native
RGBA digest exactly. The comparison excludes viewer resampling, display
colour management and the original viewer's unbounded animation.

### Same-model GPU check

On Linux with Wayland, select the device in the local graphics stack.
Use the complete model name common to the ANGLE and EGL reports. In a
multi-GPU system the EGL process may need a separate device selection.
The check rejects a different model or a fallback to software. Two cards
of the same model cannot be distinguished by this name alone.

```sh
unset LIBGL_ALWAYS_SOFTWARE
export CHROME="$(command -v chromium)"
export PP_MATCH_GPU='AMD Radeon RX 9070 XT'
node spatial/render-check.mjs
node native-host/check.mjs
unset PP_MATCH_GPU
```

In addition to the seven small views, the hardware test renders each
painting at 860 × 360 at ticks 137 and 4,991. It requires exact WebGL and
native agreement, reports the first differing coordinate on failure and
checks that the two phases produce different pictures for each world.

On 1 January 2027, Chromium 159 and Mesa produced the following results.
Each row counts one pass over the views. The repeat seek is a separate
check against the first WebGL readback.

| WebGL and native GLES pair | Views | RGBA channels | Differing channels | Largest difference |
| --- | ---: | ---: | ---: | ---: |
| ANGLE on RX 9070 XT and radeonsi on RX 9070 XT | 11 | 5,247,176 | 0 | 0 |
| ANGLE SwiftShader and llvmpipe | 7 | 293,576 | 9 | 1 of 255 |

Three fresh hardware runs produced identical reports. Before the
[viewport change](../spatial/gpu.mjs), up to eight channels differed by
one level on that GPU and 3,423 on the software pair. The adapter now
specifies full precision for both palette samplers and rounds the final
colour to the nearest byte, ties to even. This includes the early return
in Drifting Static. The underlying artwork stays unchanged. Measurements
apply to these scenes, views and drivers. Other GPU models, OS graphics
stacks and portable SDK playback paths need their own runs.

Pango uses local font selection and line layout. Cairo and Chromium
can wrap or clip the same authored rectangle differently.
`inspection.json` makes native line breaks, glyph coverage and logical
clipping visible. The PDF diagram preserves the authored bounds. The
transcript provides the full text if a label exceeds them.

For a cold network-isolated CLI check on Linux where user namespaces are
available, prefix the demo command with `unshare -Urn`. The demo was
rendered that way with no browser process. To inspect the PDF pages use
`pdftoppm -r 85 -png path/to/Handout.pdf /tmp/phasepaint-proof`.

## Compare text across the offline reader and the native handout

From `experiments/materials`, use the same Python and Chromium settings as
the handout check. Install Poppler's `pdffonts`, `pdftotext` and `pdftoppm`,
Noto Sans, Noto CJK, DejaVu Sans and DejaVu Serif. The second invocation
uses the system Fontconfig configuration at `/etc/fonts/fonts.conf` and
changes the preferred family for that process only.

```sh
node native-host/typography-check.mjs
FONTCONFIG_FILE="$PWD/native-host/serif-proof.conf" node native-host/typography-check.mjs
```

The check opens a disconnected HTML reader and prints its cue. It checks
actual browser font runs, text direction, line breaks and overflow. Poppler
checks both first pages for embedded fonts with Unicode maps and extractable
multilingual text. It also rasterizes the native diagram to check for ink
in each authored rectangle and any spill between them. The failure cases
use a Unicode noncharacter and a deliberately undersized box. The latter
must clip on both hosts and keep the original text in the native transcript.

On Linux with Chromium 159, Pango 1.58.2 and Cairo 1.18.6, the Finnish,
Arabic and mixed Japanese labels kept their two authored lines in both
profiles. English flowed differently in the same 360-unit box.

| Preferred family | Chromium rows | Native rows | Chromium fallback for Japanese |
| --- | ---: | ---: | --- |
| Noto Sans | 3 | 2 | Noto Sans CJK JP |
| DejaVu Serif | 3 | 3 | Noto Sans CJK KR |

All four labels fit in both configurations. Font fallback can select a
different regional glyph style even with a Japanese language tag. Review
regional forms with a fluent reader before distribution. These results
cover two rendering hosts on Linux. Windows, macOS and mobile typography
remain unmeasured.
