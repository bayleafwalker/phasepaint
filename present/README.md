# Phasepaint Present

[Play The last crossing](https://kotona.app/phasepaint/) to see the same
Phasepaint scenes on a slide, in an article and in a standalone painting.
Present controls the view, captions and clock inputs. The [Phaseblood engine](../ARCHITECTURE.md)
uses Lifeblood to select poses and events, then draws each scene.
[The shared player experiment](stage/) includes a browser editor and
exports to one offline file or a static website. The SVG workshop below
is a separate study of drawing, presenting and rehearsal.

[Open the workshop](https://bayleafwalker.github.io/phasepaint/present/) · [Read the illustrated article](https://bayleafwalker.github.io/phasepaint/present/read.html) · [Read the format](FORMAT.md) · [Import a drawing](IMPORT.md) · [Video comparison](VIDEO.md) · [Display measurements](DISPLAY.md) · [Assessment protocol](ASSESSMENT.md)

A presentation is a continuous drawing with timed explanations. Pause on a mechanism while the water still shimmers, then step back to the exact moment that changed the outcome. The same file can play on a projector, fit inside an article or travel as an editable diagram.

## Perform a walkthrough

Open [the North Mole walkthrough](https://bayleafwalker.github.io/phasepaint/present/walk.html) and choose **Play tour**. Watch the mint track stop while the beam advances. At twelve seconds the author catches the flash and lets the water go. Choose **Take control** and drag the gold track. **Back to tour** restores both clocks and the pointer at the moment you left.

To make a new explanation, drag a `.show.json` onto the page or choose **Open show**. In the hosted workshop, **Export → Walkthrough recorder** prepares a local HTML file with the current drawing, clock positions and label setting. In the offline workshop, save **Editable source** and open that in the kit's `Phasepaint-walkthrough.html`.

1. Pick a starting pose. Press **Record**. Both clocks start held.
2. Use **Play diagram** for the explanation and **Ambient** for the independent clock. Press and drag on the drawing to point. Choose **Explore** to reveal targets. Try a jump, a long pause or a reversal with the timeline. Comma and period step by a millisecond.
3. Choose **Finish**, check your tour and **Save tour**. **Cancel** retains the preceding tour. Hiding the page or moving the whole drawing out of view ends the recording and keeps the part already made.

Send the HTML file. The recipient can take control, return to your tour or record a new one offline. The file keeps the **whole public drawing** including any bound signal history, even parts you skipped. It omits speaker notes. The recorder uses no microphone or screen capture.

The [recorder](walk.mjs) samples the two clocks, labels and pressed pointer when the diagram changes. It saves integer millisecond positions and holds the last pose between updates. If two edits share a millisecond the last one wins. It stops at three minutes or 20,000 changes. The [small table of differences](walk-trace.mjs) sits beside the unchanged show. Seeking jumps directly between recorded positions so playback never invents intermediate events. The 16-second example has 844 changes. Its timing and pointer table alone takes 9,792 bytes, or 540 bytes with gzip level 9. A hand-drawn gesture or irregular callback timing will compress differently.

## Check a browser before giving the talk

[Run the playback check](https://bayleafwalker.github.io/phasepaint/present/device.html) or select **Test this browser** in the workshop's title menu. Choose 34 seconds or 18 consecutive passes. Keep the drawing visible. The coloured bars show which parts of the timeline the player reached. The check stops and marks the report incomplete if you hide the page or resize the drawing.

**Save offline** keeps a clean test page. **Save report** writes a local JSON file with browser details, the raw timings and label measurements. **Print sample** fixes the boat halfway up and prints Finnish, Arabic, Japanese and English labels. Compare pages from different machines. See [the assessment procedure](ASSESSMENT.md#what-does-the-browser-observe) for interpretation and limitations.

## What did a fraction of a millisecond change?

Open [220 letters took longer](https://bayleafwalker.github.io/phasepaint/present/tick.html). Choose **Replay**. It pauses on letter 201 at four seconds. Press **+1 tick**. The second office has restored service, but its worker already scheduled a retry. The letter eventually arrives 4.383 seconds later. Choose **The one that got ahead** to see how letter 261 saved 2.6 seconds.

Select any of the 780 envelopes with a pointer or the arrow keys to see its two timelines. Both offices deliver the same 720 letters, set aside the same 60 and close at the same tick. The colours tell the part the totals miss. Five policy changes moved together by one tick, or 1/3,600 second. The [independent scheduler](../experiments/materials/event/README.md#independent-policy-replay) checks this example alongside 215 other histories with live edits.

**Save offline** keeps the whole interactive article in one HTML file. **Editable show** saves the underlying [presentation](https://bayleafwalker.github.io/phasepaint/present/?show=tick&at=14400) with letter 201 in focus. Press **.** there to step forward one simulation tick. Each tick occupies one millisecond of the talk. The article plays at half simulation speed and stops on the first split. The [article controller](tick.mjs) swaps a small layer to inspect different letters. It carries a table of recorded times. The scheduler stays on the build machine.

## One page, three drawings

[Hold the sea still](https://bayleafwalker.github.io/phasepaint/present/read.html) puts three scenes in an ordinary article. Catch the passing light at North Mole. Raise a boat by two metres. Step from 6.888 to 6.889 seconds to see a delayed letter arrive. Each drawing has its own controls and stops advancing off screen. The article honours reduced motion. The buttons can start each animation independently.

The whole [HTML file](read.html) includes one copy of the reader, hit testing, the three drawings, the text and all styles. Open it from disk or serve it by itself. Printing selects the passing light, a half-full chamber and the successful delivery, one per page. The screen returns to its previous positions after printing. The printed links lead back to the online diagrams.

To adapt this pattern, change [the article template](read.template.html) and [the controls](read.mjs). Run `node present/read.mjs` after changing those, the examples or the reader. The build removes speaker notes and supplies a content security policy for the embedded code.

## Try three more short explanations

1. [Lift a boat](https://bayleafwalker.github.io/phasepaint/present/?show=lock&at=12250). Drag the ruler through the four-metre rise. Select either valve to see its current, or a gate to see it half open. Toggle the wind icon and watch what happens to the hull and the water while the explanation stays at the same time.
2. [Follow letter #357](https://bayleafwalker.github.io/phasepaint/present/?show=post&at=6888). Press **.** once. A delivery succeeds. Scrub the chart between ten seconds and the end to see a lead of 37 become a deficit of 13. Select any of the six attempts to inspect its position. The [generator](examples/post.mjs) uses a five-worker simulation. Counts are sampled every 100 ms. Each attempt appears at the first whole millisecond at or after its original event. The [independent check](examples/post.test.mjs) uses the agenda in the materials lab.
3. [Hold the sea at North Mole](https://bayleafwalker.github.io/phasepaint/present/?show=mole). Drag the mint track as the explanation plays. The water stops and the beam carries on. Press the wind button to let the glints move again. Select the lantern inset to catch a signal that lasts just 1/12 second.

Choose **Explore** to reveal the parts you can operate. All three demonstrations work with touch, pointer and keyboard. Playback starts once, unless the address pins a frame or the system requests reduced motion. A hidden tab or offscreen player stops advancing. With no clock running the player sleeps.

## Give the talk

Choose **Present** for full screen. Open the numbered cue menu and select **Pause at the end of each cue** to advance one section at a time with Play. The end of an intermediate cue holds one millisecond before the next cue. Use **Notes** for rehearsal. Everyone looking at that display sees the open notes.

For two displays, open **Speaker** in the workshop. Put that window on your own screen, then use **Present** on the audience screen. The speaker window shows notes, the next cue, transport controls and an elapsed timer. The audience notes control stays hidden until the speaker window closes. The windows share one player. Keep the audience tab visible. If opening a pop-up is blocked, the original tab keeps working.

| Key | Action |
| --- | --- |
| Space | Play, pause or replay |
| Left, Right or Page Up, Page Down | Previous or next cue |
| Home, End | Beginning or end |
| Comma, period | Back or forward one millisecond |
| I, L, A | Reveal interactions, toggle labels, toggle ambient movement |
| N, F, Escape | Notes, full screen, dismiss |
| Z | Magnify the drawing and pan by dragging |
| E, S | In the workshop, toggle editing or open Speaker |

Magnify the view to read small text. Drag anywhere in the enlarged drawing to pan. Turn on **Explore** to operate the highlighted targets while zoomed in.

On a focused control, the control's own keyboard actions take priority. Tab to the water gauge, then use Up and Down to change the level by five percent. On the chart use Left and Right.

## Make your own

Select the title to start a new presentation, switch examples or open a local file. Drag a saved show or a [desk drawing and recording](IMPORT.md) onto the page. Local files stay in the browser. The hosted page downloads its editor, conversion and export code on demand.

- Use **Edit → Cues** to rewrite the explanation, add notes and split or retime cues. Try changing the duration of **Split** in the letter study from 1 to 3,000 ms. The editor adds keys where a linear motion crosses the cue boundaries so the cursor still meets the letter. Steps keep their event values, smooth curves ease between their retimed keys and ambient clocks keep their periods. Scrub areas span the revised time between their endpoints.
- Under **Objects**, add a label, box or moving flow. Choose a named group or a text label on the drawing. Moving it shifts its entire path. Turn on **Record position**, move the playhead and drag again to put a key there. Undo and redo retain up to 32 revisions.
- Under **Areas**, draw a rectangle over any part of the picture. Link it to a cue or the current instant, or choose a direction for scrubbing. Set start and end times, optionally in reverse order. Add a useful accessible label. Choose **Done** to test it.
- **Colour** changes shared inks across the whole show. **JSON** exposes the [complete format](FORMAT.md). A failed validation leaves the last working version on screen.
- **Export → Editable source** keeps your work, including any notes. Edits live in this tab until exported. There is no account or upload.

## Work offline

Select the title and **Save offline workshop** to download one HTML file with the editor, boat, lighthouse, letter #357, speaker window, importers, format reference and export tools. It opens from disk. Bring the fourth show or your own work along as **Editable source**. Drop the JSON file onto the workshop to open it. Saving the workshop alone never includes a local document.

## Let readers choose the illustrations

Open [the lock guide at the fill valve](https://bayleafwalker.github.io/phasepaint/present/guide.html#step-fill). Drag the timeline under the boat until the water has risen two metres. Move to a different step and pick another frame. **Save a copy** puts those choices and all the motion into one HTML file. Reopen it offline and play any step again. **Print** uses the chosen pictures, including the ones outside the viewport.

For your own show, choose **Export → Illustrated guide**. Each cue becomes one step. The initial pictures are halfway through each step. Select **Start paused at the current frame** to use your current picture, ambient phase and label visibility for that step. A cue lasting a single millisecond gets one still picture. The guide always omits speaker notes. The complete visible data history travels with the file.

All the steps share one reader and one show. A step link jumps to the corresponding section. Only the visible drawings are mounted while reading. Playing one step pauses the previous one. Printing temporarily mounts the remaining drawings. The [guide controls](guide.mjs) load only when requested in the hosted workshop.

## Ship the whole player

**Presentation** saves one offline HTML file with the controls and reader inside. **Animated figure** keeps the drawing, interactions, timeline and caption. Open either file directly from disk. **Current frame** exports the diagram alone as SVG. The HTML options let you pin the two clocks to the current view. Speaker notes only travel with the editable source or when explicitly included in the presentation. Review the visible content of a converted recording before publishing.

For published examples, copy a pinned link or a figure embed in Export. Try the [live article figure](https://bayleafwalker.github.io/phasepaint/present/figure.html?show=post).

```html
<iframe src="https://bayleafwalker.github.io/phasepaint/present/figure.html?show=post"
  title="Follow the delivery of letter 357" width="900" height="570"
  style="border:0;max-width:100%"></iframe>
```

**Website kit** produces a ZIP with a standalone static site and reusable reader. Serve the extracted directory over HTTPS. Several figures can share the same module. For your own controls, use just [show.mjs](show.mjs) and the show data. No library, video decoder, custom font or Wasm download is required.

```html
<div id="diagram" style="aspect-ratio:2"></div>
<script type="module">
  import {createShow} from './show.mjs';
  const data = await (await fetch('./show.json')).json();
  const view = createShow(data).mount(document.querySelector('#diagram'));
  const cueIndex = view.seek(data.cues[1]?.at ?? 0, 1350, true);
</script>
```

The first argument selects the explanation in milliseconds, the second selects the ambient phase, and the third controls label visibility. The call returns the zero-based cue index. The host owns the clocks. The [SVG reader](show.mjs) evaluates keyframes directly on a retained scene. [Hit testing](inspect.mjs), [article controls](figure.mjs), the [talk player](player.mjs) and [editing](studio.mjs) are separate. The show format is a browser vector profile. It does not replace the indexed painting or native scene readers.

## What travels

These byte counts use the [pack script](pack.mjs) and gzip level 9 on Node 24. A raw self-contained file opens unchanged from disk. Gzip sizes describe one possible HTTP encoding. No external fonts or libraries are required.

| File | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| Shared reader, show.mjs | 11,232 | 4,263 |
| North Mole figure | 40,783 | 12,194 |
| Letter #357 figure | 35,147 | 11,115 |
| Canal lock figure | 82,544 | 26,796 |
| Canal lock presentation | 101,295 | 32,808 |
| Canal lock guide, six illustrated steps | 84,453 | 27,537 |
| Sorting office, editable JSON | 67,278 | 6,980 |
| Sorting office figure | 86,509 | 14,934 |
| Sorting office presentation | 105,260 | 21,053 |
| Sorting office article with 780 selectable letters | 115,088 | 23,891 |
| Complete illustrated article, three figures | 129,625 | 37,679 |
| North Mole walkthrough with recorder | 68,766 | 19,181 |
| Standalone playback and print check | 122,005 | 40,045 |
| Offline workshop with editor and examples | 253,243 | 79,345 |

The hosted workshop loads seven resources on first opening a show. The small figure uses six, and the article uses one. The [delivery check](delivery-check.mjs) opens a fresh browser context for each edition, verifies response bytes against source and reports actual encoded body sizes separately from local compression estimates. Server headers and TLS costs are outside the counts.

On 1 January 2027 Chromium 159 fetched [this build](https://github.com/bayleafwalker/phasepaint/tree/a58b83c5f6f4a4545fd26db3cebafa75dd09cc26/present) from GitHub Pages. Each response used gzip. Below are measured HTTP body bytes on a cold load. The last two columns include the drawing.

| Drawing | Drawing alone | Hosted figure | Hosted workshop |
| --- | ---: | ---: | ---: |
| Letter #357 | 3,992 | 12,033 | 24,965 |
| North Mole | 4,735 | 12,776 | 25,708 |
| Canal lock | 19,108 | 27,149 | 40,081 |
| Sorting office | 7,208 | 15,249 | 28,181 |

The figure adds 8,041 bytes to each drawing. That includes 4,275 for the reader, 1,461 for hit testing, 1,431 for the figure controls and 874 for the HTML and loader. The workshop adds 20,973 bytes on first opening. Editing and export load on demand.

Each standalone publication took one request. The illustrated article transferred 38,022 bytes with all three drawings, their controls, the text and print styles. The sorting office article transferred 24,149 bytes. The six-step canal guide transferred 27,727 bytes in total. The walkthrough took 19,273 bytes including the recorder. The separate device check transferred 40,304 bytes. These sizes depend on the server's compression settings.

## How the painting travels

The [North Mole compiler](examples/mole.mjs) renders the existing 144 Hz [LFB1 program](../experiments/living/lifeblood/programs/north-mole.qfp.gz) in Blood at build time. It keeps a fixed plate and groups the changed horizontal pixel runs for the lamp, flag and sea. Discrete tracks turn these differences on and off at the first whole millisecond on or after each sample boundary. Four beam turns last twenty seconds. The sea repeats three times in a four-second ambient loop. Touching a track in the talk holds just that clock. The article figure has a single play control and holds both on manual input.

An [independent rasterizer](examples/mole.test.mjs) checks all 2,881 sample positions including the wrap, the passing-light event and 4,096 pairs of independently selected phases. [Browser checks](mole-check.mjs) compare centres of all 4,608 source pixels in 13 Chromium captures. The converter is specific to these disjoint regions. It does not import arbitrary LFB programs or prove a display showed every sample at 144 Hz.

## Reproduce

From the repository root, serve the unbuilt files and open [the workshop](http://127.0.0.1:8792/present/).

```sh
python3 -m http.server 8792 --bind 127.0.0.1
```

With Node 24, run the tests and make local downloads under `present/out/`. The examples are checked in. Run `node present/examples/lock.mjs`, `node present/examples/mole.mjs` and `node present/examples/post.mjs` to rebuild their JSON. Use `node present/read.mjs` for the illustrated article and `node present/tick.mjs` for both the sorting office study and its JSON.

```sh
node --test --test-isolation=none present/*.test.mjs present/examples/*.test.mjs
node present/pack.mjs
```

After changing the guide controls or lock show, rebuild the hosted example with `node present/pack.mjs --refresh-guide`. Rebuild the device page with `node present/device.mjs` after updating its layout, type samples, player, reader or lock show. Run `node present/walk.mjs` after changing the tour, recorder, reader or lighthouse. The usual pack command checks all three files against fresh builds.

With repository development dependencies, Python 3 and the browsers installed, run the following against the loopback server. Chromium scripts also accept the deployed URL ending in `/present/` as the first argument. [Measure the encoded walkthrough](VIDEO.md) separately with FFmpeg.

```sh
export CHROME="$(command -v chromium)"
node present/player-check.mjs
node present/cadence-check.mjs
node present/touch-check.mjs
node present/read-check.mjs
node present/tick-check.mjs
node present/guide-check.mjs
node present/walk-check.mjs
node present/device-check.mjs --realtime
node present/delivery-check.mjs
node present/mole-check.mjs
node present/workshop-check.mjs
node present/speaker-check.mjs
node present/workshop-check.mjs "file://$PWD/present/out/Phasepaint-workshop.html"
FIREFOX="$(command -v firefox)" node present/firefox-check.mjs
```

The touch check drives Chromium touch events and full screen in 96 views across the four examples. It includes portrait and landscape phone sizes. Use real phones for platform-specific input and browser chrome checks. The separate sorting office check needs Poppler and the downloads from `pack.mjs`. It checks 780 envelope colours, 72 taps, all ten captions at twelve widths, the one-tick pause, two paper sizes and offline editing of the downloaded source.

With Poppler on the path, `node present/handout-check.mjs` verifies A4 and US Letter output in Chromium. Give a new PDF path as an optional argument to save the A4 handout. Set `PP_PRINT=1` for the Firefox command above to exercise both paper sizes in Firefox. On Linux, Chromium 159 and Firefox 162 passed [the same checks](print-proof.mjs) for three pages, text, links to the correct diagram, plate proportions and six colour landmarks. Each browser restored all three screen poses after printing. Removing the last delivery dot still left readable text and valid links, but failed the raster check. Font choices and line wrapping can vary across systems.

The [guide check](guide-check.mjs) also uses Poppler. It exercises two successive saves, custom frames, exclusion of speaker notes, step links, 28 browser layouts, the one-millisecond cue and the online and offline workshops. It looks for the expected time stamps, two pictures per page and coloured marks inside each plate. A blank background still has the right dimensions. Chromium covers the four bundled guides on both paper sizes. Firefox checks the six-step canal guide with the selected water level.

With WebKitGTK MiniBrowser, WebKitWebDriver, a shared MIME database and Xvfb on Linux, run `GDK_BACKEND=x11 xvfb-run -a node present/webkit-check.mjs`. Set `WEBKIT_DRIVER` if needed. The Firefox and WebKit checks use only loopback and local files. To check a previous queue edition, run `node present/kit-check.mjs /path/to/Phasepaint-queue-kit.zip`.

### Package the assessment kit

From a checkout with the dependencies above, run these commands from the repository root. Choose a new ZIP path. The build uses a temporary directory, prints A4 and US Letter locally and includes the A4 copy in the ZIP.

```sh
python3 present/assessment.py Phasepaint-present.zip
python3 present/assessment.py --verify Phasepaint-present.zip
```

The 31 files include the editor, shared reader, four editable shows, four presentations, four figures, four illustrated guides, four website kits, both articles, the walkthrough recorder, the device check, the three-page handout, format, licence, getting-started instructions and SHA-256 manifest. The verifier regenerates the browser files and checks them byte for byte. It checks every manifest entry, rejects unexpected files and reads the handout through Poppler. Print timestamps, browser builds, local fonts and compression libraries can change the bytes of a fresh archive. The instructions record the source revision. To verify the origin of a particular copy, compare its ZIP digest with a separately supplied digest. For older editions use the corresponding verifier from the [30-file release](https://github.com/bayleafwalker/phasepaint/tree/e3a0032d3a24113fdf75f9b05be24313db3f41e3/present), [29-file release](https://github.com/bayleafwalker/phasepaint/tree/c431270c08e393a8a008cf505be0579c292e665f/present) or [20-file release](https://github.com/bayleafwalker/phasepaint/tree/2a1dc515177e23ec71a7c18d6464081fffa67922/present).
