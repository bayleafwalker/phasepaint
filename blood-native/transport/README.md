# LFD1 span transport

Use this optional encoding when a painting spends significant space on
span addresses. It preserves the exact [LFB1 program](../life/README.md#program-contract),
including every pose, colour, clock and event. Native and Wasm players
expand it once during loading. There is no new rendering path.

[Serving measurements](SERVING.md) cover both River hours editions,
the three repository controls and the optional `small` encoder. It tries
three gzip settings on LFD1 and keeps the original gzip on a tie.

[Revision delivery](REVISIONS.md) reuses the unchanged poses in an
already cached pack when sending an edit of the same painting.

[Versioned delivery](DELIVERY.md) builds a static edition directory and
automatically chooses verified cache, patch or full download in Chromium
and native Blood hosts. The previous edition remains available.

[Seekable pose groups](PAGES.md) let a cold reader draw an exact
window of motion early and reuse the completed program in that cache.

[Hidden paint](TRIM.md) drops paint that no host can ever show. Layered
works shrink by up to a third beyond `small`, with the same picture.

## Use

From the repository root with Python 3 on a little-endian host, choose a
new destination. The source remains untouched. `best` keeps the supplied
gzip if packing would not reduce its size. `pack` always writes LFD1 and
`unpack` takes LFD1 back to ordinary LFB1 for older hosts. The decompressed
body is identical. A gzip timestamp or compression setting can change.

```sh
out=$(mktemp -d)
python3 blood-native/transport/lfd.py pack experiments/living/ferry/last-ferry.qfp.gz "$out/demo.qfp.gz"
python3 blood-native/transport/lfd.py unpack "$out/demo.qfp.gz" "$out/restored.gz"
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
PP_PACK_DIR="$out" "$PLAYER" --events demo 288
python3 -B blood-native/transport/check.py
```

Add paths to additional plain `.qfp.gz` files after `check.py` for local
comparisons. Playback still uses `PP_PACK_DIR` and the ordinary gallery
filename rules. Converting a file changes its distribution digest. Regenerate
any manifest or revision binding that addresses the gzip bytes before
distributing the result.

## LFD2

LFD2 is the same transform of an LFB2 program, with magic `LFD2`. A span's
position is already its address `y*width + x`. Gap and length are shortest
unsigned LEB128 values of at most five bytes and at most 4,294,967,295.
Expansion still never overlaps unread bytes. The desktop player and
libphasepaint expand it with [large.blood](../life/large.blood). The tool
here packs LFB1 only. [The reference writer](../../assurance/large/vectors.py)
produces LFD2 test files.

## Measurements

Both columns use Python gzip level 6 on the same program. Times are medians
of six alternating runs on one workstation. Each run starts one native
process, loads the pack and transfers ten complete RGBA crops through a
pipe at repeated, reversed and distant samples. These measurements include
startup and transfer noise. They do not measure display rate.

| Work | Plain bytes | Packed bytes | Saved | Plain ms | Packed ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Last Ferry | 20,673 | 4,741 | 77.1% | 17.18 | 16.89 |
| North Mole | 2,150 | 1,403 | 34.7% | 12.65 | 12.84 |
| Reed Light | 5,196 | 4,462 | 14.1% | 12.69 | 13.86 |
| Waterfall, three periods | 564,059 | 276,698 | 50.9% | 25.22 | 29.82 |
| Waterfall, five periods | 706,202 | 355,411 | 49.7% | 30.18 | 30.33 |

The two optional [waterfall](../../experiments/signals/REEL.md) inputs
are 320 × 180 at 12 Hz with periods 31–33 and 47–51. Their decoded
SHA-256 digests begin `13b7ede24eaaec0f` and `f45bcef06c196ad8`.
The transfer saves roughly half the bytes here. It adds load-time work
and leaves the decoded memory requirement unchanged.

## Wire contract and checks

Keep the LFB1 word count and absolute pose offsets. Change only the magic
to ASCII LFD1 and replace each pose's span pairs with the following
right-aligned byte sequence. All unused bytes on the left are zero.

1. For a span [a,b) in 1720-stride addressing compute its compact start
   `s = (a // 1720) * width + (a % 1720)` and length `b - a`.
2. Write `s - previousEnd + 1`, then length. Each is a positive, shortest
   unsigned LEB128 value using at most three bytes. Initially previousEnd
   is zero for each pose. Advance it to `s + length`.
3. Skip leading zero bytes when decoding. Expand exactly one pair per
   eight original bytes, requiring the last code to end at the pose boundary.
   The positive first value makes the start unambiguous. Empty poses
   occupy zero bytes. A span cannot cross a row.

The [Blood decoder](../life/transport.blood) expands in place. Each pair
uses at most six bytes for an eight-byte destination. The decoder verifies
that writing a pair cannot overwrite unread bytes and bounds offsets
before every read. A failed expansion invalidates the working buffer.
The regular program index validates the result before rendering. The
journal digest is computed after expansion, so one painting delivered
through either representation shares its history.

The offline tool accepts one gzip member up to 32 MiB plus 64 KiB on the
wire and at most 32 MiB expanded. Tests cover malformed headers, impossible
indices, invalid or truncated codes, cross-row spans, trailing data, empty
poses and large gaps. They compare the Wasm memory after indexing with
the original bytes, compare native output, verify event and supplied-phase
parity and ensure replay through both transports preserves one journal entry.
