# Light desk

[Generate reference patches and compare meter readings](MEASUREMENT.md)

[Open Light desk](index.html) in a browser serving the repository over HTTPS or localhost. For local editing, run `python3 -m http.server 8000 --bind 127.0.0.1` from the repository root and visit [the desk](http://localhost:8000/studio/light/). It uses the checked-in Wasm reader, two public paintings and local files. No model or upload is involved.

## Paint a change

1. Start on North Mole. Keep motion stopped. Play the day or scrub through midnight and sunrise. The tower catches light 91 minutes later on one face. The moon and its glints share a sky curve. The beam and lit windows share the shimmer clock.
2. Click the disc or pick an ink from the menu. Select **rain** beside the day clock. The key chips show the selected bank. Click one to seek or scrub to insert a new key. Enter three linear Display P3 multipliers, e.g. `1.4, .58, .26`, and **Set key**. Watch the water. Use **Split ink** before changing a shared curve to keep other inks untouched. Rejoin using the curve menu. Undo and redo retain up to 40 edits within a memory budget. Scrubbing and playing are navigation.
3. On the tower, change **Delay** in minutes or force **Weather** to clear for shelter. **Live** follows the global weather and Mix. Fixed weather uses that bank at full strength. **Sky** scales reflected light. **Emission** adds light in the pigment's colour. **Wet gain** changes reflected light under rain. **Fog veil** mixes in sky-coloured scattered light. Pin pigment bypasses lighting, cycling and grading. The colour well edits an 8-bit sRGB proxy. Edit the numeric pigment directly to preserve wide colours or highlights.
4. Choose **Cycle** and enter comma-separated gains such as `1, .6/.8/1, 1.2, .8`. Offset is a zero-based shift in slots. Play shimmer with motion held, then reverse which one plays. The light clock and cycle can each follow day, shimmer or any pack clock. Pack clocks advance with motion. The sky strip shows the bank before delay, mixing and material effects. When driving light from another clock, scrub its source to see a key take effect.
5. Check **Original** at the same pose, then compare sRGB and Display P3. Mark clipping colours affected pixels magenta. Counts include hidden inks. Above-white counts refer to the ungraded master. A compressed highlight may fit the delivered grade. Lower exposure, adjust an ink's SDR gain or raise the soft shoulder to retain detail. **1 ×** shows one CSS pixel per source pixel.
6. **Save lighting** before switching paintings. Reopen the same pack and **Load lighting** to restore the master and exact input snapshot. The companion contains no geometry. **Export painting** freezes the current palette into a conventional gzip LFB1, preserving all poses, clocks and events. **Export PNG** writes the edited frame in the chosen format even when preview falls back or shows Original. Diagnostic overlays never enter exports.

**Open painting** accepts `.phasepaint` files at any canvas size and raw or gzip [LFB1](../../blood-native/life/README.md#program-contract), including [map compiler](../maps/) output. Other QFP formats have different layouts. User packs start with the original SDR colours. Their stripped names appear as Fill, Layer 1… and clock-0… . Rename inks in the inspector. Colour identity follows layer order, including equal-colour layers. Different responses inside one layer require splitting coverage before compilation. A failed import keeps the active painting. For programmatic playback, `restore(pack, json)` returns a neutral SDR project and a warning on a missing, invalid or mismatched companion.

## Map room weather

[Map room](../maps/) exports a single `.maplight` containing the selected Blood program and a material header. The geometry label shows the source revision prefix and baked weather. Changing the weather menu adjusts illumination only. For different particles or shelter, change the maps and export a new file. Save lighting separately and reopen it against the same geometry. Ordinary baked LFB1 exports work on native Blood without the header.

For unlocked pixels sharing each base colour, mean depth suggests fog response, mean rain exposure sets wet gain, and mean light response offsets dawn by up to an hour. Refine these shared values per ink. Locked colours start pinned. Clear, cloud, rain, snow and fog have independent daylight banks. Legacy three-bank lighting files copy their clear curve into the new banks on load.

For a moving foreground over water, select a `mirror-` ink. **Edit light of …** jumps to its source. The reflection inherits curve, delay, weather, sky, wetness, haze, emission, cycle, gain and pin while retaining its own pigment and SDR trim. **Detach light** copies the effective settings. The curve remains shared until you choose **Split ink**. Undo restores the link. Geometry keeps following the branch even after detaching light.

The optional `follow` field is a zero-based ink index including the fill. Map room orders each reflection before its named source. Import checks those pairs and rejects damaged links. Sidecars preserve the association by index across renames and reject chaining, self-links and missing targets. The link is evaluated once per ink at grading time. A baked pack freezes the chosen grade. Set `PY` to a Python with the Map room dependencies to include the 60-sample moving-ink check.

The container is `MPL1`, little-endian u32 JSON length (up to 16 KiB), UTF-8 header, 32 raw SHA-256 bytes of that header and a gzip LFB1. The header records the original pixel digest, geometry weather, ordered clocks and ink metadata, and the digest of the decoded LFB1. Both checks detect accidental damage. Blood validates the program before any painting is replaced.

## Precision and binding contract

[light.mjs](light.mjs) validates the decoded pack in Blood before locating ink words. A private copy paints layer IDs through the same Wasm evaluator. Ownership can be reused at a fixed sample. Only the fill and layer colour bytes change in a bake. Inputs are capped at 32 MiB decoded, 8 MiB companion, 65 inks including fill, 65 curves, 16,384 total keys and 256 cycle slots per ink.

The JSON profile `light/1-linear-display-p3-d65-203` binds ordered ink IDs and clock slots to SHA-256 of the entire decoded program. Preserve the digest when editing. The digest checks identity and provides no publisher authentication. `project(pack)` is an executable template and `validate` lists the bounds. Base colours and light keys use signed linear Display P3 D65 doubles in [−16,16], with 1 at diffuse white (203 cd/m² for PQ). Original pack bytes are assumed sRGB. Numeric maps and IDs bypass transfer functions.

The snapshot holds a decimal unsigned 64-bit sample, minute 0–1439, shimmer step 0–4095, weather label and strength 0–1. Pack residues use BigInt. Day and shimmer turn fractions use denominators 1440 and 4096. Clock products for knot and held-slot decisions remain exact below 2⁵³. Each weather bank has strictly ordered minute/RGB pairs, linearly interpolated through midnight. The evaluator mixes the chosen bank with clear before applying the material and held cycle gain, then the fog veil. Continuous colour math uses JS doubles. Reproducible cross-host byte playback starts at the baked palette.

[output.mjs](output.mjs) transforms the master separately for each delivery.

- sRGB and Display P3 SDR use the same artist grade in their respective linear primaries. Exposure is in stops. Shoulder sets the width of an exponential knee below white. Zero disables it. Channels clamp before the sRGB transfer curve and round to nearest with ties upward. PNG uses 8-bit sRGB or 16-bit Display P3.
- HDR stills use linear BT.2020 conversion, 0–10,000 cd/m² clipping and ST 2084 PQ at 16 bits. PNGs carry full-range RGB cICP. Readers ignoring cICP can misinterpret them. Keep an sRGB version alongside.
- The P3 canvas requests float16 and checks settings and a pixel round trip. Extended preview additionally requires above-white readback and negotiated extended tone mapping. Failure selects sRGB with a reason. Extended canvas values are relative to browser white. Display capabilities, compositor behaviour, physical brightness and capture fidelity require separate observation.

## Reproduce

With Node 24, dependencies from `npm ci`, Chromium and the [native player](../../blood-native/life/), run from the repository root.

```sh
CHROME="$(command -v chromium)" PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint" \
  node --test --test-isolation=none studio/light/*.test.mjs
node studio/light/review.mjs "$(mktemp -d)/north-mole"
```

The two integration checks skip when their environment variables are absent. The review writes a companion, baked pack, three PNGs and a contact sheet. Rows are clear, rain and fog. Columns show 23:59, midnight, 06:30, 13:30, 18:00 and 19:10 at sample and shimmer zero.

Local review on 29 December 2026 passed nine tests. Both shipped paintings round-tripped unchanged at neutral settings. The native player matched all 48 checked North Mole frames after baking. Chromium 159 read back P3 float16 under standard tone mapping and fell back to sRGB for extended preview. An attempted blue clipping fixture stayed in range under the shoulder. A green out-of-gamut fixture verified the actual magenta marker. The first contact sheet exposed weak fog and a brown night disc. A depth-dependent veil and shared night keys for the disc and glints corrected those views.
