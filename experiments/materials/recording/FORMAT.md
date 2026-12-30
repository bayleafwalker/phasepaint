# A sampled run, version 1

This experimental transport carries **one sampled run** of one to sixteen
unsigned integer signals. It can hold counters and flags. No expressions,
file references, host callbacks or executable code are present. This is a
companion to a material, independent of the painting decoder.

All multi-byte numbers are unsigned little-endian. Reject input over 64 MiB.
The first 16 bytes are ASCII MTS1, followed by three 32-bit words giving
milliseconds per sample (1–86,400,000), sample count (1–4,194,304) and
signal count (1–16). Sample zero is at time zero. A query between samples
returns the previous sample. Clamp nonnegative times after the last sample
to that last sample. Reject negative, fractional or unsafe millisecond inputs.

Split the stream into blocks of 256 consecutive samples. The last may be
shorter. Immediately after the header are B+1 absolute 32-bit file offsets,
where B is the number of blocks rounded up. The first offset must be exactly
16 + 4(B+1). The last must equal the file size. Each pair marks the start
and exclusive end of a block. Offsets strictly increase.

A block starts with a complete row of 32-bit signal values in manifest order.
Remaining bytes are zero or more records. Each record has an 8-bit local
sample index (1 through 255, strictly increasing within that block and less
than its sample count), a nonzero 16-bit mask with no bits beyond the signal
count, then one absolute 32-bit replacement per set bit, low bit first.
The low bit denotes the first signal. Values persist until replaced.
A record may explicitly repeat a value. No padding or trailing data.

A reader validates the whole structure on open. Seeking then touches one
block. The manifest owns units, column order, model revision, parameters and
meaning. A generic reader cannot prove a particular model is correct. The
queue mapping uses arrived, waiting, busy, delayed, acknowledged, dead,
oldest waiting age in milliseconds measured for the head of the FIFO, and
a route activity mask. The queue host checks conservation before display.
One row is a point sample. Events between points, identities and precise
completion times require the model or an additional event log.
