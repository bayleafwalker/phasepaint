# Assess a Phasepaint presentation

Start with a fresh browser profile. Record the browser, OS, input method,
screen size, device scale and the source commit or kit digest. Keep the
results for each device separate. No example needs an account, fonts
from the network or permission to upload a local drawing.

## Can a reader find the important moment?

Give the reader the diagram and the question in the first two columns.
Keep the last column for the observer. Allow the reader to choose their
own controls. Record the first answer, the explanation, elapsed time,
any help required and any control that behaved unexpectedly.

| Drawing | Question | Check the explanation against the drawing |
| --- | --- | --- |
| [North Mole](https://bayleafwalker.github.io/phasepaint/present/?show=mole) | Can you hold a wave and keep the beam turning? | The mint track controls the water. The lantern can hold the brief passing light. |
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

## How portable is the print?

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
