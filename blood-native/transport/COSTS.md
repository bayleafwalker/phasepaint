# What will a visit cost?

Run this locally with Node 24 and Python. Pick a fresh destination. The tour
opens at zero, jumps to one minute and 45 days, then returns to zero. Each
stop reads twelve consecutive samples. Change the itinerary with repeated
`--seek` sample numbers, `--window` and repeated `--step` group sizes.

```sh
python3 blood-native/transport/costs.py "$runs/islands-bridge/demo.qfp.gz" \
  --base "$runs/islands-drift/demo.qfp.gz" --html delivery.html > report.json
```

Open the HTML directly. Switch between opening, tour and complete copy.
Set a per-request byte allowance to see how sensitive the choice is. An
allowance of 20,000 bytes changes the Bridge tour winner from four poses
to twelve. This is a hypothetical cost, independent of latency.

| Painting | Single file | Smallest paged opening | Smallest paged tour | Smallest complete paged copy |
| --- | ---: | ---: | ---: | ---: |
| Inlet | 15,592 | 15,616 | 15,616 | 15,616 |
| Drift | 909,915 | 115,629 | 672,042 | 902,047 |
| Bridge | 1,050,806 | 127,529 | 689,987 | 1,042,164 |

[Receipts](cost-results.json) cover groups of 4, 12, 24 and 48 poses.
For both waterfalls the three paged minima come from 12, 4 and 48 poses
respectively. Send Inlet whole at these settings. A visitor holding the
exact compressed Drift can rebuild Bridge from 789,890 patch bytes.
The earlier Shoulder to Drift patch was 92,073 bytes. These patches start
from complete files. A viewer with a few groups in cache cannot apply them.

The browser reader runs in Node with local file responses. The report
counts the directory once and each compressed group once. Every visited
sample must reproduce the complete program's Wasm pixels and events.
The full reconstruction must match the decoded file digest. A patch
must restore the exact compressed target. The optional `--recovery FILE`
reports an independent file length without checking its contents.
Player downloads, cache eviction, metadata for revision delivery, headers,
hosting and CPU costs are outside these numbers. No source frames are embedded.
