# Phasepaint Present

[Open the workshop](https://bayleafwalker.github.io/phasepaint/present/) · [Read the illustrated article](https://bayleafwalker.github.io/phasepaint/present/read.html) · [Read the format](FORMAT.md) · [Import a drawing](IMPORT.md) · [Video comparison](VIDEO.md) · [Display measurements](DISPLAY.md)

A presentation is a continuous drawing with timed explanations. Pause on a mechanism while the water still shimmers, then step back to the exact moment that changed the outcome. The same file can play on a projector, fit inside an article or travel as an editable diagram.

## One page, three drawings

[Hold the sea still](https://bayleafwalker.github.io/phasepaint/present/read.html) puts three scenes in an ordinary article. Catch the passing light at North Mole. Raise a boat by two metres. Step from 6.888 to 6.889 seconds to see a delayed letter arrive. Each drawing has its own controls and stops advancing off screen. The article honours reduced motion. The buttons can start each animation independently.

The whole [HTML file](read.html) includes one copy of the reader, hit testing, the three drawings, the text and all styles. Open it from disk or serve it by itself. Printing selects the passing light, a half-full chamber and the successful delivery, one per page. The screen returns to its previous positions after printing. The printed links lead back to the online diagrams.

To adapt this pattern, change [the article template](read.template.html) and [the controls](read.mjs). Run `node present/read.mjs` after changing those, the examples or the reader. The build removes speaker notes and supplies a content security policy for the embedded code.

## Try three short explanations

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

- Use **Edit → Cues** to rewrite the explanation, add notes and split or retime cues. Moving a boundary retimes the presentation tracks and interactions together. Ambient clocks keep their periods.
- Under **Objects**, add a label, box or moving flow. Choose a named group or a text label on the drawing. Moving it shifts its entire path. Turn on **Record position**, move the playhead and drag again to put a key there. Undo and redo retain up to 32 revisions.
- Under **Areas**, draw a rectangle over any part of the picture. Link it to a cue or the current instant, or choose a direction for scrubbing. Set start and end times, optionally in reverse order. Add a useful accessible label. Choose **Done** to test it.
- **Colour** changes shared inks across the whole show. **JSON** exposes the [complete format](FORMAT.md). A failed validation leaves the last working version on screen.
- **Export → Editable source** keeps your work, including any notes. Edits live in this tab until exported. There is no account or upload.

## Work offline

Select the title and **Save offline workshop** to download one HTML file with the editor, three examples, speaker window, importers, format reference and export tools. It opens from disk. Also export the editable source to bring along your own changes. Open that source inside the offline workshop. The download includes only the standard examples, never the active local document.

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
| Complete illustrated article, three figures | 129,625 | 37,679 |
| Offline workshop with editor and examples | 241,401 | 75,806 |

The hosted workshop loads seven resources on first opening a show. The small figure uses six, and the article uses one. The [delivery check](delivery-check.mjs) opens a fresh browser context for each edition, verifies response bytes against source and reports actual encoded body sizes separately from local compression estimates. Server headers and TLS costs are outside the counts.

## How the painting travels

The [North Mole compiler](examples/mole.mjs) renders the existing 144 Hz [LFB1 program](../experiments/living/lifeblood/programs/north-mole.qfp.gz) in Blood at build time. It keeps a fixed plate and groups the changed horizontal pixel runs for the lamp, flag and sea. Discrete tracks turn these differences on and off at the first whole millisecond on or after each sample boundary. Four beam turns last twenty seconds. The sea repeats three times in a four-second ambient loop. Touching a track in the talk holds just that clock. The article figure has a single play control and holds both on manual input.

An [independent rasterizer](examples/mole.test.mjs) checks all 2,881 sample positions including the wrap, the passing-light event and 4,096 pairs of independently selected phases. [Browser checks](mole-check.mjs) compare centres of all 4,608 source pixels in 13 Chromium captures. The converter is specific to these disjoint regions. It does not import arbitrary LFB programs or prove a display showed every sample at 144 Hz.

## Reproduce

From the repository root, serve the unbuilt files and open [the workshop](http://127.0.0.1:8792/present/).

```sh
python3 -m http.server 8792 --bind 127.0.0.1
```

With Node 24, run the tests and make local downloads under `present/out/`. The examples are checked in. Run `node present/examples/lock.mjs`, `node present/examples/mole.mjs` and `node present/examples/post.mjs` to rebuild their JSON.

```sh
node --test --test-isolation=none present/*.test.mjs present/examples/*.test.mjs
node present/pack.mjs
```

With repository development dependencies, Python 3 and the browsers installed, run the following against the loopback server. Chromium scripts also accept the deployed URL ending in `/present/` as the first argument. [Measure the encoded walkthrough](VIDEO.md) separately with FFmpeg.

```sh
export CHROME="$(command -v chromium)"
node present/player-check.mjs
node present/cadence-check.mjs
node present/touch-check.mjs
node present/read-check.mjs
node present/delivery-check.mjs
node present/mole-check.mjs
node present/workshop-check.mjs
node present/speaker-check.mjs
node present/workshop-check.mjs "file://$PWD/present/out/Phasepaint-workshop.html"
FIREFOX="$(command -v firefox)" node present/firefox-check.mjs
```

The touch check drives Chromium touch events and full screen in 72 views across the three examples. It includes portrait and landscape phone sizes. Use real phones for platform-specific input and browser chrome checks. With Poppler on the path, `node present/handout-check.mjs` verifies the A4 and US Letter editions of the article. Give a new PDF path as an optional argument to save the A4 handout.

With WebKitGTK MiniBrowser, WebKitWebDriver, a shared MIME database and Xvfb on Linux, run `GDK_BACKEND=x11 xvfb-run -a node present/webkit-check.mjs`. Set `WEBKIT_DRIVER` if needed. The Firefox and WebKit checks use only loopback and local files. To check a previous queue edition, run `node present/kit-check.mjs /path/to/Phasepaint-queue-kit.zip`.
