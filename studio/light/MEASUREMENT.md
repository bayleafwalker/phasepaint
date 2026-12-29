# Display measurement kit

[Light desk](README.md) · [Patch writer and importer](meter.mjs) · [Numerical reference](reference.mjs)

A rendered PNG and a physical reading answer different questions. The kit verifies each encoded pixel before accepting a reading. The report compares instrument data against the encoded target. It makes no adjustment to the display and has no access to the instrument.

## Prepare a session

Use Node 24 from the repository root. Supply the intended luminance of SDR white in cd/m². The example uses 100. Choose a new folder for each run.

```sh
node studio/light/meter.mjs build /tmp/light-session 100
node studio/light/meter.mjs verify /tmp/light-session
```

The folder contains 44 original RGB patches, a target table and a blank CSV. Each PNG is 1000 × 1000 with a centred 320 × 320 target and a black surround. The window occupies 10.24% of the image area. Screen coverage depends on the viewer and monitor. There are fourteen targets per format, plus two additional neutral PQ highlights. These exercise near-black response, the transfer toe, midtones, white, primaries, mixed pigments and 400 and 1000 cd/m² highlights. The filenames identify the delivery format. `hdr` is PQ in BT.2020. The HDR diffuse white reference stays at 203 cd/m² regardless of the SDR setting.

## Measure

1. Record the display and input mode, viewer and version, colour management, display profile, white target, ambient conditions, patch scale, settling time, meter model, calibration and spectral correction with the session. Keep changes in the display path in separate sessions.
2. Use a colour-managed viewer that honours the PNG cICP fields. Confirm the intended path independently, particularly for PQ. Keep the viewport, image scaling, ambient light and instrument position fixed. Show one file at a time with the meter inside the central area. Use a consistent dwell and record any visible drift or automatic brightness limiting.
3. Save a copy of `readings.csv`. Enter absolute CIE 1931 2° XYZ readings with Y in cd/m². Keep the header and exact filename. Use decimal points. A completely empty triplet means unmeasured. Keep values reported below the instrument floor in separate notes. The importer rejects negative readings, non-finite numbers, unknown patches, duplicate rows and partial triplets.
4. Save the comparison alongside the instrument export. Each row gives the measured and target XYZ, signed luminance difference in cd/m², and signed x and y chromaticity differences. A missing chromaticity is null. The report lists omitted targets. Readings are user-supplied and their provenance requires the original measurement log.

```sh
node studio/light/meter.mjs compare /tmp/light-session /tmp/instrument.csv > /tmp/measurement-report.json
```

The report expects absolute light. Normalized XYZ, xyY, Lab and PNG eyedropper values require different interpretation. Tone mapping, gamut limits, black level and ambient light can change the observed result. The kit does not assign a pass grade, certify HDR or construct a correction profile.

## Numerical checks

Light desk produces the PNG via its normal palette and encoder. The separate reference derives the primary matrices from xy and D65 using the [CSS Color 4 colour spaces](https://www.w3.org/TR/2026/CRD-css-color-4-20260331/). It searches code boundaries using inverse transfer functions, including the [BT.2100 PQ display equation](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2100-2-201807-S%21%21PDF-E.pdf#page=7). Target XYZ comes from the quantized raster, including clipping. The verifier checks layout, cICP fields, bit depth, chunk checksums, all pixels and the recorded hashes. It is intentionally limited to the Light desk writer's layout. Hashes detect accidental changes and provide no authentication.

The 29 December 2026 CPU run generated and verified all 44 million pixels. The ember target exposed an eight-code error at a blue-channel zero crossing. Increasing the precision of the Display P3 to BT.2020 conversion changed the expected 16-bit PQ triplet from the former export of (36257, 24111, 934) to (36257, 24111, 926). A regression check rejects the old triplet. Separate checks reject stale XYZ, corrupted transfer tags even with repaired checksums, and blank or malformed measurement files.

The workstation listed two connected display outputs. The colour service reported no supported sensor attached. No screen settings were changed, no patches displayed and no physical readings recorded. Physical output and calibration remain unverified.

```sh
node --test --test-isolation=none studio/light/meter.test.mjs
```

## Measure an ink from the painting

Click a pixel in Light desk with **Original** and **Mark clipping** off.
Choose **Save meter sample**. This pauses the painting and saves the
pixel address, current ink and lighting project. Pick again if motion
has changed the owner. For the built-in North Mole use the following
commands with the downloaded file. For your own artwork substitute the
same pack or Map room file you opened.

```sh
pack=experiments/living/lifeblood/programs/north-mole.qfp.gz
out="$(mktemp -d)/patches"
node studio/light/sample.mjs build "$pack" painting.meter.json "$out" 100
node studio/light/sample.mjs verify "$pack" painting.meter.json "$out" 100
# After collecting absolute XYZ in a copy of readings.csv
node studio/light/sample.mjs compare "$pack" painting.meter.json "$out" 100 instrument.csv
```

The reader reopens the painting in Wasm Blood and checks which ink is
visible at that sample. The three PNGs use the same encoder as Export PNG.
The SDR targets include the actual grade and shoulder. The PQ target uses
the original linear light. Every pixel is checked against the independent
transfer reference. Keep the sample and original file together. Changing
the lighting, sample file, target white or rasters requires a new session.
A patch isolates one pigment on black. A full composition with the same
pigment may produce a different instrument reading.
