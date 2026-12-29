# The Cobalt Hour · synchronized 4K playback

Build [the fire](../../studio/ember/) or [the forest](../../studio/trail/) to obtain the nine uncompressed programs and the static site. The host uses a fixed 3 × 3 grid, row major from top left. All plates must be 1280 × 720, 60 samples per second. No changes to the underlying format or the 1720-pixel span stride are needed.

Run from the repository root with the print directory in D.

```sh
sdk/tiles/build.sh
sdk/tiles/render "$D" 0 1 > /tmp/first.rgba
node sdk/tiles/check.mjs "$D"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$D/site"
```

The native tool takes a directory, starting sample and frame count. It accepts 1–28,800 frames per invocation within the unsigned 64-bit sample range. It opens 0.lfb through 8.lfb before writing any pixels. The output is top-down RGBA8 at 3840 × 2160.

The web edition opens 0.pp through 8.pp, then renders at display opportunities using elapsed time. It can skip samples under load. Hidden and offscreen canvases pause. A reduced-motion preference opens on a still. Dragging the slider pauses and seeks. All tiles share one requested sample per draw. Rendering an animated tile still evaluates the full native plate even when presentation updates only part of it.

The Playwright check needs Chromium (CHROME) and Node 24. It disconnects after loading, compares five complete browser canvas reads with native draws, checks exact loop closure, then exercises playback. Its three-second sample count measures changes observed by the page. Display presentation and sustained 60 fps require separate hardware measurements.
