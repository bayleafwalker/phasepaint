# Night Mail in a headless GLES3 host

Build from the repository root with a C11 compiler, Python 3 and EGL / GLES3 development files. The build embeds the same [reviewed fragment shader](../../experiments/giga/plate.frag) as the browser. Rebuild whenever the shader changes. There is no shader path or executable extension in viewer input.

```sh
sdk/spatial/build.sh
sdk/spatial/night-mail 480 12460 16600 3440 1440 860 360 > room.rgba
sdk/spatial/night-mail --field 45 0 0 3440000 1440000 688 288 > field.rgba
```

Arguments after the optional `--field` are the unsigned 64-bit sample, left, top, world width, world height, output width and output height. The result is top-down opaque RGBA8 without a header. Standard error names the GL driver. The CLI uses a surfaceless Mesa display by default. On an EGL host supporting device enumeration, set `PP_EGL_DEVICE=0` to select the first device. Confirm its identity in standard error. Invalid requests exit with 2 before opening EGL. An unavailable device or failed render exits with 1.

## Use from another host

[The C adapter](night.h) operates on a caller-owned, dedicated GLES3 context. Open a renderer once with `pp_night_open`. Bind an RGBA8 framebuffer matching the requested output, then call `pp_night_draw` for each view. Close with `pp_night_close` while the context is still current. The adapter assumes default GL state on entry and changes the program, viewport, dithering and texture unit zero. It keeps a program and a 16 × 16 palette texture. Only [the example host](main.c) owns an EGL surface and reads back the result. No window, clock, file read or network is needed for a draw.

The Night Mail uses 68,800 × 28,800 world units, a 240 Hz timebase and 5,760 samples per turn. Drifting Static uses 3,440,000 × 1,440,000 units. The host samples that field at 12 Hz in the web exhibit. Both allow outputs up to 3,440 × 1,440. The adapter checks the whole rectangle before narrowing its coordinates. Output pixel `i` samples `origin + floor((2*i+1)*extent/(2*output))` on each axis. The larger field splits the quotient and remainder to avoid overflowing a signed 32-bit multiply. A matching sample lattice gives a direct crop witness. Different GPU implementations can disagree on floating-point shading.

## Repeat the checks

```sh
python3 sdk/spatial/check.py
sdk/spatial/night-mail --inks | node sdk/spatial/check-inks.cjs
```

The Python checks open a fresh native process for each view. They cover malformed and overflowing inputs, a moving room, maximum sample wrap, fractional-scale overlap at the train, town and water, and the far corner of an overview against native detail. They passed on Mesa llvmpipe and an RTX 3090 using the NVIDIA 620.85.02 driver. The palette check compares all 5,898,240 bytes of one turn with the JS reference in [the web adapter](../../web/night.js). Neither check establishes cross-driver image equality or presentation speed.
