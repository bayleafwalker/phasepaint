# Shorten persistent seams in River hours

> Counts on this page use the first-passage limit, which rejects the
> recording itself. [Corrected counts](../../assurance/river/LIMIT.md) are lower. To reproduce the
> ones here, add `--limit first` to audits and `--seam-limit first` to
> builds.

A join can pass the whole-boundary contrast check and still leave a
bright dot on screen for two minutes. Add `--edge-dwell` to the
[individual repair](falls_edges.md) for a 12 Hz River hours painting.
This changes which existing inks the compiler assigns at a boundary.
The native Blood player, timing and transport formats stay unchanged.

## Measure the repair

Start with the four-current **islands-shoulder** edition in the
[individual recipe](falls_edges.md#compile-and-verify). Set `shoulder`
to its directory and keep the original clip and native player paths.

```sh
export OPENBLAS_NUM_THREADS=1
drift=$(mktemp -d)/islands-drift
python3 experiments/signals/falls.py "$source" "$drift" --player "$player" \
  --streams 4 --frames 49 --braid-samples 152 --only-selected \
  --anchors experiments/signals/waterfall-anchors.json \
  --marks experiments/signals/waterfall.json --balance-edges --margins 2 10 0 \
  --transport small --individual-edges --edge-dwell
python3 experiments/signals/falls_dwell_test.py
python3 assurance/river/daylight.py "$source" "$drift" --player "$player" --strict
python3 assurance/river/daylight.py "$source" "$drift" --player "$player" --individual --dwell
python3 assurance/river/check_daylight.py --compare "$shoulder" "$drift" --source "$source"
python3 experiments/signals/falls_dwell_check.py "$source" "$shoulder" "$drift" --player "$player"
```

[Measured outputs](falls_dwell_results.json) include pack digests.
Each row below measures 640 pixel pairs across 1,440 complete frames
from native `--flow-stream`. A pair counts once each sample its RGB
RMS contrast exceeds the strongest observed camera contrast for
that pair under the same light. A severe sample exceeds it by more
than five levels. The last two profiles were excluded from fitting.

| Seed / variation | Excess samples | Severe samples | Longest uninterrupted run, samples | Sum of excess |
|---|---:|---:|---:|---:|
| 71 / 100 | 16,896 → 6,570 | 4,463 → 1,172 | 1,440 → 71 | 62,145 → 20,261 |
| 401 / 100 | 16,813 → 6,536 | 4,401 → 1,152 | 1,440 → 67 | 61,549 → 19,970 |
| 71 / 0 | 17,089 → 6,728 | 4,536 → 1,206 | 1,440 → 68 | 62,845 → 20,680 |

The independent daylight audit agrees on counts, longest run and
summed excess for 71 / 100. Its longest severe run fell from 367
samples to four. A weaker excess remains for 71 samples at
(253,100)–(253,101) starting at sample 347. At least one edge
still exceeds its reference on 1,438 of 1,440 frames.

Across independent poses and all 1,024 grades the aggregate audit
passes all 78,113,792 checks. The stricter individual test still
fails on 130 of 640 edges, down from 144. The number of affected
edge-grade combinations fell from 98,689 to 88,857. The largest
individual excess stayed at 23.135 levels. These measures describe
contrast on this shot. Visibility still needs eye review.

Only 88 boundary pixels changed. All 17,325 varying pixels survived.
Aligned motion changed from 18.079 to 18.078 and aligned RGB error
rose from 7.248 to 7.259. Boundary motion RMS fell from 15.6564
to 15.5857.

| Payload in bytes | Shoulder | Drift |
|---|---:|---:|
| Compressed pack | 908,858 | 909,915 |
| Inflated transport | 5,290,688 | 5,297,448 |
| Manifest and first of 12 groups | 115,525 | 115,629 |
| Manifest and all groups | 914,269 | 915,325 |

With Shoulder cached, the verified [revision patch](../../blood-native/transport/)
is 92,073 bytes and restores the exact compressed Drift pack. These
are payload sizes before HTTP overhead.

## Objective and limits

The compiler uses the Blood driver at the first integer millisecond
of each 12 Hz sample for 120 seconds, seed 71, full variation and no
holds. Each positive excess e adds 1 + 0.5e + 0.1e² to the original
cost. Each uninterrupted run of k positives adds 0.15k(k−1)/2.
The observation ends at 120 seconds without wrapping. Weights are
heuristic. Other start times, controls and clocks can change the runs.

A second pass on the same adjacency forest preserves every previously
clear edge and the global peak. A failing edge can trade its own peak
against duration up to its original pre-individual bound and the global
Shoulder peak. Per-pixel cyclic motion must retain 55–120% RMS, at
least 80% of changes and cosine similarity of at least 0.55 against
both earlier stages. A static quantization error can persist across
the entire day, so unprotected static ground can also switch to an
existing ground ink within 20 RMS levels. It stays static. Held pixels
and locked cycle endpoints stay fixed. Only the independent audit
checks the whole-boundary daylight result.
