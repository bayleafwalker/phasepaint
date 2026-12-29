# Delivering a corrected painting

An edge correction to River hours needed **18,139 bytes** on a reader
with the prior edition cached. The complete revised pack was 888,263
bytes. The reader rebuilt the same program and native Blood and Chromium
agreed on all six complete frames tested. This is an optional delivery
step before opening a painting. The native and Wasm players stay unchanged.

## Usage

Keep one full pack available. Offer a patch only to readers with the
matching base. From the repository root, set `base` and `edit` to two
existing gzip packs and create new files as follows.

```sh
out=$(mktemp -d)
pin=$(python3 -B blood-native/transport/revision.py make "$base" "$edit" "$out/edit.lfr")
python3 -B blood-native/transport/revision.py apply "$base" "$out/edit.lfr" "$out/demo.qfp.gz" "$pin"
cmp "$edit" "$out/demo.qfp.gz"
```

The creator checks both programs and declines to write a patch if it
would be at least as large as the full pack. It prints the SHA-256 of
the patch. Supply this digest through a trusted manifest alongside the
inflated base digest and the URL for the full edition. SHA-256 checks
integrity, so the manifest needs its own trusted origin. Never take the
expected digest from the patch supplier without verifying the source.

On a secure web origin, cache the **inflated transport bytes** handed to
`openProgram`. For LFD1 the bytes returned by `copyProgram()` are already
expanded into LFB1 and will fail the base check. After a successful
revision keep the returned bytes for the next update.

```js
import {applyRevision} from './blood-native/transport/revision.mjs'
import {openProgram} from './experiments/living/lifeblood/program.mjs'

async function revisedReader(wasm, cachedBytes, patchBytes, pin) {
  const bytes = await applyRevision(cachedBytes, patchBytes, pin)
  const program = await openProgram(wasm, bytes)
  program.draw(0)
  return {bytes, program}
}
```

Keep the old player until the replacement opens and draws. Fall back
to the full verified pack on any failure, missing base or unsupported
browser. Cap incoming bytes before passing buffers to the reader. A host
needs to decide when to switch scenes, migrate editorial state or remap
clocks. This utility does no network fetching or automatic installation.

## Evidence

[Recorded trials](revisions.json) include digests, exact sizes, native
frame digests and eight alternating pairs of browser times. The control
edits change one channel of the first layer colour. River hours uses the
actual 320 × 180 five-current braid before and after edge balancing.

| Edit | Previous gzip | Full update | Patch | Literal bytes |
| --- | ---: | ---: | ---: | ---: |
| Last Ferry, LFB1 | 20,673 | 20,674 | 145 | 1 |
| Last Ferry, LFD1 | 4,642 | 4,643 | 149 | 1 |
| North Mole, LFD1 | 1,391 | 1,393 | 149 | 1 |
| Reed Light, LFD1 | 4,231 | 4,232 | 148 | 1 |
| River hours, LFD1 | 941,236 | 888,263 | 18,139 | 21,793 |

The River patch saved 97.96% of the update and would save 696 ms at
10 Mbps, 69.6 ms at 100 Mbps or 6.96 ms at 1 Gbps before processing.
An unrelated North Mole to Last Ferry replacement cost 5,278 patch
bytes versus 4,642 complete. Send the full pack in that case.

The River program grew from 5,311,684 to 5,312,548 bytes. Matching
pose prefixes and suffixes survived this shift and gave a 31,979-byte
patch. Reusing additional unchanged sequences inside poses brought it
down to 18,139 bytes in 624 operations. Chromium 159 median times were
30.55 ms for full gzip inflation and 26.4 ms for verified patch apply
from an inflated base. The latter ranged from 19.6 to 103.4 ms under
load. Both paths started with in-memory bytes. Full inflation included
no digest check. Timings exclude network, retrieving the base, initial
inflation of a compressed cache entry, opening the player and drawing.
The reliable saving here is transfer size. A local CLI restore must
also recompress the complete result and verify the compressed digest.

### Reproduce

Python 3 and Node 24 run all control cases. Set PLAYER for native full
frame comparisons. Set CHROME to use local headless Chromium and
Playwright instead of Node for the browser API checks.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
python3 -B blood-native/transport/test_revision.py
python3 -B blood-native/transport/check_revision.py
python3 -B blood-native/transport/check_revision.py --river "$base" "$edit"
```

The measured files were `braid-compact/demo.qfp.gz` and
`rill-small/demo.qfp.gz` in the host-local waterfall delivery set. For
another approved source use [the compiler](../../experiments/signals/FALLS.md)
with `--width 320 --hz 12 --streams 5 --frames 49 --braid-samples 152`
for both, adding `--transport lfd1` for the base and
`--balance-edges --transport small` for the revision. Results will vary.
No footage or patch payload accompanies the evidence.

The suite compares all target bytes, restores exact gzip, and checks
complete RGBA frames at samples 0, 1, 71, 288, 2⁵³−1 and 0 again.
Both readers rejected 22 cases, including a stale base, incorrect pin,
truncated and concatenated streams, invalid operation counts, out-of-bounds
copies, incomplete literals and digest mismatches. Corrupt internal data
was re-pinned so the outer integrity check could not mask decoder bugs.
The CLI additionally rejected a wrong recompression digest. Unit tests
cover 100 seeded replacements with empty poses, layer and length changes,
mixed LFB1/LFD1, stale revisions and output collisions.

## LFR1 contract and limits

A patch is one zlib stream. All integers are unsigned little-endian.
The 119-byte body header consists of ASCII LFR1, target byte length and
operation count as two u32s, three 32-byte SHA-256 values for the
inflated base, inflated target and target gzip, one gzip recipe byte
and the exact ten-byte target gzip header. Recipes 0, 1 and 2 mean
zlib levels 6, 9 and filtered 9. Gzip optional header fields are
unsupported. Across zlib versions the compressor may differ. The CLI
refuses a mismatch. The web reader consumes the verified inflated target
and has no reason to recreate the gzip.

Each operation is a u32 base offset and a positive u32 length. Offset
0xffffffff inserts that many following literal bytes. Every other
offset copies from the immutable base. The output must fill the stated
length exactly and consume the entire body. Inputs are capped at 32 MiB
plus 64 KiB on the wire, programs at 32 MiB and operations at 100,000.
The decompressed patch limit is 32 MiB plus 800,119 bytes. Peak memory
can be several times the expanded size because input snapshots, stream
buffers, the output and both players can coexist. A smaller patch does
not reduce the size of the drawing buffers.

The encoder aligns layers and poses by ordinal. It merges adjacent runs,
matches common ends, and indexes 16-byte anchors only in changed segments
of at most 4,096 bytes. It reserves room for the remaining ordinary
prefix, literal and suffix operations. Large changes or reordered layers
can lose reuse. Keep a direct patch per supported base and a full pack
for every edition. This avoids dependence on a chain of intermediate files.
