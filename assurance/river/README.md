# Does a quiet join stay quiet at night?

The [River hours](../../experiments/signals/FALLS.md) compiler balances each moving join against its strongest recorded contrast. Daylight changes the palette nonlinearly. Wet highlights survive even at night. A pair that passes at noon can exceed the camera reference after the same grade is applied to both pictures.

## Reproduce

Use the approved Tiny Water Fall-HD source from the [camera control](../../experiments/signals/README.md), the compiler dependencies, Pillow, Node 24 and a current Blood player. Run from the repository root.

```sh
export OPENBLAS_NUM_THREADS=1
player="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
dest="$(mktemp -d)/daylight"
python3 experiments/signals/falls.py "$source" "$dest" --player "$player" \
  --streams 5 --frames 49 --braid-samples 152 --balance-edges --margins 3 15 8 16 \
  --transport small --only-selected --save-maps --marks experiments/signals/waterfall.json
python3 assurance/river/daylight.py "$source" "$dest" --player "$player" --strict
PLAYER="$player" node studio/current/check.mjs "$dest/demo.qfp.gz" # set CHROME for this check
```

For the negative control, omit `--margins 3 15 8 16` and choose a new directory. Strict mode exits unsuccessfully after printing four witnesses. Each witness gives the largest signed difference between the output and reference RMS contrast, the two zero-based pose numbers and the daylight slot. The default comparison uses the current Blood Wasm ink function. Use `--module` to repeat with an archived driver.

## Method and results

Use the moving interfaces of the four original joins and their 47 aligned camera frames. Read one full period of each current from native Blood. Each boundary endpoint has a single owner, so pairwise comparisons can vary both clocks independently. For each of 1,024 grades, transform both the camera pixels and all output poses with the same Blood function. For each pair, sum squared RGB differences across all measured edges in that join. Compare against the largest corresponding camera sum at that grade. Matrix multiplication computes all pairs without storing a full image per combination. The checker recomputes each running worst case by direct subtraction.

| RMS margin per join (%) | Above reference out of 82,591,744 | Largest excess in RGB levels | Aligned RGB RMSE | Pack bytes |
| --- | ---: | ---: | ---: | ---: |
| 0, 0, 0, 0 | 81,951 | 1.928 | 7.219 | 888,263 |
| 3, 15, 5, 11 | 393 | 0.426 | 7.223 | 888,319 |
| 3, 15, 8, 16 | 0 | −0.030 | 7.224 | 888,313 |

The final revision costs 50 extra bytes in full and 22,364 bytes as an [update](../../blood-native/transport/REVISIONS.md) from the original public pack. All exterior pixels remained identical over 148 native poses. Direct native seeks confirmed the four noon maxima. The previous short-period test still recorded zero exact returns in 1,355 comparisons.

These are shot-specific settings. The margin lowers the compiler's target for each numbered boundary. An island that skips a current uses the strongest intervening margin. The solver is bounded and may miss its target, so check the output. The report covers aggregate contrast at measured moving edges in this locked-off shot with the original ownership. It cannot certify individual pixels, perceived seams, flash safety or edits made after compilation. The graded camera reference is a transformation of daytime footage, not a nighttime observation.
