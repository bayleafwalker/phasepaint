# Portable playback corpus v2

Implement a reader from the documents in this directory. The archive
contains no decoder or renderer. Use the same binary interface for all
five formats. The optional Python 3.9+ driver launches a fresh process for
each case and compares bytes. Run only a trusted local decoder.

```sh
python3 check.py -- ./my-reader '{painting}' '{request}'
python3 check.py --format PN01 -- ./my-reader '{painting}' --view '{request}'
```

The two placeholders become absolute paths. Each case must finish within
30 seconds. On success exit 0, write tightly packed opaque RGBA8 to stdout
from top left in row order, and write active event names in file order
to stderr, each followed by one LF. No events means empty stderr. On
invalid requests exit 2. On invalid paintings exit 3 before restoring
the request. Both failures require empty stdout. Diagnostics go to stderr.
For other host interfaces use cases.json directly. Its ordered objects
identify the format, painting and request. Accepted cases include width,
height, pixels (a raw file name) and events (an array). Invalid cases
include a reject reason. A stage of media identifies invalid paintings.
The inputs array gives SHA-256 digests in painting and request order.
Each result triple counts accepted views, rejected requests and rejected
paintings in that order.

1. Read PP01.md. Check the directory and use DATA after verifying its
   stored checksum. Inflate a gzip member when present. Bind PR01 to
   the **original complete file** before decompression or conversion.
2. Select by the decoded magic. For LFD1 expand spans as described in
   LFD1.md before applying LFB1.md. For QFP1 and QFP2 use QFP.md.
   For PN01 use PN01.md. Indexed and panoramic editions have no events.
   PP01 metadata supplies layered clock names. For PN01 metadata, if
   present, the title and ordered clocks must agree with the panorama.
3. Restore PR01.md. Free clocks advance from the absolute sample.
   Each hold overrides just its named clock. Evaluate the requested
   viewport at the specified destination size with no previous state.

The final unsigned sample comes first. The layered cases include an event
just before, at and after its boundaries. Indexed requests have no holds,
so some inputs intentionally repeat. Invalid semantic cases have correct
request checksums. The coordinate overflow case tests arithmetic before
indexing. Each format also has six invalid paintings. These cover a damaged
DATA checksum, a duplicate escaped title, a damaged gzip checksum and
three format-specific constraints. The associated PR01 binds to the
malformed file. Each inner fault has valid outer checksums. The checker
verifies the supplied input digests before each run to catch missing
or damaged files. Use a trusted archive.

## Optional resource and fitting checks

PLAYBACK.md defines the counts. Accepted cases include `frame` for one
sample and `playback` for all samples with the same holds. In these modes
return a JSON object with the named integer counters and scope, either
directly or nested under `work`. For `fit`, write the raw fitted PR01 to
stdout. The `fit` field stores those bytes in lowercase hexadecimal. Use a
4,096-byte output budget. Error status rules apply in every mode.

```sh
python3 check.py --compare frame -- ./my-reader '{painting}' --inspect --from '{request}'
python3 check.py --compare playback -- ./my-reader '{painting}' --inspect-playback --from '{request}'
python3 check.py --compare fit -- ./my-reader '{painting}' --fit --from '{request}' --output-bytes 4096
```

## Optional moving camera checks

Run the additional 126 views with a reader that accepts bare gzip QFP
files and PR01. Each request binds to the original compressed file.

```sh
python3 check.py --compare cameras -- ./my-reader '{painting}' '{request}'
```

The same `--format` filter selects QFP1 (42 views) or QFP2 (84).
Each painting has 10 pan positions, 10 alternating views, a 12-step
tour and 10 zoom requests including mixed reduction and enlargement
and two 3440 × 1440 outputs. Follow the order of `cameras.json` when
testing a resident reader. Reuse one instance per painting. The checker
itself starts a fresh process for every request. Report these modes
separately because only the former exercises reuse of previous views.

The camera manifest adds `path` and zero-based `step` to identify a
request within its sequence. Compare the SHA-256 digest of the complete
packed RGBA8 output with `rgba256` in lowercase hex. All indexed event
lists are empty. These witnesses cover the final image. Timing, memory
use, intermediate damage and physical display cadence need separate
measurements. The format and output limits are unchanged.

Report the implementation, operating system, CPU architecture, kit digest,
formats attempted and exact results. Describe any reference code consulted.
A matching run covers only these finite cases. Additional readers, paintings
and hardware need separate evidence.

## Compact indexed playback

Run the 12 cases in grid.json with a trusted reader.

```sh
python3 check-grid.py ./my-reader
```

Each case supplies a gzip painting and a grid-NAME.pr request. Verify
painting256 and request256 against the original bytes. Use PLAYBACK.md
for the compact policy. With P denoting the painting path, R the input
request and F the fitted record, the driver appends these arguments.

```text
P --fit --from R --spans S --output-bytes B --grid-pixels C --grid-strips N
P --inspect-playback --from F --grid-pixels C --grid-strips N
P --request F --grid-pixels C --grid-strips N
```

S, B, C and N are spans, bytes, cells and passes in the manifest.
Return fitted PR01 bytes, then a JSON work object (optionally under
`work`), then packed RGBA8 in separate invocations. Compare the record
against hex `fit` and the frame against `rgba256`. Exit 2 with empty
stdout for the two rejected fits and for exact inspection of R before
resizing in strict, partial, short-row, one-pixel and short-pass. All indexed
frames have empty stderr. Other cases include 64 passes, an ultrawide
destination and one pixel.

In across and stationary, pixel (13,7) reads from outside the crop.
Two commands target world position (9,358). At sample 6 the second
reads row 2, producing CC BB AA FF. At sample 7 its shift becomes zero
and leaves the earlier read of row 1 visible as 55 66 77 FF. The
five sampled rows take three passes. The four-pass policy charges
132 spans. A ceiling of 131 refuses the same request at every size.

## Regional reconstruction

Use PI01.md, PN01.md and PR01.md to reconstruct a view directly from
regional.pi. No cut or rendering code is included. Each regions.json
case names a saved request (name plus .pr), world crop and reference
reads as [byte offset, byte count] pairs. Adjacent reads may be split
or combined. The sum is the cold read budget including the directory.
The input256, request256, cut256 and rgba256 fields are lowercase
SHA-256 digests of the index file, request, exact PN01 bytes and packed
pixels respectively. Pixel witnesses come from the full painting.

```sh
python3 check-regions.py ./my-reader
```

The driver appends `--region FILE X Y W H --max-read N` to the supplied
command. Return the cut on stdout or packed pixels when also given
`--request FILE`. Use the same error exits as above. The driver tests
a one-byte shortfall, an unrelated request and corruption inside and
outside the dependency set. Instrument the reader separately to check
actual reads. Three water views show the same reflection at sample zero,
with a boat hold and at the maximum unsigned 64-bit sample with a tide
hold. A far corner and the full overview exercise both spatial extremes.

## Timed playback

TIMED.md specifies TK01 camera cuts, TD01 dense performances and TC01
sparse clock columns. Each take binds to the matching painting via PR01.
The 121 valid cases include direct jumps and backward seeks. The 139
negative cases include bad timestamps, origins, column indices, ratios
and checksums. Read timed.json in order. All times and deadlines are
decimal strings to preserve unsigned 64-bit values.

```sh
python3 check-timed.py ./my-timed-reader
python3 check-timed.py ./phasepaint-render '{painting}' --take '{take}' '{us}'
```

The driver fills the three placeholders or appends three arguments to the command, the absolute painting
path, the absolute take path and microseconds from the start. Report the
same pixels and events as for ordinary views. Reject a malformed take
with exit 2 and empty stdout even if the damaged key lies in the future.
For an SDK with a separate seek API, compare against the supplied PR01
request. The deadlines array gives absolute microseconds for event-aware
and visual-only scheduling in that order. Zero means no reachable wake.
The subprocess driver checks pixels, event names and rejection behaviour.
It leaves request and deadline checks to consumers of the API.
