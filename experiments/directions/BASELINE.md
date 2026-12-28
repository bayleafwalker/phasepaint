# Automated palette cycling baseline

This tiny diagnostic reimplements the central structure from Javid and Mould's
2024 method. It uses one fixed index map for the whole clip, per-frame palettes and
alternating index-map and palette updates. Palette updates solve a smoothed
least-squares system. Index updates sweep pixels sequentially and score each
candidate against the full bilateral-smoothed error. The source paper uses a
5×5 bilateral filter and evaluates output against spatially smoothed input.

The implementation approximates their optimizer. It uses 8×12 synthetic clips, a direct dense bilateral matrix,
five default iterations, and a seeded soft-min choice in place of the paper's
specific error-ratio probability schedule. It omits the interleaved region
schedule and palette compression/detail-recovery pass. The paper's published
setup typically uses about 220 iterations. These low settings keep the controls
quick. Color sigma 35 is in 8-bit RGB units and is not the paper's reported
parameterization (ζd=100, ζc=500).

Controls are a narrow cyclic bar over a stable field and a moving sinusoidal
texture over checker/noise detail. A fixed seed controls both generated detail
and index initialization/sweeps. `baseline.py` compares this result to the
existing `experiments/signals/convert.fit` native cyclic curve dictionary on
the same 384-tick repeated control. It reports raw RGB RMSE and RMSE after the
same source-guided bilateral operator. These are distinct metrics and the
smoothed score is the perceptual proxy.

Run the diagnostic and tests with the phasepaint Python environment.

```sh
python experiments/directions/baseline.py --seed 2024 --output /tmp/palette-baseline.json
python -m unittest -v experiments/directions/test_baseline.py
```

The reference is Ali Sattari Javid and David Mould, “Automated Palette Cycling
Animations,” GRAPP 2024, pp. 115–126, DOI
[10.5220/0012432500003660](https://doi.org/10.5220/0012432500003660). The paper
alternates shared-map dithering and per-frame palette fitting, minimizing
bilateral-smoothed frame error. See sections 3.1–3.4 and 4.1.


## Five-iteration diagnostic

Seed 2024, four indices versus four curves with sixteen starting positions each. Both see a 24-frame loop, repeated sixteen times for the native fitter.

| Control | Shared index raw / smoothed RMSE | Cyclic raw / smoothed RMSE |
| --- | ---: | ---: |
| Bar | 68.57 / 37.12 | 27.53 / 23.89 |
| Texture | 50.50 / 21.84 | 20.24 / 10.91 |

The cyclic representation has more choices per pixel here. The comparison does not match byte budgets, use the authors’ software or establish an advantage on natural footage.
