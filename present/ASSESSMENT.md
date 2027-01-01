# Assess a Phasepaint presentation

Start with a fresh browser profile. Record the browser, OS, input method,
screen size, device scale and the source commit or kit digest. Keep the
results for each device separate. No example needs an account, fonts
from the network or permission to upload a local drawing.

Download [the talk and editor](https://github.com/bayleafwalker/phasepaint/releases/tag/present-readings-2027-01-01)
and the [original queue kit](https://github.com/bayleafwalker/phasepaint/releases/tag/editions-2027-01-01).
Compare each ZIP with its release's `SHA256SUMS` before extracting.
Record whether the reader
opened [the link](https://kotona.app/phasepaint/), the extracted website
or `The-last-crossing.html`. The three projects in the first ZIP open in
`Editor.html`. The drawing in the second opens in `Drawing-desk.html`.
Both accept the two recordings.

## Can one painting move between hosts?

Start with [the published talk](https://kotona.app/phasepaint/) and use
the [shared player results](stage/FINDINGS.md) as the reference for this
edition. The SVG workshop later on this page is an earlier experiment.
Score each handover separately. A usable file can still be hard to find.

| Ask the participant | Check without prompting |
| --- | --- |
| Stop the boat and take a closer look. What is still moving? | The position is held after Next. The water and wind can advance. The light control changes the reflection. |
| Hand a friend the rack showing 49 letters. | In the [article](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/#sorting-office), sample 101 has 49 occupied slots. Both the slide and the standalone viewer retain the count. A paused link also retains the light. |
| Find the first place the two deliveries differ. | At pose 20 both attempts are still sorting. The two outcomes appear at pose 21. Ask how long one tick lasts and what the animation slows down. |
| Put two retry policies side by side in the talk. Give the result to someone who has never opened it. | The original holds 57 at ten seconds. The one-attempt revision holds zero. A second computer can edit the project in the saved editor while disconnected. |
| Publish just those two slides. | The extracted site opens with a bare static server. One painting and one Wasm file serve both slides. The reader contains neither the editor nor other paintings. |

For the second artist, supply a project, its offline editor and the
original two queue recordings. Ask for a new caption, a different
clock hold and a second export without access to the first browser
session. Then offer a run above sixty waiting letters. The artist
should see the capacity problem before publication and be able to
recover their previous view. Record any step that required a hint,
the file they expected to reopen and what they thought was shared.

Keep the [physical display run](stage/device/) separate from the
software playback checks. Compare each set of clocks with its own
reference cycle. A single moving pixel or a browser timer alone
cannot establish that the intended image was presented.

## Can a reader turn a diagram into an explanation?

Start at the [two belts](https://kotona.app/projects/phasepaint/#evening-post)
with a fresh browser. Give the author the [diagram kit](https://github.com/bayleafwalker/phasepaint/releases/tag/present-readings-2027-01-01)
and give the recipient only what the author chooses to send. Keep the
observations below out of the brief.

1. **Reader.** “Get both orange envelopes into the windows. Take that
   picture into the talk. What happened to the other envelopes?”
2. **Author.** “Add a view that catches the orange envelope in flight.
   Keep the first comparison intact. Leave another person enough to
   change the explanation without a connection.”
3. **Recipient.** “Put the missed letter at the start of your explanation.
   Publish it for a colleague to open in a browser. Give them a printed
   copy too.”

Check the handover at 168/176 above and 14/176 below. Seven envelopes
moved back one place. A recipient can edit the project in its editor.
An exported reader alone gives them no editing surface. Check that the
recipient's order and caption survive on paper, the authored pickup
remains in the original comparison, and the website opens from a clean
profile. With scripts disabled the supplied example shows the first
pickup and all captions. A still is a reference for the work, so it
can differ from the recipient's chosen first frame.

For each participant record the first action, where they asked for help,
what they sent, what the next person could reopen and any unexpected
change in another slide. Ask whether the display proves B8 was served
faster in elapsed time. The picture preserves order and slows the two
runs to a common pace. Timing requires the [event logs](../experiments/materials/event/posix/).
Keep participant work local unless they agree to share it. Report
scripted browser checks separately from observed authoring sessions.

## What does the browser observe?

Open [the playback check](https://bayleafwalker.github.io/phasepaint/present/device.html)
or the kit's `Phasepaint-device.html`. Use **Save offline** to carry the
same edition to another device. No installation or server is needed to
open a saved file in a browser that runs local HTML. Make sure a file
picker did not open a static preview. No motion starts until **Start check**.

1. Choose **34 seconds** and keep the drawing visible. The normal player
   runs the six cues with the water moving. Its transport buttons are
   hidden so a stray touch cannot change the measured sequence.
2. Save the report. Repeat with **10 min 12 s** for 18 passes without
   replacing the player. A completed run shows the combined bars. The
   details table separates the passes. Save each run before starting a
   new one. Stop, Escape, hiding the page, moving the drawing off screen,
   resizing it or printing during playback leaves an incomplete report.
3. Use **Print sample** to compare the same 12.250 s pose and the same
   [four labels](../experiments/materials/native-host/type-samples.mjs).
   Try A4 and US Letter. Compare accent marks, the direction of the
   Arabic digits, Japanese glyphs and where the English sentence wraps.
   The line count and clipping check use layout boxes. They cannot tell
   whether a missing glyph was replaced by a square.

The [page](device.mjs) records the first pose and every distinct playhead
position that reached the player's update callback. Each bar covers one
second split into 24 half-open intervals. A pass has 816 intervals. Extra
updates within one interval count once. The closing pose at 34 seconds
marks completion and cannot fill a missed interval. An entire cue can be
skipped by a late update. The report keeps cue visits and positions separate.

Gap measurements use the elapsed browser clock between successive distinct
updates within a pass. The first gap includes the wait for the first
animation callback. The 95th percentile uses nearest rank across all those
gaps. Browser clocks have finite precision. The drawing, page layout and
instrumentation all contribute to this workload. A callback tells us the
player updated its drawing. Compositor presentation, panel response and
energy require separate measurements.

**Save report** exports local JSON. Each row gives elapsed milliseconds
from the start of the run, the current position in milliseconds and the
zero-based cue index. The file includes the browser user-agent string,
viewport, picture size, pixel ratio, motion preference, UTC start and end,
edition digest and label measurements. No data leaves the page. Review
the file before sharing it. **Save offline** excludes run data.

With Node 24, check a saved report from this edition at the repository root.

```sh
node present/device-report.mjs Phasepaint-playback.json
```

The [verifier](device-report.mjs) checks the source edition, event order,
cue for each position, completion and the reported totals against the raw
rows. It exits unsuccessfully for incomplete runs or skipped cues and
rejects altered summaries. It cannot authenticate hardware or prove
the origin of a submitted file. Compare only like-for-like runs. Record
the physical device and power settings separately.

### What the offline check recorded on 1 January 2027

The [downloaded edition](https://github.com/bayleafwalker/phasepaint/tree/e3a0032d3a24113fdf75f9b05be24313db3f41e3/present)
had build digest `c60a8ac95d82a7963e3c0e2b0f2d17d596d93de42f58942285c376158c40202e`.
The verifier reproduced these counts from four saved reports on a shared
Linux workstation. Times are gaps between player updates in milliseconds.

| Browser | Drawing in CSS pixels | Passes | Updates | Cues | Positions | p95 gap | Longest gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium 159.0.8154.112 | 808 × 404 | 1 | 2,001 | 6 / 6 | 816 / 816 | 16.9 | 33.7 |
| Firefox 162.0.2 | 863 × 431 | 1 | 2,029 | 6 / 6 | 814 / 816 | 18 | 90 |
| WebKitGTK 2.54.3 | 562 × 281 | 1 | 2,041 | 6 / 6 | 816 / 816 | 18 | 26 |
| Chromium 159.0.8154.112 | 869 × 435 | 18 | 36,031 | 108 / 108 | 14,688 / 14,688 | 16.9 | 51.1 |

Firefox missed one interval in the first second and another in the
30th. Every cue still appeared. All four runs measured two lines each
for Finnish, Arabic and Japanese and three for English, with no overflow
of the label boxes. The long run took 612.572 seconds.

Two phones ran the same build for one pass later that day.

| Phone and browser | Drawing in CSS pixels | Updates | Cues | Positions | p95 gap | Longest gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Galaxy S25 Ultra, Samsung Internet 31 | 379 × 189 | 2,038 | 6 / 6 | 816 / 816 | 17.3 | 34.3 |
| Xperia XZ, Chrome 113 | 331 × 166 | 1,854 | 6 / 6 | 812 / 816 | 26 | 203.4 |

The Xperia missed four consecutive positions in one stall during the first
second. The player draws at most 60 times a second, so neither run tests a
120 Hz display. No label overflowed on either phone.

On the workstation, Chromium and Firefox ran headless. Chromium had reduced motion enabled.
WebKitGTK MiniBrowser ran under Xvfb at a pixel ratio of 1.041. The other
runs used 1. The window sizes, background work and virtual displays differ,
so these measurements cannot rank the browsers. For physical surface
timing and GPU power see [the separate display measurements](DISPLAY.md).

## Can a reader find the important moment?

Give the reader the diagram and the question in the first two columns.
Keep the last column for the observer. Allow the reader to choose their
own controls. Record the first answer, the explanation, elapsed time,
any help required and any control that behaved unexpectedly.

| Drawing | Question | Check the explanation against the drawing |
| --- | --- | --- |
| [North Mole](https://bayleafwalker.github.io/phasepaint/present/?show=mole) | Can you hold a wave and keep the beam turning? | The mint track controls the water. The lantern can hold the brief passing light. |
| [Walkthrough](https://bayleafwalker.github.io/phasepaint/present/walk.html) | Can you leave the tour, move the lamp and come back to the caught flash? | Twelve seconds into the tour the diagram holds at 17.014 seconds. The sea keeps moving. Back to tour recovers both clocks. |
| [Canal guide](https://bayleafwalker.github.io/phasepaint/present/guide.html) | Can you save the boat halfway up and show somebody else how it moves? | The gauge reads 2 m. The saved guide reopens there and can replay the lift. The printed step shows that same position. |
| [Letter 357](https://bayleafwalker.github.io/phasepaint/present/?show=post&at=6888) | What happens one millisecond later? | The delivery succeeds at 6.889 seconds. |
| [Sorting office](https://bayleafwalker.github.io/phasepaint/present/tick.html) | Did every letter take longer in the second run? | 220 finished later, 559 at the same tick and one sooner. Letter 261 finished 2.6 seconds sooner. |

Repeat with a physical phone in portrait and landscape. Include reduced
motion, increased text size, touch scrolling near a timeline, and file
downloads opened from the system file picker. Record which browser or
viewer actually opened the download. Test keyboard and screen-reader
access separately. A desktop browser at phone width covers layout only.

## Can a second artist revise the work?

Use the [recorded drawing exercise](../experiments/materials/acceptance/REVISION.md)
with the queue kit. Work offline. Give one artist the drawing and two
recordings. Ask for a new explanation of a delay which preserves the
original route and can be reopened by another artist. Observe where the
artist expects shared and cue-local edits to appear.

Give the second artist the saved source without the first artist's browser
session. Ask for a route revision and an illustrated guide that shows the
queue before and after the retry. Check the received file against the
selected recording. Repeat with no recording. A real zero is different
from an unavailable signal. Confirm that the last saved revision is
identifiable and speaker notes do not appear in the guide.

Keep participant work local unless they consent to sharing. Record help,
unintended changes, recovery, failed handovers and the participant's
description of each clock. Report observations separately from automated
replay. A scripted run cannot measure whether a control is discoverable.

For a handover, have one artist record a tour that jumps back across a
delivery. Ask the second to find the instant that changed, take control,
and record a different explanation. Confirm that the first tour remains
available in its original file. The [automated round trip](kit-check.mjs)
uses the original and revised queue kits. It opens the exported show in
the recorder, visits all 171 sample times backwards, then returns to the
saved observation. Across seven bound objects, both recordings matched
2,408 displayed values per kit after the tours were saved and reopened.

## How portable is the print?

Start with the [four-slide harbour project](stage/cross/Harbour.phasepaint.json)
and `Editor.html` from the first ZIP. In **Inside the talk**, choose
**Open project**, then **Open 4 slides**. Use the same project and editor
on each machine. Give the second reader the project by itself first and
record whether they understand what file is missing.

| Screen and handout | What to look for |
| --- | --- |
| 1 · Finnish | Check both dots in *päässä*. Compare the authored line break after the question with the displayed caption. |
| 2 · Japanese | Check for empty squares, punctuation stranded at the start of a line, and the same window crop on paper. |
| 3 · Arabic | Ask an Arabic reader to check joining, reading order, question marks and the count ٥٧. Match the count to the rack. |
| 4 · English | Check that the long project filename fits. The rack should hold 49 letters. |

Use **Inside the talk → Handout → Print / PDF**. Expect four landscape
sheets, in order, at both paper sizes. Keep the two PDFs and a screenshot
of each view. Repeat with the text enlarged. Record the actual viewport
in CSS pixels. A sensible wrap may move between hosts. A missing mark,
clipped line or swapped number changes what a reader can understand.

Use the same files on each host. Include the two Linux profiles in the
[typography proof](../experiments/materials/native-host/README.md), a Mac
with Safari, and a Windows machine with its default fonts. Include Finnish
labels, deliberate newlines, long tokens and a missing-glyph fallback.
Record the resolved font when available and keep screenshots and PDFs
with the OS, locale, font scale, browser version, paper size and zoom.

Compare A4 and US Letter at 100% without browser headers. Check that the
three drawings in [the article](https://bayleafwalker.github.io/phasepaint/present/read.html)
each have their own page and the links return to the correct diagram.
Check the guide at two different levels. Look for clipped labels, overlaps,
lost accents, missing shapes, altered signal values or an extra blank
page. A different line break is acceptable when the whole label still
fits and its meaning is intact. Recheck the screen after printing.

## What did the device actually spend?

Follow [the display procedure](DISPLAY.md) with the same scene and video
digest for each comparison. Record output mode, brightness, charge state,
temperature, power mode, background load and video decoder. Warm up and
bracket active intervals with stills. Run SVG, video, video, SVG and reverse
that order on the same display. Repeat the interactive talk for ten minutes
in the same tab. Check cue visits, long gaps, dropped frames, idle recovery
and whether memory or listener counts continue rising.

Use a hardware or OS energy trace with a known measurement boundary.
Retain raw start and end times, energy units, sample gaps and display
timestamps. Keep GPU-only readings separate from whole-device readings.
When the difference changes sign, lies inside the drift of the stills or
depends on the order, report it as inconclusive. The [desktop measurements](DISPLAY.md)
do not estimate the cost on a phone.

## What would validate a real queue?

The [independent agenda](../experiments/materials/event/README.md#independent-policy-replay)
checks the model's semantics. For a deployed broker, first document the
actual eligibility and retry rules, worker limits and ordering guarantees.
Use synthetic letters in an isolated test queue. Record ordered arrivals,
claims, acknowledgements, retry commitments and policy changes with their
native timebase. Preserve ties. Match each letter by ID and compare the
first differing decision before comparing totals. Report scheduling that
the broker leaves unspecified separately from violations of its contract.
