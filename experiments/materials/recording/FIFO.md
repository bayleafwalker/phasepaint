# Reading a queue signal in C99

A drawing can bind its immutable object `inbox` to a named reading.

```json
{"signal":"waiting","type":"u32","unit":"messages"}
```

[The native adapter](fifo.h) takes this already-decoded binding, samples
one [MTS1 recording](FORMAT.md) and returns either a value or a reason
to show **Unavailable**. An empty queue has a real reading of zero.
The adapter performs no allocation, IO, JSON parsing, drawing or simulation.
It depends on the existing C reader and the standard C library.

## Host contract

1. Open a buffer once with `pp_samples_open`. Keep the bytes immutable and
   alive for every subsequent seek.
2. Pass the recording's model name, ordered column names and column count
   from the publication manifest to `pp_fifo_bind`. It checks the metadata
   once. The bytes alone cannot identify a model or the meaning of a column.
3. At a requested elapsed time call `pp_fifo_at` once. Every drawing object
   for that instant can read the same independent six-counter snapshot.
4. Pass each object's binding to `pp_fifo_resolve`. Only
   `reading.status == PP_FIFO_OK` permits use of `reading.value`. Replace
   a stale number with an explicit unavailable state on every other result.

```c
#include "fifo.h"

/* stream came from pp_samples_open. The host already decoded the manifest. */
struct pp_fifo_view view = pp_fifo_bind(&stream, model, columns, column_count);
struct pp_fifo_frame frame = pp_fifo_at(&view, elapsed_ms);
struct pp_fifo_binding binding = {"waiting", "u32", "messages"};
struct pp_fifo_value reading = pp_fifo_resolve(&frame, &binding);
if (reading.status == PP_FIFO_OK)
    show_number("inbox", reading.value);
else
    show_unavailable("inbox", pp_fifo_status_name(reading.status));
```

The example host supplies its own display functions. The caller also owns
the mapping from stable object IDs to bindings. Strings are case-sensitive,
NUL-terminated C strings. Reject embedded NUL when decoding host metadata.

| fifo-v1 column | Drawing unit |
| --- | --- |
| arrived, waiting, delayed, done, dead | messages |
| busy | workers |
| ageMs, activity | Internal columns with no public counter binding |

The file must declare 8 columns and 100 ms steps. The required column order
is `arrived, waiting, busy, delayed, done, dead, ageMs, activity`. Each
resolved row must account for every arrival exactly once, with at most five
busy workers and a five-bit activity mask. Each busy worker holds exactly
one message in this model. The conservation sum uses 64 bits.
A row can be structurally intact and still fail the model checks. A later
valid row can be read normally.

The reader holds the previous point for intermediate times and the last
point after the recording ends. The time argument is an unsigned integer
in milliseconds through 9,007,199,254,740,991. A host receiving floating
point input must reject negative, fractional or out-of-range values before
conversion. A point sample carries no evidence of an individual message's
path between observations.

## Replay the local publication

Run these commands here after generating the materials edition. The example
CLI accepts the current fixed column order. A general host must check its
actual manifest, as shown above.

```sh
cc -std=c99 -O2 -Wall -Wextra -Werror -pedantic samples.c fifo.c fifo_probe.c -o /tmp/fifo_probe
runs=../dist/materials/runs
/tmp/fifo_probe "$runs/outage.frames" fifo-v1 10000 14000
/tmp/fifo_probe "$runs/classified.frames" fifo-v1 10000 14000
/tmp/fifo_probe "$runs/retries.frames" fifo-v1 --bind waiting u32 messages 10000 14000
/tmp/fifo_probe "$runs/retries.frames" fifo-v1 --bind busy u32 messages 10000
```

The third command reads 57 messages waiting at 10 s and 0 at 14 s. The last
command deliberately specifies the wrong unit. It prints `10000 unavailable unit`
and exits with status 1. Success uses 0. Bad command syntax uses 2.

| Policy | Time | Arrived | Waiting | Busy | Delayed | Done | Dead |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Outage | 10 s | 900 | 189 | 5 | 7 | 655 | 44 |
| Classified | 10 s | 900 | 112 | 5 | 0 | 692 | 91 |
| Outage | 14 s | 900 | 0 | 0 | 0 | 810 | 90 |
| Classified | 14 s | 900 | 0 | 0 | 0 | 797 | 103 |

At 10 s the classified run has delivered 37 more messages. By 14 s it has
delivered 13 fewer. The same empty waiting line conceals different outcomes.

## Conformance

```sh
node --test fifo.test.mjs
CHROME="$(command -v chromium)" PP_FIFO_RUNS=../dist/materials/runs node --test fifo.test.mjs
```

Without a directory override the suite builds fresh fixtures in a temporary
directory. The optional Chromium test needs Playwright and a browser path.
It routes the local host modules from a test origin, disconnects, and feeds
the same recording bytes to the browser. The named binding is rendered
by the actual SVG reader in the studio.

The tested edition held seven runs with 171 rows each. Each run was queried
at its sample boundaries, through gaps in reverse order, and with four extra
seeks including the maximum safe time. All six tests passed. C99, Node 24
and Chromium 158 agreed at 2,422 selected times across those runs, totalling
14,532 typed readings. The SVG inbox displayed the expected waiting count
on every query. Missing, mistyped, incorrectly dimensioned, out-of-range or
inconsistent inputs were tested separately. The comparison covers numeric
bindings and browser readouts. It makes no claim of native text layout,
pixel parity or equivalence of the underlying operational systems.
