# Phasepaint Present

[Open the workshop](https://bayleafwalker.github.io/phasepaint/present/) · [Read the format](FORMAT.md) · [Import a drawing](IMPORT.md) · [Video comparison](VIDEO.md)

A presentation is a continuous drawing with timed explanations. Pause on a mechanism while the water still shimmers, then step back to the exact moment that changed the outcome. The same file can play on a projector, fit inside an article or travel as an editable diagram.

## Try two short explanations

1. [Lift a boat](https://bayleafwalker.github.io/phasepaint/present/?show=lock&at=12250). Drag the ruler through the four-metre rise. Select either valve to see its current, or a gate to see it half open. Toggle the wind icon and watch what happens to the hull and the water while the explanation stays at the same time.
2. [Follow letter #357](https://bayleafwalker.github.io/phasepaint/present/?show=post&at=6888). Press **.** once. A delivery succeeds. Scrub the chart between ten seconds and the end to see a lead of 37 become a deficit of 13. Select any of the six attempts to inspect its position. The [generator](examples/post.mjs) uses a five-worker simulation. Counts are sampled every 100 ms. Each attempt appears at the first whole millisecond at or after its original event. The [independent check](examples/post.test.mjs) uses the agenda in the materials lab.

Choose **Explore** to reveal the parts you can operate. Both demonstrations work with touch, pointer and keyboard. Playback starts once, unless the address pins a frame or the system requests reduced motion. A hidden tab or offscreen player stops advancing. With no clock running the player sleeps.

## Give the talk

Choose **Present** for full screen. Open the numbered cue menu and select **Pause at the end of each cue** to advance one section at a time with Play. The end of an intermediate cue holds one millisecond before the next cue. Use **Notes** for rehearsal. Everyone looking at that display sees the open notes.

| Key | Action |
| --- | --- |
| Space | Play, pause or replay |
| Left, Right or Page Up, Page Down | Previous or next cue |
| Home, End | Beginning or end |
| Comma, period | Back or forward one millisecond |
| I, L, A | Reveal interactions, toggle labels, toggle ambient movement |
| N, F, Escape | Notes, full screen, dismiss |
| E | Open or close the editor in the workshop |

On a focused control, the control's own keyboard actions take priority. Tab to the water gauge, then use Up and Down to change the level by five percent. On the chart use Left and Right.

## Make your own

Select the title to start a new presentation, switch examples or open a local file. Drag a saved show or a [desk drawing and recording](IMPORT.md) onto the page. Local files stay in the browser. The hosted page downloads its editor, conversion and export code on demand.

- Use **Edit → Cues** to rewrite the explanation, add notes and split or retime cues. Moving a boundary retimes the presentation tracks and interactions together. Ambient clocks keep their periods.
- Under **Objects**, add a label, box or moving flow. Choose a named group or a text label on the drawing. Moving it shifts its entire path. Turn on **Record position**, move the playhead and drag again to put a key there. Undo and redo retain up to 32 revisions.
- **Colour** changes shared inks across the whole show. **JSON** exposes the [complete format](FORMAT.md). A failed validation leaves the last working version on screen.
- **Export → Editable source** keeps your work, including any notes. Edits live in this tab until exported. There is no account or upload.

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

## Reproduce

From the repository root, serve the unbuilt files and open [the workshop](http://127.0.0.1:8792/present/).

```sh
python3 -m http.server 8792 --bind 127.0.0.1
```

With Node 24, run the tests and make local downloads under `present/out/`. The examples are checked in. Run `node present/examples/lock.mjs` and `node present/examples/post.mjs` to rebuild their JSON.

```sh
node --test --test-isolation=none present/*.test.mjs present/examples/*.test.mjs
node present/pack.mjs
```

With repository development dependencies, Python 3 and the browsers installed, run the following against the loopback server. Chromium scripts also accept the deployed URL ending in `/present/` as the first argument. [Measure the encoded walkthrough](VIDEO.md) separately with FFmpeg.

```sh
export CHROME="$(command -v chromium)"
node present/player-check.mjs
node present/workshop-check.mjs
FIREFOX="$(command -v firefox)" node present/firefox-check.mjs
```
