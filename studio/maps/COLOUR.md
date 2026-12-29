# Colour as a function of light, weather and phase

A lantern and its reflection can share the same orange at dusk. When fog rolls in, the lantern keeps emitting, the water dims and the wet rail catches a moving glint. Give each a distinct ink identity even if all three currently resolve to the same RGB bytes. This lets the artist revise the weather response without tracing the rail again.

**Recommendation.** Keep an editable, high-precision light source for each ink. Evaluate it at palette scale, with a conventional SDR painting shipped alongside. The following representation is a design proposal. Only the single-pixel browser measurements below were run for this note.

## Preserve the existing painting

The [map compiler](paint.py) reads an opaque plate and emits [LFB1](../../blood-native/life/README.md#program-contract) with one opaque ink per layer plus a background fill. The [Wasm reader](../../experiments/living/lifeblood/program.mjs) returns RGBA bytes, the [host](../../experiments/applications/hosts/shared-player.mjs) writes a 2D canvas, and [native SDL](../../blood-native/platform.c) uses a streaming RGBA32 texture. The [keyed palette study](../../experiments/directions/bank.mjs) already separates weather, daylight keys and fast cycle positions. Its palette machinery is separate from LFB1.

Use preconverted sRGB SDR PNGs for colour input to the byte workflow. Preserve the original and its profile separately. Reading RGB bytes alone cannot identify the primaries. Follow the [PNG colour chunk precedence rules](https://www.w3.org/TR/png-3/) and use an explicit [ICC transform](https://pillow.readthedocs.io/en/stable/reference/ImageCms.html) where applicable. Record any assumption made for untagged artwork. Depth, masks, motion vectors, phase and ink IDs are numeric data. Never apply a display transfer function to those maps.

## Keep the extra dimensions sparse

1. **Author by material.** Store reflectance, emission, exposure to sky, wetness response, material ID and an artist lock. Derive shadow from the same world-space cloud field that shades the ground. Evaluate a reflection at the source's phase, then apply the receiving water's attenuation and ripple address. Use a separate ink for a surface whose lighting departs from its neighbours.
2. **Fit curves per ink.** Express a lighting bank as `B(material, weather, daylight, cycle slot)`. Interpolate daylight at each slot, then use the fast clock and the pixel's phase offset to choose its slot. Factor common daylight curves and store local corrections for e.g. a beacon, halo and reflection. Avoid a full product of every clock. LFB1 can address a different ink per layer. Different responses within one layer require splitting it at authoring time or using an indexed plate reader.
3. **Choose the mixing space deliberately.** Use linear-light RGB for light addition, attenuation and physical mixing. Use Oklab for artist-directed SDR colour paths where perceptual spacing matters. Preserve intentional held swatches. The midpoint between black and white is 188 in rounded sRGB bytes for a linear-light mix and 128 for a direct byte mix with half-up rounding. Keep this pair as a diagnostic for unintended conversions. [CSS Color 4](https://www.w3.org/TR/css-color-4/) specifies the transfer curves, conversion matrices and interpolation spaces.
4. **Compile separately for each output.** A proposed companion file binds the decoded program digest, layer order, fill, named clock bindings and versioned colour transform. Include primaries, white point, transfer function, reference white and headroom. Resolve high-precision ink tables before painting spans. Preserve the original SDR bytes as a fallback whenever the companion is missing, mismatched or unsupported. Pin the companion and output profile in a recording.
5. **Keep the deterministic boundary explicit.** Bake nonlinear transforms offline. For dynamic linear interpolation, use quantised integer keys, exact rational phase weights, a documented tie rule and checked wide intermediates. One possible nonnegative linear RGB representation stores 4096 units per reference white in each unsigned 16-bit channel, giving almost 16 times white. Retain signed floating-point masters for colour conversion and gamut mapping before that quantisation. Compare integer palette words and span ownership before device conversion. GPU floating-point conversion, display mapping and panel output need separate observations.

### Colour precision, gamut and brightness

Display P3 widens the available chromaticities relative to sRGB. Floating-point storage can also retain values above one. HDR presentation requires compatible output handling. For interchange, [ITU-R BT.2100](https://www.itu.int/rec/R-REC-BT.2100/en) defines PQ and HLG representations. Choose the transfer function explicitly and provide a separately composed SDR grade. Preserve shadow detail around a bright source and keep the light ordering between an emitter and its reflection through tone mapping.

For a **browser host**, inspect the negotiated [canvas settings](https://html.spec.whatwg.org/multipage/canvas.html) and read back a test patch. For [WebGPU](https://www.w3.org/TR/webgpu/), inspect the canvas configuration after requesting the appropriate colour space, floating-point format and extended tone mapping. Test the actual display and capture path separately.

For a **Wayland host**, keep the existing SDL path as the portable baseline. [SDL renderer output properties](https://wiki.libsdl.org/SDL3/SDL_CreateRendererWithProperties) and [texture colour metadata](https://wiki.libsdl.org/SDL3/SDL_CreateTextureWithProperties) are separate settings. The documented linear HDR renderer list does not establish support on this Wayland host. Check the actual renderer, compositor [surface image description](https://wayland.app/protocols/color-management-v1) and output. Recheck on monitor changes. For an avatar, test compositing over dark, pale and saturated video with the capture application's alpha convention.

### Browser observation and reproduction

On 29 December 2026, headless Chromium 159.0.8154.107 on the workstation returned both sRGB and Display P3 byte red unchanged. The P3 half-float round trip preserved `[2, 0.5, 0.5, 1]` while the context reported **standard** tone mapping for all three requests. An invalid space raised `TypeError`. This measures storage and API negotiation. It says nothing about light leaving a monitor. Run this in the console of an empty page to compare hosts.

```js
for (const [colorSpace, colorType] of [
  ['srgb', 'unorm8'], ['display-p3', 'unorm8'],
  ['display-p3', 'float16'], ['bad-space', 'unorm8']
]) {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  try {
    const ctx = c.getContext('2d', {colorSpace, colorType, toneMapping: {mode: 'extended'}})
    if (!ctx) throw Error('2D context unavailable')
    const fp = colorType === 'float16'
    const options = {colorSpace, pixelFormat: fp ? 'rgba-float16' : 'rgba-unorm8'}
    const data = fp ? new Float16Array([2, .5, .5, 1]) : new Uint8ClampedArray([255, 0, 0, 255])
    ctx.putImageData(new ImageData(data, 1, 1, options), 0, 0)
    const out = ctx.getImageData(0, 0, 1, 1, options)
    console.log(colorSpace, colorType, ctx.getContextAttributes(), out.data.constructor.name, [...out.data])
  } catch (e) { console.log(colorSpace, colorType, e.name, e.message) }
}
```

## Model inputs and editable results

Give a pretrained vision model the encoding and normalisation used during its training. For SDR models keep a reproducible SDR proxy, the original high-precision source, transform metadata and a confidence mask for clipped highlights. For a model trained on cleared artwork, condition on linear light, material and visibility, depth, normals, exposure and periodic phase coordinates such as `(cos θ, sin θ)`. Predict per-material ramps, residual light, phase offsets and uncertainty. Preserve the artist's edits independently of a regenerated proposal.

Show the model the same geometry under different lighting and different motion under the same lighting. Compare connected-colour masks, hand-authored keys and model proposals on withheld paintings. Inspect false motion at a brightening pane, hue drift across a cycle seam and mismatched timing in reflections. A single clipped SDR plate admits many plausible highlight intensities. Label any reconstruction as an authored or inferred choice.

## Cost and visual review

A 256-ink table with 12 daylight keys, three weather sets and RGB16 values needs 55,296 bytes before compression. Duplicating it over 16 movement slots costs 884,736 bytes. Share the slow table and add a smaller cycle correction where the painting permits it. One complete 3440 × 1440 surface takes 19,814,400 bytes in RGBA8 or 39,628,800 in RGBA16F. At 144 full rewrites per second that is 2.85 or 5.71 GB/s for one write alone. These are arithmetic budgets, excluding reads, copies and presentation. The current native logical canvas is smaller.

Review the original SDR byte result, a wide-gamut SDR grade and a highlight-preserving grade at identical phases. Inspect dawn, peak light, a weather change, both sides of the wrap and the darkest pose. Compare masks and one-pixel borders, then look at the whole painting for atmospheric balance. Inject a swapped layer binding, a double transfer function and an overbright reflection to check the review tools. Record the negotiated output, changed ink count, peak memory, frame times and artist corrections alongside the contact sheet.
