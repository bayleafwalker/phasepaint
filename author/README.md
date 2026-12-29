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
- The [existing recorder](../blood-native/) also handles sprites and displacement. Blood constructs the score tables, C carries bytes, Python handles PNG, diagnostics and compression. No JavaScript runs in the Blood authoring path.

## Give different materials independent clocks

[Crossing](crossing.blood) assigns slower water to lane zero and brighter whitecaps to lane one. Their palette phases travel in opposite directions and repeat every 96 and 32 ticks. Each pixel has one owner. Use the same flag for checking and building.

```sh
nix run .#paint -- check author/crossing.blood --tracks 2
nix run .#paint -- build author/crossing.blood demo.png --tracks 2 --out "$out/crossing.qfp.gz"
nix run .#review -- --pack "$out/crossing.qfp.gz" --crop 600 480 320 160 --out "$out/crossing"
```

With `--tracks N` choose 1 to 64 nonempty tracks. Return `lane(track, bank*16+phase)` or STILL from key. Track numbers run from zero to N−1. Define `shade(track,bank,phase)` and `advance(track,tick)` with u32 arguments and results. Advance must return 0 through 15 on every tick. Without the flag, existing ink and step scores keep their original interface.

To translate a studio proposal into authoring, pass its 16-bit `region_labels.png` with `--regions`. That switches the score callback from `key` to `region_key(x,y,rgba,selected,region_id)`. Region zero is unlabelled; IDs 1–65535 are passed through unchanged. The callback still owns material choice and lane assignment, so the proposal does not silently decide animation. Combine `--regions` with `--mask` when both region identity and the editable binary selection should constrain a pixel. Example two-region score:

```blood
priv fn region_key(x: u32, y: u32, rgba: u32, selected: bool, region_id: u32) -> u32 {
    if !selected || region_id == 0 { return STILL }
    lane((region_id-1)%2, (rgba & 255)/16*16 + (x+y)%16)
}
priv fn shade(track: u32, bank: u32, phase: u32) -> u32 { track*256+phase }
priv fn advance(track: u32, tick: u32) -> u32 { tick%16 }
```

Build it with `nix run .#paint -- build score.blood demo.png --regions studio/out/review/region_labels.png --tracks 2 --out "$out/regions.qfp.gz"`. Region IDs can map to the same lane; every configured track still needs at least one animated pixel. The ordinary four-argument `key` path remains available when `--regions` is omitted.

The encoder counts and scatters pixels in two passes independent of the number of tracks. Existing QFP2 readers accept the resulting per-track address deltas and 16-bit keys. Crossing animates 441,039 pixels. The filtered gzip measured 641,749 bytes against 1,377,405 bytes for the same unfiltered QFP1 gzip. The single-track tide pack stayed byte-identical. Both browser paths matched the native frame checksums for all 384 Crossing ticks.

## Pack a collection

```sh
nix run .#paint -- bundle "$out/pair.pfa" blood-native/packs/demo.qfp.gz "$out/tide.qfp.gz"
nix run .#paint -- verify "$out/pair.pfa" --index 1
nix run .#paint -- export "$out/pair.pfa" "$out/second.qfp.gz" --index 1
python3 author/test.py "$(nix build .#paint --no-link --print-out-paths)/bin/paint"
```

[Album storage](../format/album.py) compares plain Zstandard with an 8 × 8 indexed tile dictionary and delta-coded tile IDs shared across scenes. These two packs took 968,383 bytes together against 1,445,261 bytes separately. Unrelated plates can favour plain compression. PFA1 expands the collection on open, so budget for all entries. The standalone player still reads QFP gzip. Use trusted assets. Checksums detect corruption and provide no authentication.
