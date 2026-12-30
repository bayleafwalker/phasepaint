# Portable playback corpus v1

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
invalid requests exit 2 with empty stdout. Diagnostics then go to stderr.
For other host interfaces use cases.json directly. Its ordered objects
identify the format, painting and request. Accepted cases include width,
height, pixels (a raw file name) and events (an array). Invalid cases
include a reject reason. The checker's result pairs count accepted views
and correctly rejected requests, respectively.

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
indexing. All paintings themselves are valid.

Report the implementation, operating system, CPU architecture, kit digest,
formats attempted and exact results. Describe any reference code consulted.
A matching run covers only these finite cases. Additional readers, paintings
and hardware need separate evidence.
