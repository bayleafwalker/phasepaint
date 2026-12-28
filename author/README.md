# Paint a cycle in Blood

From the repository root on x86-64 Linux, use an empty output directory. Review the source first. A score compiles and executes as native code.

```sh
out=$(mktemp -d)
nix run .#paint -- check author/tide.blood
nix run .#paint -- build author/tide.blood demo.png --out "$out/tide.qfp.gz"
nix run .#review -- --pack "$out/tide.qfp.gz" --crop 600 480 320 160 --out "$out/review"
nix run .#paint -- play "$out/tide.qfp.gz"
```

Open the same gzip file in the [browser player](../web/). Edit a copy of tide.blood. The checker returns JSON with score-relative line numbers. Build checks movement and incremental replay before publishing a file. Review separately inspects motion across the seam. A hold can put an ordinary step right on the seam, as in a six-tick staircase. Centre a hold across zero and inspect the resulting cadence.

- Supply an opaque 1720 × 720 PNG. Optionally add `--mask mask.png` to build with [light.blood](light.blood) and a [studio](../studio/) selection. Greyscale values of 128 and above set selected. Without a mask every pixel starts selected.
- Return STILL from key to keep the plate, or bank × 16 + phase. Red occupies the low byte. Each of up to 256 banks has 16 colours supplied by ink. Step returns 0 through 15 for each of 384 ticks.
- This path authors a single palette track. The [existing recorder](../blood-native/) also handles sprites, multiple tracks and displacement. Blood constructs the score tables, C carries bytes, Python handles PNG, diagnostics and compression. No JavaScript runs in the Blood authoring path.

## Pack a collection

```sh
nix run .#paint -- bundle "$out/pair.pfa" blood-native/packs/demo.qfp.gz "$out/tide.qfp.gz"
nix run .#paint -- verify "$out/pair.pfa" --index 1
nix run .#paint -- export "$out/pair.pfa" "$out/second.qfp.gz" --index 1
python3 author/test.py "$(nix build .#paint --no-link --print-out-paths)/bin/paint"
```

[Album storage](../format/album.py) compares plain Zstandard with an 8 × 8 indexed tile dictionary and delta-coded tile IDs shared across scenes. These two packs took 968,383 bytes together against 1,445,261 bytes separately. Unrelated plates can favour plain compression. PFA1 expands the collection on open, so budget for all entries. The standalone player still reads QFP gzip. Use trusted assets. Checksums detect corruption and provide no authentication.
