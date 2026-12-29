# The Cobalt Hour

A minute of fire in charcoal, violet and warm ivory. The second palette uses warm and cool channel medians in brightness bands from the first source exposure. The flame ramp keeps amber in the transitions and ivory at the hot centre. Four independent flames rise
out of a still bed of coals. Sparks follow a fifth clock. The downloadable
site plays nine synchronized Phasepaint tiles at 3,840 × 2,160. The silent
H.264 film records the native Blood renderer at 60 fps.

The local timber edition uses three drawn splits to make the fuel legible behind the changing flame masks. The grain follows each log, including the end rings and ember fissures. The geometry is an artistic interpretation. A mesh-filtered exposure and the darker intervals between flames provide the surrounding relief.

[The Last Coal](evening/) reuses the nine plates in a three-hour burn with independently seekable fuel, light and settling timber.

## Source and reuse

[Fireplace 1 2021-02-14](https://commons.wikimedia.org/wiki/File:Fireplace_1_2021-02-14.webm)
by Fastily, 15.584 s, 3840 × 2160 VP9 at 60 fps. The print uses the first
720 exposures, exactly 12 seconds. The source and derived print, poster and
film carry [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Keep [the attribution and change notice](CREDIT.txt) with the work. The
player retains its own licenses.

## Rebuild

From the repository root with the native SDK toolchain, Node, FFmpeg with
libx264 and WebP, Python with NumPy and SciPy, and 8 GB of spare disk space
on a little-endian Linux host. Set PY to the desired Python executable.

```sh
out=/path/to/scratch
curl -fL https://upload.wikimedia.org/wikipedia/commons/0/04/Fireplace_1_2021-02-14.webm -o "$out/source.webm"
bash studio/ember/build.sh "$out/source.webm" "$out"
python3 -m http.server 8080 --directory "$out/site"
```

The build pins the input SHA-256. The site needs only the contents of
`site/` on static HTTP hosting. The separate `the-cobalt-hour.mp4` is a
shareable rendition. The raw source and build intermediates stay outside
the site.

## How the print was made

Two 23-pixel box exposures soften the camera's fireplace screen. Twenty
exposures establish a floor under the transient light. The still plate
preserves the coloured gas jets and shadows while seven travelling inks
describe heat above the floor. A minimum-cost path through a luminance map
of the full shot finds a winding dark corridor between adjacent flames.
This replaced straight cuts that visibly clipped a moving tongue of fire.

For each region the compiler searches the cut for matching endpoint
exposures and neighbours. The selected frame starts are 197, 175, 191
and 193. The four periods are 225, 240, 180 and 200 frames. The starts
are staggered by 21, 63, 109 and 37 samples to keep the splices apart.
Sparks hold each pose for two samples on a 720-sample turn. All periods
divide 3,600. Independent retiming remains possible from the SDK.

The compiler calculates all contours at original resolution and clips
their spans into 1,280 × 720 tiles only on export. Together the nine
packaged LFD1 files occupy 11,865,783 bytes before adding the site and
runtime. Individual frames use the standard Lifeblood program decoder.

## Checks and limits

- The uncut print and tiled native output match at samples 0, 71, 163,
  177, 204 and 3599. That includes each flame's first wrap.
- Each tile matches the native ABI in Wasm at 0, 3599, 3600 and the
  maximum unsigned 64-bit sample. Frame 3600 exactly equals frame 0.
- The final transition changes 247,626 pixels. Its neighbours change
  269,176 and 256,609. These counts describe the unencoded print.
- The poster and selected frames were inspected. The treatment deliberately
  flattens the mesh and fine textures. Individual fire loops can become
  familiar well before the minute ends, and a matched splice can still
  flicker. This is a stylized transformation. The MP4 uses lossy encoding.
- Presentation rate depends on the device. Nine resident programs and a
  full 4K canvas require substantially more memory than the transfer size.
