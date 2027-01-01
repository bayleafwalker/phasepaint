# Which letter went first?

[Watch both belts](https://kotona.app/which-letter/) · [Hold the first pickup](https://kotona.app/which-letter/#first) · [Line up B8](https://kotona.app/which-letter/#evidence) · [Take the editor and website](https://github.com/bayleafwalker/phasepaint/releases/download/present-evening-post-2027-01-01/Which-letter.zip)

Eight envelopes come into a sorting office beside a river. The orange one
arrives last. Watch it on the lower belt. Now hold that belt and run the
upper one until both windows show orange. What would you have learned by
counting the letters left on each belt?

*The evening post* is a living diagram directed by four slides. It uses
[two measured runs](../../../experiments/materials/event/posix/) of a
five-worker sorting office. All 171 sets of eight counters agreed. At
record 21 one worker took B1 and another took B8. The second run gave
B8 priority. The artwork shows just queue B. One pickup lasts 22 steps
on screen so you can read the numbers. The [logs](../../../experiments/materials/event/posix/proof/)
keep the actual timing and worker assignments.

## Try changing the explanation

Extract **Which-letter.zip**. Open **Editor.html** and go to slide two.
Drag the lower slider until the orange envelope is over the tug. On a
keyboard, press Home on that slider and then press Right seven times.
Choose **Inside the talk → Make a copy**. On a phone, open the slide
menu to find **Inside the talk**.

Give this view a title, keep the clock settings and choose **Add as next
slide**. Save the project from **Edit this slide**. Reopen it and export
a **Website ZIP**. Five slides now refer to one drawing. Only
`index.html` changes in the six-file website. The offline exercise also
includes [Closing time](../../../experiments/materials/event/posix/examples/)
for the separate Harbour editor and the queue drawing desk.

## What travels with the picture?

| File | Bytes on disk | Purpose |
| --- | ---: | --- |
| `counter-da79a28bffacb608.qfp.gz` | 12,721 | The scene, both motions and all 16 pickup windows |
| `life-b5edf1ea6727109d.wasm` | 11,970 | Phaseblood, shared with the ferry, windmill and river paintings |
| `play.js` | 19,172 | The unmodified browser player from the Harbour website export |
| `stage.css` | 12,125 | Presentation, small-screen controls and handout styles |
| `index.html` | 8,552 | Four views, captions, controls, transcript and media hashes |
| `license.txt` | 2,135 | Project and language notices |

Serve the six files together. Send `.wasm` as `application/wasm` and
the `.gz` payload as a file, with no `Content-Encoding`. The HTML has
a readable transcript with JavaScript off. Playback needs a modern
browser with WebAssembly and gzip decompression. No font service,
queue simulator or installation is required. The site uses the ordinary
[Present exporter](../publish.mjs). [Local browser measurements](loopback.json)
give 33,067 encoded body bytes for five requests. The notices are only
fetched when requested. The website archive is 30,704 bytes. The
single-file reader is 74,425 bytes on disk with all resources included.

## What the engine had to do

1. [Replay](bind.mjs) validates the logs, compares the counter bytes
   and extracts B's worker claims in order. The [drawing](scene.mjs)
   gives each run its own rational clock. Moving a letter across town
   and holding it at the intake are ordinary pose and event selections.
2. The first design duplicated the path for every pigment. Its 7,616
   coordinate pairs alone exceeded the compiler's 8,192 JSON nodes.
   Baking that many masks on a 272 × 136 grid would also exceed the
   64 million sample budget. We cut the digits through the envelopes,
   using the belt itself as ink. Only the envelope that flies over the
   tug needs a dark backing. That envelope has 176 poses. The others
   need 88 each. The 39 layers now cost 62,664,448 samples to compile.
3. The native compiler produces a 541,584-byte LFB1 program, 55,482
   bytes with gzip. The existing [LFD1 transport](../../../blood-native/transport/)
   reduces the download to 12,721 bytes and expands to the same words.
   The host still needs memory for the full program.
4. Lifeblood can evaluate both clocks independently. At 14/176 on both
   clocks, the active events are `ordinary-b1` and `priority-b8`.
   [Hold B8 on both belts](https://kotona.app/which-letter/#evidence)
   to compare 168/176 above with 14/176 below. Open **Inside the talk →
   Inspect this frame** to read the fractions. Phaseblood renders the
   result. Present chooses views and labels.

The [tests](counter.test.mjs) compare native and WebAssembly event
membership and pixels with an independent rendering of the editable
source. They cover 176 matching positions, 176 reversed pairings and
all 64 pairs of stopped pickups. The [browser exercise](check.mjs)
checks the website, reader, editor, eight handout images and a revision
with the lower letter held in flight.

## Would a movie be smaller?

For a single fixed run, yes. The [decoded comparisons](movies.json)
below use the same 272 × 136 picture for eleven seconds. The 24 Hz
H.264 encodes omit controls, text and the player. RGB is lossless at its
sample times. WebP stores each distinct image with its own duration.

| Both runs in the picture | H.264 4:2:0 | H.264 RGB | Lossless WebP |
| --- | ---: | ---: | ---: |
| Both moving | 61,313 | 79,893 | 26,052 |
| Upper held at B1 | 53,485 | 71,238 | 15,756 |
| Lower held at B8 | 52,167 | 65,045 | 14,792 |

With both belts moving the 24 Hz sample showed an earlier picture at
30 of the 1,584 source ticks. The variable-duration WebP preserved all
67 images and placed the edges within 0.5 ms. All three WebPs together
take 56,600 bytes. Here the case for a scene is a reader who wants to
stop either belt, inspect the pickups or change the explanation.
[Other paintings](../VIDEO.md) have different tradeoffs.

## Reproduce

From the repository root with the project dependencies, Node 24, Python
3 and Chromium. Recompiling the checked-in scene also needs the native
player. The optional movie comparison needs FFmpeg and ffprobe.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export CHROME=/path/to/chromium
node present/stage/counter/compile.mjs
node --test present/stage/counter/counter.test.mjs experiments/materials/event/posix/replay.test.mjs
out=$(mktemp -d)
node present/stage/counter/edition.mjs "$out/kit"
node present/stage/counter/check.mjs --out "$out" --kit "$out/kit"
python3 -m zipfile -e "$out/kit/Website.zip" "$out/site"
node present/stage/counter/video.mjs "$out/site"
```

The check also accepts `--url https://kotona.app/which-letter/` to
compare the hosted views with the local source and disconnected reader.
