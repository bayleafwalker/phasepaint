# Choosing a delivery pack

For [River hours](../../studio/current/), use `lfd.py small` when transfer
size matters and both readers support LFD1. It takes the shortest of the
original LFB1 gzip and LFD1 compressed at level 6, level 9 and level 9
with filtered matching. A tie keeps the original. This costs up to three
compression passes at publication. The decoder and on-disk contract stay
the same. Use `best` for the older single-pass choice and plain LFB1 for
older readers.

## Measured byte counts

| Painting | Plain gzip | LFD1 gzip 6 | Small gzip | Expanded program |
| --- | ---: | ---: | ---: | ---: |
| Last Ferry | 20,673 | 4,741 | 4,642 | 69,048 |
| North Mole | 2,150 | 1,403 | 1,391 | 6,260 |
| Reed Light | 5,196 | 4,462 | 4,231 | 42,032 |
| River hours, one passage | 684,141 | 344,972 | 324,345 | 1,932,492 |
| River hours, three passages | 1,790,884 | 941,236 | 888,112 | 5,311,684 |

Both editions are 320 × 180 at 12 Hz with five currents. The complete
offline file embeds the pack as base64 alongside the controls and both
Wasm modules. These sizes depend on the reader revision. The last three
columns model an HTTP server gzipping that same HTML at level 6.

| Edition | Plain HTML | LFD1 HTML | Small HTML | Plain HTML.gz | LFD1 HTML.gz | Small HTML.gz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| One | 946,915 | 494,691 | 467,187 | 705,205 | 364,081 | 343,500 |
| Three | 2,422,575 | 1,289,711 | 1,218,879 | 1,818,735 | 965,801 | 911,913 |

## When does the download pay for expansion?

The table gives the **extra milliseconds the reader can spend** and still
break even with a plain gzip. For a serial download at R decimal Mbps that
budget is `0.008 × bytes saved / R`. Use the actual served file when
applying it. These are pack-only calculations, assuming equal latency,
no caching, no compression by intermediaries and no overlap with decoding.

| Edition and encoder | 1 Mbps | 10 Mbps | 100 Mbps | 1 Gbps |
| --- | ---: | ---: | ---: | ---: |
| One, LFD1 | 2,713.35 | 271.34 | 27.13 | 2.71 |
| One, small | 2,878.37 | 287.84 | 28.78 | 2.88 |
| Three, LFD1 | 6,797.18 | 679.72 | 67.97 | 6.80 |
| Three, small | 7,222.18 | 722.22 | 72.22 | 7.22 |

For example, at 10 Mbps the smaller three-passage pack buys 722 ms for
expansion. On a gigabit link a 10 ms penalty would cost 2.78 ms overall.
On a warm cache there may be no transfer to save. The smallest two controls
save less than one millisecond each at 10 Mbps.

## Playback timings

Medians in ms on one Ryzen 7 7800X3D under heavy contention (one-minute
load average around 72 on 16 logical CPUs). **No reliable speed ordering**
emerged. In every comparison against plain gzip, the middle ten of twelve
paired loading differences included both signs. The three-passage LFD1
native load penalty had a median of 11.80 ms and a middle-ten range of
−12.76 to +86.79 ms. The nominal 576 Mbps crossover is therefore very
uncertain. Repeat on the intended host before making latency decisions.

| Edition | Encoding | Native load | Native draw | Native batch | Browser inflate | Open | Through first draw | Seek |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| One | Plain | 9.29 | 0.185 | 99.88 | 25.23 | 3.04 | 34.29 | 0.384 |
| One | LFD1 | 10.66 | 0.190 | 142.24 | 13.64 | 11.77 | 26.30 | 0.375 |
| One | Small | 11.35 | 0.194 | 110.84 | 16.54 | 8.66 | 28.72 | 0.398 |
| Three | Plain | 31.15 | 0.198 | 144.66 | 75.79 | 11.71 | 85.12 | 0.447 |
| Three | LFD1 | 46.49 | 0.197 | 161.39 | 29.29 | 24.70 | 60.27 | 0.516 |
| Three | Small | 28.48 | 0.194 | 152.69 | 50.50 | 28.90 | 93.57 | 0.533 |

[Raw trials and results](serving.json) include the controls, reader and
decoded program digests, browser version, zlib version, trial order and
the estimated net milliseconds saved at each rate. Crossover is null
when the median paired penalty is nonpositive. Each runtime discarded a
warm-up of every mode, then ran all six mode orders twice per scene.
Medians of individual stages need not sum to the median total.

* Native `--bench` reports internal load after allocation and the median
  of 384 sequential draws after 16 warm-ups. Held poses count. Batch is
  elapsed time for one fresh `--sample-stream` process with 256 random
  and boundary seeks including startup, loading, IPC and one RGBA centre
  pixel per sample.
* Headless Chromium starts with gzip and Wasm bytes in memory. Inflate
  uses DecompressionStream. Open includes Wasm instantiation, copying,
  expansion and indexing. Through first draw includes both prior stages
  and the first RGBA copy. Seek averages 256 resident full draws and
  centre-pixel reads on the same sequence. The two seek columns cover
  different work. Both exclude presentation, lighting and flow controls.
  Browser timing excludes HTML parsing, base64 extraction and network.
* The harness compares every restored program byte in Wasm and every
  sampled centre pixel across encodings and runtimes. Full-frame
  verification is separate in [check.py](check.py).

### Working memory

Expansion is in place. LFD1 has the same uncompressed byte count as LFB1.
The desktop reserves 32 MiB for words and two 1720 × 720 RGBA buffers
(9.45 MiB together) plus tables and platform allocations. In the browser
the inflated array and the Wasm copy coexist during open. Wasm grows in
64 KiB pages for program and index plus a page-rounded RGBA plane.
JavaScript holds another RGBA array (230,400 bytes here). The harness
makes additional untimed copies for validation. These figures describe allocation
sizes. Peak resident memory was not measured.

## Reproduce

Run from the repository root with Python 3, Node, Playwright and local
Chromium. Set CHROME to its path. For both editions use an approved clip
in `source` with at least 152 samples and the [compiler dependencies](../../experiments/signals/FALLS.md).
The source clip is external. Compare decoded SHA-256 values before
expecting identical sizes. Running `serving.py` without `--river` uses
only the three repository controls.

```sh
out=$(mktemp -d)
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export OPENBLAS_NUM_THREADS=1
python3 experiments/signals/falls.py "$source" "$out/compact" \
  --player "$PLAYER" --width 320 --hz 12 --streams 5 --frames 49
python3 experiments/signals/falls.py "$source" "$out/braid" \
  --player "$PLAYER" --width 320 --hz 12 --streams 5 --frames 49 --braid-samples 152
python3 -B blood-native/transport/serving.py --river \
  "$out/compact/demo.qfp.gz" "$out/braid/demo.qfp.gz" > "$out/serving.json"
python3 -B blood-native/transport/test_serving.py
python3 -B blood-native/transport/lfd.py small "$out/braid/demo.qfp.gz" "$out/demo.qfp.gz"
node studio/current/edition.mjs "$out/demo.qfp.gz" "$out/river.html"
```

As a negative control run `python3 -B blood-native/transport/serving.py --inject`.
It flips a reference pixel and must fail with `Native and Wasm seek probes differ`.
