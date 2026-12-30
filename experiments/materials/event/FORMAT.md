# Portable queue comparison format

The JSON package carries the complete records for two branches, their initial
rules, and every policy edit needed to recompute them with the v1 scheduler.
The history comparison uses the event cursor as the index into those records.
Field order in JSON is immaterial.

| JSON field | Meaning |
|---|---|
| `format` | `phasepaint.queue-comparison/1` |
| `tickHz` | 3600 ticks per second |
| `focus` | Integer letter ID to highlight in both histories |
| `initial` | `rate`, `bad`, `limit`, `outage`, `classified`, `shared` from the v1 queue model |
| `branches` | Two branch objects in comparison display order |
| Branch `edits` | Increasing positive `tick` and `patch` pairs changing `limit`, `outage` or `classified` |
| Branch `events` | Base64-encoded complete MEV1 byte stream |
| Branch `samples` | Base64-encoded eight-channel 100 ms MTS1 byte stream |

Use the [queue model at 8d930c5](https://github.com/bayleafwalker/phasepaint/blob/8d930c5b82431869a826a0c327804d7504ee437b/experiments/materials/queue/model.mjs)
to recompute. Apply edits before completions at that tick. A retry already
committed under a previous policy still rejoins when due. Simultaneous events
keep their insertion order from the simulation. The published fixtures put the
earlier edit first.

## MEV1

All multibyte values use little-endian order. The header has four bytes
`4d 45 56 31` (ASCII MEV1) and a 32-bit unsigned event count. Exactly
eight bytes follow per event. The prototype bounds the event count at 20,000
and ticks at 1,000,000.

| Record offset | Field |
|---|---|
| 0–3 | Unsigned absolute integer tick |
| 4–5 | Signed message number. Positive numbers are lane A. Negative numbers are lane B, displayed as `B` followed by the absolute number |
| 6, bits 0–2 | Kind. 0 arrives, 1 starts, 2 delivers, 3 enters dead-letter queue, 4 enters delay, 5 rejoins |
| 6, bits 3–7 | Reason. 0 no failure, 1 permanent, 2 transient |
| 7, bits 0–3 | Worker number 1–5, zero when absent |
| 7, bits 4–7 | Attempt 0–3. Starts increment it, other events carry it unchanged |

Ticks never decrease. The offset of zero-based event `i` is `8 + 8*i`.
Seek to a tick with an upper-bound search and apply the complete prefix up
through that tick. Seek to an ordinal to apply only the first `n` events even
when the next event has the same tick. The view labels event numbers starting
at one. A `rowAt(tick, ordinal)` call requires all earlier ticks to be
included and all later ticks excluded.

## Sample and replay checks

The reader parses both streams into owned data. It validates worker ownership,
lane FIFO order, elapsed service and retry times, observed decision against
policy, and the final drain. It projects counts while opening the event record
and uses that index for repeated seeks. It checks every MTS1 row against the
projected exact row after the last event at that sample tick. Its runtime
does not reconstruct the scheduler's choice of worker or check a publisher's
identity. The separate recomputation command checks the complete records.

MTS1 channel order is arrived, waiting, busy, on delay, delivered, dead,
oldest waiting age in milliseconds, activity mask. The age is the larger of
the two lane heads' ages or zero when neither lane has a waiting task. The mask
combines event kinds in the trailing 360 ticks, excluding the lower endpoint
and including events through the cursor. MTS1 rounds a requested time down to
the previous 100 ms sample and clamps beyond its endpoint. The exact reader
uses the recorded tick directly. The native sample reader accepts the unchanged
[MTS1 format](../recording/FORMAT.md).
