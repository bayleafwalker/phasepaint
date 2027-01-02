# Phasepaint native SDK

Extract into an empty prefix. Keep bin, lib, include and share together.
In the standalone x86-64 and ARM64 editions, identified by the musl notice under
share/licenses/phasepaint, bin/phasepaint-render contains its own musl
and zlib. You can run that executable alone on compatible Linux kernels.
Keep the license notices with copies. Applications linking the SDK
use the separate glibc libraries. They need a compatible glibc and zlib.
The standard edition also needs the build platform’s Linux loader for
the CLI. Both editions run without Blood, Node or a window system.

From the extracted directory, render a sample, a crop, or a saved PR01
request paired with its exact edition. The examples use files you supply.

```sh
bin/phasepaint-render harbour.pp 288 > full.rgba
bin/phasepaint-render harbour.pp 288 0 0 96 48 32 16 > small.rgba
bin/phasepaint-render harbour.pp --request window.pr > window.rgba
bin/phasepaint-render harbour.pp --take route.tk 4000000 > route.rgba
```

The last command seeks four seconds into a TK01, TD01 or TC01 take. The final argument
is an unsigned 64-bit time in microseconds. The reader checks the whole
take against the painting, including all view records and time origins.
A camera change preserves the painting clock unless it specifies a seek.
Keep a recording position across shutdown with a 48-byte TM01 file.
The last command advances through the next two seconds of recorded edits.

```sh
bin/phasepaint-render harbour.pp --mark-take route.tk 4000000 > position.tm
bin/phasepaint-render harbour.pp --resume-take route.tk position.tm > route.rgba
bin/phasepaint-render harbour.pp --resume-take route.tk position.tm 2000000 > later.rgba
```

The optional elapsed time is in microseconds. An invalid position,
mismatched recording or sum exceeding the unsigned 64-bit range returns
status 2 without a frame. Keep the original painting and recording.
The offline browser reader can save and load the same position.
For a validated pp_take, pp_save_take_mark and pp_restore_take_mark
compute a digest over the entire recording once per save or restore.
Use the recovered absolute time for subsequent draws and wake queries.

Use pp_open_take, pp_take_at and pp_take_next in request.h for repeated
seeks and wake queries without reopening the file.

The six crop arguments are world x, y, width, height, output width and
output height. Maximum output is 3440 × 1440. Standard output contains
packed top-down RGBA8 rows. Active event names go to standard error.
Check the exit status before using the output. A saved request carries
its sample, camera, output dimensions and phase holds. Repacking or
changing the edition invalidates the pairing.

In saved replay mode (`--request` or `--play`), exit 3 reports invalid,
unsupported or over-budget painting data. Exit 2 covers a bad request or
arguments. Exit 1 covers I/O and runtime failures. Discard output on any
failure. Sample-only mode retains its own exit conventions.

## Inspect or edit a portable view

Start with the names reported by the reader. These examples use a North
Mole edition packaged with the clock names `turn` and `swell`.

```sh
bin/phasepaint-render north-mole.pp --inspect
bin/phasepaint-render north-mole.pp --save --sample 287 --view 1 0 16 12 96 48 --hold turn 2 5 > held.pr
bin/phasepaint-render north-mole.pp --inspect --from held.pr
bin/phasepaint-render north-mole.pp --save --from held.pr --release turn --sample 300 > free.pr
bin/phasepaint-render north-mole.pp --request free.pr > free.rgba
```

`--inspect` writes one JSON object. The format, title, authored width
and height, hz and clock names describe the painting. The request
contains its sample, viewport, output dimensions and any named holds.
Events lists the active names in file order. The absolute deadlines
`nextChange` and `nextVisualChange` include and exclude event edges
respectively. A null value means no scheduled wake before the end.
Sample numbers and non-null deadlines are decimal strings to preserve
all 64 bits. Convert them to BigInt in JavaScript. No frame is drawn.

The `work` object gives packed RGBA `outputBytes` for the requested
destination. For layered and indexed paintings, `scope` is `scene`.
The four ceilings from `pp_describe_work` are `maxSpans`,
`maxSourceWrites`, `maxWakeEdges` and `maxWakeSpans`. For PN01,
`scope` is `request`. The `writes` and `edges` estimates from
`pp_panorama_estimate` include reflections and apply only to this
camera, output, sample and holds. An over-budget panorama exits 2
without JSON. Recheck changes before relying on these counts. They
exclude memory for decoding, scratch buffers and display resources.

Use `--inspect-playback` with the same arguments to check all samples
before starting a long run. For PN01 it reports `scope` as `playback`.
It charges every shape that could enter the camera or its reflections
along a free path. Held clocks keep their specified positions. Exit 2
can mean the conservative bound exceeds the profile, even when some
or all individual frames fit. Try a smaller destination or hold a
moving layer. Repeat after changing the camera, dimensions or holds.
For the other four profiles the scene bounds already cover playback.

`--save` writes binary PR01 bytes for the same edition. Both commands
accept the same edits. If present, `--from file.pr` must come first.
Without a record, start at sample zero with the entire world visible.
LFB2 and LFD2 paintings take the same commands. Their canvas is usually
larger than any output, so give a `--view` to see detail.
Large worlds use the smallest integral downsampling factor fitting
3440 × 1440, rounding each output extent up. Apply subsequent options
in order. `--view` takes the six crop arguments above. `--hold` takes a
declared name and two unsigned 32-bit integers with numerator smaller
than denominator. `--release` returns a clock to the sample schedule.
Saving validates the record. A draw can still exceed a renderer's work
budget. Keep output separate from the input file to avoid truncation.

## Share a native playback budget

Use one `pp_gallery` for several simultaneous QFP1, QFP2, LFB1, LFD1, LFB2, LFD2,
PN01 or PV01 views. Open scenes first with the usual input and work limits. Attach each
once. The gallery borrows each scene until detach or gallery destruction.
Serialize its operations. Holding a scene in two galleries charges it in
each. A host should close its scene only after all borrowers have finished.

```c
#include <phasepaint.h>

pp_result show(pp_gallery *g, const pp_scene *scene, pp_request q,
               void (*present)(const uint8_t *, uint32_t, uint32_t)) {
    pp_gallery_plan plan;
    pp_gallery_view *view;
    pp_result rc = pp_gallery_acquire(g, scene, &q, 24, 1, &plan, &view);
    if (rc != PP_OK) return rc;
    q.output_width = plan.width;
    q.output_height = plan.height;
    const uint8_t *pixels;
    uint64_t events;
    rc = pp_gallery_draw(view, &q, &pixels, &events);
    if (rc == PP_OK) present(pixels, plan.width, plan.height);
    pp_gallery_release(view);
    return rc;
}
```

Create the gallery with `pp_gallery_create(byte_limit, &g)`, then call
`pp_gallery_attach(g, scene)` for each already open scene. Check every
return code. In a running host keep the view across draws. It owns the
packed RGBA8 output until release. A subsequent draw overwrites that
buffer. Change sample, holds and camera within the selected scratch
capacity. A different destination size requires a new view. Release all
views of a scene before calling `pp_gallery_detach(g, scene)`. Calling
`pp_gallery_destroy(g)` releases all remaining views and registrations.

Call `pp_gallery_preflight(g, scene, &q, 24, 1, &plan)` to inspect the
same decision without allocating. The fourth argument allows 1 through
64 passes. The fifth accepts 0 for exact output or 1 to try smaller
PR01 grids. Blood prefers the largest fitting grid, then the fewest
passes within the scene's work limit. Layered views use one pass.
Acquisition replans against the available space. The plan includes
work counts, scratch and output bytes, the full incremental charge
including object headers and the resulting resident byte count.
A failed acquisition leaves every existing view usable.

`pp_gallery_measure(g, &usage)` returns the byte limit, resident bytes
and their high-water mark. Charges include the gallery, scene and
registration objects, decoded storage capacity, shared indexes, renderer
objects, scratch and packed destinations. Released views return their
entire charge. A registered scene stays charged until detach. Opening before
attachment with the ordinary reader, the host's source files, stack, allocator overhead,
graphics surfaces and external copies are outside this count. Use a
separate process limit if those costs matter. Use a separate renderer for editable grounds.

## Switch paintings under one memory limit

Include `request.h` and keep a zero-initialized `pp_gallery_slot` per
display. Pass the same slot to each replacement, including the first.

```c
pp_result select_view(pp_gallery *g, pp_gallery_slot *slot,
                      const uint8_t *file, size_t n, pp_request q) {
    return pp_gallery_replace(g, slot, file, n, 16 * 1024 * 1024,
                              NULL, NULL, &q, 24, 1);
}
```

On success display `slot->rgba` at `slot->plan.width` by
`slot->plan.height`. Use these dimensions for further draws with
`slot->view`. The plan includes the old view at admission. Read
`pp_gallery_measure` for current usage. The events field records the
opening frame only. On failure keep displaying the previous pixels.
The caller supplies the new sample, camera and phase bindings. Translate
named holds before switching between different clock layouts.

Call `pp_gallery_clear(g, slot)` before destroying the gallery. Keep
the slot exclusive and serialize operations. Its handles and pixels
belong to it. Always read the new handles after success. A single-pass
replacement can retain the same destination when the selected pixel
count is unchanged, even if its stride changes. Its plan charges only
the new renderer and scratch in `additional_bytes`. The peak still
includes both scenes and both renderers. Indexed draws using multiple
strips and changes in output area stage a separate view. If another
thread or a display still reads the old pixels, finish that read before
replacement or use two independent slots and clear the old one later.

For shared views use `pp_gallery_open_edition` directly, then acquire
views as usual. Release them, detach the scene and close it yourself.
Both entry points count opening allocations including zlib and temporary
block storage against the gallery limit. Keep the input immutable until
return. Compressed QFP2 takes two passes to allocate its exact expanded
size. The limit covers requested heap bytes, excluding caller storage,
stack, allocator overhead and presentation. It applies to indexed,
layered and panoramic media, including PP01 wrappers.

### Panoramic galleries

Supply a NULL span work budget for PN01 and PV01. The loader counts
the parser arrays and gzip storage. For documents up to 54 KiB the
loader expands the document and closes the inflater before parsing.
Larger documents use a 16 KiB window alongside the inflater. Both
paths verify the complete gzip trailer before admission. The
view stores one packed output and uses no additional heap scratch.
The pixel limit applies to the destination. A PV01 crop must lie wholly
inside its declared coverage, including after a camera move. Fitting
reduces the destination while preserving the camera.

Preflight checks the panorama's write and edge limits for all samples
with the supplied camera and holds. Its span work fields remain zero.
To inspect the spatial counts call `pp_panorama_playback` from
`panorama.h` with the selected dimensions. Repeat preflight before
acquiring another camera. For an existing view, check a changed camera
or hold set with `pp_panorama_playback` to certify future draws.
Each draw checks its own cost before changing pixels. An invalid
camera or an over-budget frame leaves the previous image intact.

## Fit a saved view to a device

```sh
bin/phasepaint-render harbour.pp --fit --from window.pr --output-bytes 3686400 > display.pr
bin/phasepaint-render harbour.pp --inspect-playback --from display.pr
bin/phasepaint-render harbour.pp --request display.pr > display.rgba
```

`--fit` takes the same edits as `--save` and writes a PR01 for the
first output grid that fits the playback limits. Only output width and
height can shrink. The byte ceiling covers packed RGBA8 output. It
excludes decoder storage, row padding and display buffers. PN01 also
accepts `--writes` and `--edges` for tighter limits. Indexed and layered
editions accept `--spans`, `--source-writes`, `--wake-edges` and
`--wake-spans`, matching the four scene counts from `--inspect-playback`.
These costs apply across the source. Shrinking the output cannot lower
them. All ceilings are optional, inclusive, unsigned decimal counts. Check for exit 2 and
discard the output if no grid fits or the request is invalid.

For QFP1 and QFP2 add `--grid-pixels N` to fit compact scratch and
destination bytes together. N ranges from 1 to 131072. The scratch grid
uses the smaller of crop and output sizes on each axis. A magnified
96 × 48 crop therefore needs 4608 cells even at 3440 × 1440. Each cell
uses 12 bytes in addition to the renderer header and shared scene.

```sh
bin/phasepaint-render harbour.pp --fit --from window.pr --grid-pixels 4608 --output-bytes 800000 > display.pr
```

C clients use `pp_fit_indexed_grid(scene, &input, 800000, 4608, &out)`
from `phasepaint.h` before creating a compact renderer. The byte ceiling
applies to the output. `pp_create_indexed_grid` takes the corresponding
output limit in pixels. The fit accepts in-place operation and leaves
the request unchanged on failure.

To preserve a magnified view when the grid can hold only part of the
sampled rows, allow up to 64 passes. Supply the policy again on replay.
For example, the following commands allow two passes.

```sh
bin/phasepaint-render harbour.pp --fit --from window.pr --grid-pixels 4608 --grid-strips 2 > display.pr
bin/phasepaint-render harbour.pp --inspect-playback --from display.pr --grid-pixels 4608 --grid-strips 2
bin/phasepaint-render harbour.pp --request display.pr --grid-pixels 4608 --grid-strips 2 > display.rgba
```

The C equivalents are `pp_fit_indexed_strips(scene, &input, bytes, 4608, 2, &out)`
and `pp_create_indexed_strips(scene, pixels, 4608, 2, &renderer)`.
Allow enough work for both scans of the displacement list.

Use `pp_indexed_work(scene, &input, 4608, 2, &work, &passes)` before
allocating a renderer. The query leaves the camera untouched. On success
`passes` counts the strips needed for this view and `work.max_spans`
charges the configured maximum. An over-budget view returns `PP_LIMIT`
without writing either result. CLI `--inspect` and `--inspect-playback`
accept these same grid options, report `work.gridStrips` for policies
allowing multiple passes and exit 2 if the original view cannot fit.
Use `--fit` separately to request a smaller destination.

Blood tries the requested dimensions, then 15/16, 14/16 and so on down
to 1/16, then halves the scale until both sides are one pixel. Round
each side to the nearest pixel with ties upward and a minimum of one.
The first passing candidate matches the browser SDK for the same
input, dimensions and limits. It can skip other usable dimensions.

For C clients include `panorama.h` and call `pp_fit_playback` on any
CPU scene. Pass UINT64_MAX for unrestricted output bytes and NULL for
the optional PN01 work ceilings. Use `pp_open_bounded` for indexed or
layered scene work ceilings. The fitted request borrows the original
phase array. Failure leaves the output untouched, even when fitting in
place. The function allocates no destination and draws no pixels.

### Transfer a view to a detailed edition

With both files from the progressive compiler available locally, use
`--from-base` as the first option after `--fit`. For example, to upgrade
a North Mole view on a device with room for 6,300 output pixels, run

```sh
bin/phasepaint-render detail.pp --fit --from-base base.pp saved.pr \
  --spans 259 --wake-spans 704 --output-bytes 25200 > candidate.pr &&
  bin/phasepaint-render detail.pp --inspect-playback --from candidate.pr
```

Keep the original file and view if the command fails. The reader opens
one edition at a time, checks the old PR01 against the base, and requires
LFB1 or LFD1 on both sides with matching title, dimensions, sample rate
and ordered clock names. It preserves the camera, sample and holds unless
edited. Output may shrink to fit. This explicit operation binds a new
PR01 to the target. Ordinary `--from` and `--request` still reject an
edition mismatch. Choose the pair yourself. Metadata compatibility alone
cannot establish artistic continuity or provenance.

## Build a client

The included C source uses only installed headers. Set PKG_CONFIG_PATH
to the new prefix whenever you move the installation.

```sh
export PKG_CONFIG_PATH="$PWD/lib/pkgconfig"
cc share/phasepaint/mole.c $(pkg-config --cflags --libs phasepaint) \
    -Wl,-rpath,"$PWD/lib" -o reader
cc share/phasepaint/mole.c -Iinclude/phasepaint lib/libphasepaint.a \
    -pthread -lm -lz -o reader-archive
```

The archive build needs the system zlib development library. The shared
library has SONAME libphasepaint.so.1. The API is under development.

For embedding, open bytes with pp_open_edition and keep the returned
edition alongside its scene. Input bytes may then be released. Allocate
a renderer per concurrent view and pass caller-owned output rows to
pp_render. Keep phase storage alive while using restored requests.
Destroy all renderers before closing their shared scene. The host chooses
the clock, file access and presentation. See the four public headers for
bounds, work limits, event names and wake queries.

## Resume playback

```sh
bin/phasepaint-render harbour.pp --play window.pr 120 2 > clip.rgba 2> active.tsv
```

This writes 120 consecutive raw frames starting at the saved sample,
advancing two samples per frame. Use the saved output dimensions. For a
60 Hz scene this example gives four seconds at 30 fps. The consumer
paces presentation. Each line on standard error gives the decimal
sample, a tab and one active event name. A held event repeats on every
frame where it is active.

Count and step must be positive decimal integers. The entire interval
must fit in unsigned 64-bit sample space. The reader validates the
interval and edition before emitting any frames. It keeps the saved
camera and phase holds, reuses one renderer and repeats the previous
buffer until the next possible visual or event change. The output
still includes every requested frame. Budget four bytes per output
pixel per frame when writing to disk.

## Drive a resident reader over pipes

Run `bin/phasepaint-render harbour.pp --stream 131072` to open one
edition and accept arbitrary saved views on standard input. The number
caps output pixels per frame (1 to 4953600). The usual width and height
limits apply too. Indexed scenes use compact scratch for caps up to
131072. The destination buffer grows to the largest view seen. This cap
does not include scene storage or renderer scratch.

Send a four-byte unsigned little-endian length and one complete PR01,
then flush. Read one ASCII line with decimal width, decimal height and
zero or more active event names, separated by single spaces and terminated
by LF. Read exactly width × height × 4 bytes of packed RGBA8 before
sending another request. There is no padding between replies. Each reply
is flushed immediately. All inputs including held phases come from the
current record. No clock advances on its own.

Close stdin between records for a clean exit. A truncated, invalid,
mismatched or oversized request ends the session with status 2. Earlier
complete replies remain valid. Treat EOF mid-reply as failure. The
painting and I/O exit codes match saved replay.

For QFP, append `--grid-pixels 4608 --grid-strips 2` after the cap
on either `--stream` or `--stream-delta`. This opts into a fixed scratch
budget and recoverable grid refusals. If a valid request fits the
output cap but needs more grid cells or strips, the reply is exactly
`0 0 limit` followed by LF with no pixels. Check for this line before
parsing numeric fields. The previous accepted frame stays current.
A host can fit the camera and send a replacement without reopening the
painting. With explicit grid limits, the delta stream compares exact
8 × 8 cells even across multiple strips. This can spend more CPU time
to reduce pipe traffic. Exceeding the output cap or sending a malformed request
still ends the stream with status 2.

For example, with a Python host and the extracted reader on PATH,

```python
from pathlib import Path
from subprocess import Popen, PIPE

with Popen(["phasepaint-render", "harbour.pp", "--stream", "131072"],
           stdin=PIPE, stdout=PIPE) as reader:
    for view in ["morning.pr", "held-tide.pr", "morning.pr"]:
        record = Path(view).read_bytes()
        reader.stdin.write(len(record).to_bytes(4, "little") + record)
        reader.stdin.flush()
        w, h, *events = reader.stdout.readline().decode("ascii").split()
        size = int(w) * int(h) * 4
        rgba = reader.stdout.read(size)
        if len(rgba) != size:
            raise EOFError(view)
    reader.stdin.close()
    if reader.wait():
        raise RuntimeError("Playback failed")
```

## Resume a synchronised gallery

A TG01 file carries positions for 1–128 named members. The host chooses
the painting and take files. This command checks the complete position
table and both identities for the selected member before producing RGBA.

```sh
bin/phasepaint-render harbour.pp --resume-gallery route.tk wall.tg harbour > harbour.rgba
bin/phasepaint-render --advance-gallery wall.tg 1500000 > later.tg
bin/phasepaint-render train.pp --resume-gallery train.tk later.tg train > train.rgba
```

Append an elapsed microsecond count to a resume command to sample later
without writing a new table. Advancing the table requires no media. It
adds the interval to all rows, clamping each independently at the final
unsigned 64-bit time. Always write to a separate destination.

The C API provides pp_gallery_mark_find to extract a TM01 for the
specified key and exact painting bytes. Feed it to pp_restore_take_mark
on the matching validated take. pp_gallery_mark_advance modifies a
caller-owned TG01 buffer in place after validating the whole table.

## Play a browser gallery ZIP

A wall download contains its own paintings, recordings and positions.
The native reader accepts full and shared ZIPs without extraction.
Identical paintings can share a borrowed span. Their recordings and
positions stay independent. Advancing a shared ZIP preserves that layout.
Use the first command to find the member keys and saved microseconds in
display order. Substitute a listed key for `harbour`.

```sh
bin/phasepaint-render --backup wall.zip
bin/phasepaint-render --backup wall.zip harbour > harbour.rgba
bin/phasepaint-render --backup wall.zip harbour 1500000 > later.rgba
bin/phasepaint-render --advance-backup wall.zip 1500000 > later.zip
```

The two frames use the saved instant and 1.5 seconds after it. Active
event names go to stderr. The last command advances all recordings and
writes a new browser-readable ZIP. Use a separate output file. The
original archive must remain readable until the command finishes.

For continued playback run
`bin/phasepaint-render --backup-stream wall.zip harbour MAX_PIXELS`.
This uses the retained recording protocol below with **time zero at
the member's saved position**. Send an elapsed microsecond count for
each view. A nonzero wake uses the same elapsed clock. You can drive
several members with the same input even when their saved positions
differ. Repeated inputs can retain the frame. A backward seek to zero
returns to the saved instant. All additions saturate at the maximum
unsigned 64-bit time.

In C supply an array of up to 128 `pp_backup_member` to `pp_backup_open`
from request.h. The call checks every pair and leaves outputs untouched
on failure. A successful entry exposes the key, borrowed painting and
recording spans, and the saved microseconds. Use `pp_open_edition`,
`pp_open_take` and `pp_take_at` on a selected entry. Keep the ZIP
unchanged until all borrowed views have been released. To advance the
entire ZIP in place, use `pp_backup_advance` on writable memory and
reopen the index afterwards.

The host holds the complete archive. Validation opens and releases one
scene at a time, then the command reopens the selected one for playback.
Startup work scales with the entire gallery. The archive limit is 64 MiB
of pair data plus 80 KiB of overhead. Decoder limits apply per scene.
The stock browser wall accepts at most five pairs. Keep the original ZIP
encoding when moving between players.

## Play a recording over one connection

Run `bin/phasepaint-render harbour.pp --take-stream route.tk MAX_PIXELS`.
The process opens both files once. Send a little-endian unsigned 64-bit
absolute time in microseconds on standard input. Read one ASCII line
with decimal width, height, payload bytes and next wake time, followed
by any active event names. Then read exactly the payload bytes before
sending the next time. Use the retained-frame rules below. The wake is
an absolute time in the recording including possible event changes.
Zero means there is no later reachable wake. The host can sleep until
the wake, seek in either direction or send the same time again. A new
camera may change the output dimensions. A partial input, invalid take
or view above MAX_PIXELS ends the process with status 2. Clean EOF
between timestamps ends playback normally.

## Keep the last frame in the host

Use `--stream-delta MAX_PIXELS` with the same requests. Keep one packed
RGBA8 frame per pipe. The response line now begins with three decimal
fields, width, height and payload bytes, followed by any active event
names. Read exactly the indicated byte count before sending another
request. Events always replace the previous list, even on a zero update.

* A payload of width × height × 4 bytes replaces the entire frame.
  This is required on the first reply and after any output size change.
* Zero bytes keeps every pixel.
* A smaller positive payload contains successive rectangles. Read x, y,
  width and height as four unsigned 16-bit little-endian integers and
  then width × height × 4 bytes of packed RGBA8 for that rectangle.
  Replace the corresponding rows without blending. The origin is top
  left. Rectangles are disjoint, in row order, up to eight rows tall
  and clipped at the right and bottom edges. Stop at the payload end.

Check lengths, bounds and completion before presenting. Reopen the pipe
if the retained frame is lost. Identical consecutive records skip drawing.
For changed requests all five CPU formats use Blood damage
cells. Dense changes can return a full frame. For a fixed PN01 camera
the reader skips strips outside the old and new footprints of moving or
recoloured shapes, including reflections. Static opaque rectangles can
hide earlier movement across entire rows. A tide-only change can also
leave a row still when its rounded displacement stays the same.
The reader uses up to 1 MiB for strip
pixels and intervals. The reader keeps the existing destination and up
to four additional bytes per 8 × 8 block of the largest cell grid seen. A small transfer can still require substantial rendering work.

### Retain a panorama in a native application

Include `panorama.h`. Keep one zero-initialised `pp_panorama_state` for
each retained output. After allocating the renderer and buffers, pass
one request at a time as follows.

```c
pp_result rc = pp_update_panorama(renderer, &request, pixels, pixel_count,
                                  cells, cell_count, &state);
```

Supply exactly width × height packed RGBA8 words and
ceil(width / 8) × ceil(height / 8) cell words. Keep them disjoint.
On success the output is complete and each nonzero cell marks an 8 × 8
region to present, clipped at the right and bottom edges. A first draw
or resize refreshes every cell. Size changes need correctly sized buffers.
Preserve the previous pixels on same-size camera changes to get exact
damage. Zero the state after replacing or modifying pixels or switching
paintings. The state owns no resources. Read `state.rows_drawn` for the
number of rows recomposed on the last successful request. Leave the other
fields to the renderer. For arbitrary prior pixels use `pp_patch_view`.

## Resume a collection

Transfer the data directory from the SDK collection builder alongside
a browser's saved positions or use the included start.json. Keep
collection.json in the exact compact encoding written by the builder.
The CLI checks its ordered identity and each visited painting's
SHA-256 before accepting the saved PR01 records. Only numbered files
inside the directory are opened as paintings. No browser, Python,
network or writable temporary directory is required.

```sh
bin/phasepaint-render --collection shelf shelf/start.json > first.rgba
bin/phasepaint-render --collection shelf positions.json > current.rgba
bin/phasepaint-render --collection shelf positions.json --member 2 --play 60 1 > sequence.rgba
bin/phasepaint-render --collection shelf positions.json --stream 131072 < switches.bin > frames.bin
```

Member numbers start at zero. A missing or damaged painting is skipped
within the input limits. If the current one is unavailable, the first
remaining saved view is used. A specific selection must exist. An invalid
saved camera for intact media fails the whole import. Check exit status
before consuming output. Ordinary and timed output follow the same rules
as --request and --play above.

For --stream, write one unsigned member byte and one little-endian u64
absolute sample per request, without padding. Each reply follows the
single-painting --stream framing above, including events. Read the reply
before writing another request. The saved view supplies the camera, grid
and holds. A request over the supplied pixel limit, a partial record or
an unavailable member ends the session with status 2. Earlier complete
replies remain usable.

The resident reader retains the verified compressed inputs for visited
members, up to 64 MiB total. By default it opens one decoder at a time and reuses
it for consecutive requests to the same painting. Switching back pays
the cost of reopening. Decoded media, output, directory and working
memory are additional. A local x86-64 run matched 200 replies over five
formats at 137 × 55 under a 96 MiB process address-space limit. The
limit is specific to these files and grids. A 4 MiB one-shot selection
failed without writing a partial frame. QEMU ARM64 matched ten resident
replies without the memory cap. Physical ARM64 timing remains open.

## Return positions to a browser

Use `--save` after the collection and optional member number. This writes
a complete positions document to standard output. Start from the saved
camera, sample and holds. Supply any combination of the individual
`--sample`, `--view`, `--hold` and `--release` edits described above.

```sh
bin/phasepaint-render --collection shelf positions.json --member 2 --save --sample 4097 > return.json
```

Open the matching HTML collection and choose **Resume positions** to
import return.json. Keep the original file. A successful export omits
unreadable paintings and preserves the visit order of surviving members.
An invalid edit produces no document. Only use the output after exit 0.

A streaming client can append `--save` after `--stream MAX_PIXELS`.
Read one complete header and RGBA payload per request as usual. Close
the input pipe, then read one JSON document through EOF. The document
contains the last successfully returned sample for each member. The
final member is active. Without requests, the original selection or its
recovery fallback stays active. An interrupted request ends the session
without a final document. The application owns persistent storage.

## Keep two paintings ready

Append `--keep-pair` after `--stream MAX_PIXELS` to retain the two most
recently requested decoders. This can be combined with `--save`. Both
decoders use one shared output buffer that grows to the largest grid
requested during this session. A third painting evicts the older decoder.
The pixel limit bounds each output. It does not cap total decoder memory.
Leave this option off on a tight memory budget.

Local Linux x86-64 standalone reader, two runs per mode in opposite
orders. Each run warmed both indexed paintings and timed 20 switches
plus 20 same-member replies. Values are ranges of run medians and
process peak RSS. The timings include request and full RGBA pipe
transfer. They exclude presentation and initial collection validation.

| Grid | Open decoders | Switch ms | Same member ms | Peak KiB |
| --- | ---: | ---: | ---: | ---: |
| 344 × 144 | 1 | 17.16–20.47 | 0.398–0.407 | 16,872–17,048 |
| 344 × 144 | 2 | 0.393–0.394 | 0.389–0.397 | 26,984–26,988 |
| 1720 × 720 | 1 | 24.79–26.03 | 4.00–4.25 | 31,580–31,696 |
| 1720 × 720 | 2 | 3.74–4.02 | 3.67–3.83 | 51,500–51,504 |

Launch through first reply took 60–76 ms across these runs. Use
`python3 sdk/native/bench-collection.py /path/to/bin/phasepaint-render`
in the source checkout to repeat. The benchmark checks each response
against separate timed playback. Results depend on the scene pair,
device and sequence. A tour that never revisits a painting has no reuse.

## Release memory during collection playback

A host can trim a running collection without sending its media again.
Use the same nine-byte request framing as a member seek. Put 255 in the
first byte and encode the desired cache setting as a little-endian u64.

| Setting | Action |
| --- | --- |
| 0 | Discard both decoders and the output buffer. The next frame reopens one decoder. |
| 1 | Keep only the most recent decoder and discard the output buffer. |
| 2 | Allow two decoders on demand. Requires the original `--keep-pair` flag. |

Read one ASCII line `cache policy live bytes` terminated by LF. There
are no pixels after this line. Policy is the number of decoders permitted
on future requests, either one or two. Live counts retained decoders and
bytes reports the allocated destination capacity. For example, after
setting 0 the reply is `cache 1 0 0`. The reader retains verified
compressed inputs. Controls leave all saved positions unchanged. An
unsupported setting ends the session with status 2.

When allocation fails during a draw or switch, the reader can discard
the cached pair and previous output, then retry the same request once
before emitting any reply. It stays in single-decoder mode until the
host restores setting 2. Invalid requests and work limit failures are
never retried. The retry cannot recover from process termination or
from insufficient space to load the collection in the first place.

### Memory and mixed-format measurements

Use `python3 sdk/native/bench-collection.py /path/to/phasepaint-render --pressure`
with the standalone Linux x86-64 build. Before recovery, enabling the
pair failed on the second full-sized indexed painting at 40, 48 and
52 MiB address-space limits. Single-decoder playback succeeded. With
recovery all three limits produced exact replies and final saved samples
through ten requests and a full release. At 4 MiB the process returned
status 1 with no frame. These thresholds depend on the allocator, build,
input files and output dimensions.

At a 96 MiB limit, the process held two decoders and measured 51,596 KiB
resident after eight requests, 21,828 KiB after setting 1 and 2,108 KiB
after setting 0. These are Linux process RSS readings at acknowledgements,
not guarantees of how much an allocator returns to the operating system.

Use `--mixed` in place of `--pressure` to alternate QFP2 and PN01.
Two runs per mode in opposite orders gave the following switch medians
in milliseconds, including pipe delivery. Each run checked ten returns
to each painting against fresh playback at the same sample.

| Output | Destination | One decoder | Two decoders |
| --- | --- | ---: | ---: |
| 344 × 144 | Indexed | 21.41–21.62 | 0.42–0.44 |
| 344 × 144 | Panorama | 3.69–3.80 | 2.24–2.35 |
| 1720 × 720 | Indexed | 30.11–30.12 | 6.33–6.46 |
| 1720 × 720 | Panorama | 14.68–15.23 | 12.46–12.47 |

The larger mixed pair peaked at 31,924 KiB with two decoders, compared
with 30,876–31,352 KiB with one. Keeping the indexed decoder accounted
for most of the time saved. The panorama still needed to draw the view.

## Share a covered panorama

```sh
bin/phasepaint-render --region fjord.pi 23920 18360 10240 5600 --covered > water.pv
bin/phasepaint-render water.pv 617 24000 19000 9000 4500 256 128 > detail.rgba
```

Append `--covered` after any read budget to export raw PV01. Python's
`regions.py` accepts the same option. Browser portable exports wrap these
bytes in PP01. Replay that package with its own request using
`bin/phasepaint-render view.pp --request view.pr`.

C hosts can use `pp_read_covered_region` with 20 additional destination
bytes. Query `pp_panorama_coverage` on the borrowed panorama returned by
`pp_scene_panorama`. The ABI v1 request codec checks identity and world
bounds only. Call `pp_panorama_contains` before accepting a saved camera.
The renderer independently enforces coverage, including for direct
requests and preflight. For ordinary PN01 the full world is covered.

## Read a panorama region

The full Linux media library and standalone player read an indexed PI01
file directly. Supply the world rectangle in integer x, y, width, height
order. The default result is the selected PN01 program, including
off-camera sources needed by reflections through the whole motion path.

```sh
bin/phasepaint-render --region fjord.pi 23920 18360 10240 5600 > water.pn
bin/phasepaint-render water.pn --save --view 23920 18360 10240 5600 256 140 --hold boat 1 2 > water.pr
bin/phasepaint-render --region fjord.pi 23920 18360 10240 5600 --max-read 30000 --request water.pr > water.rgba
```

With `--request`, output is packed RGBA. The saved record must match
the selected program and exact world rectangle. The same record can
come from a browser using this PI01 edition. Keep the rectangle with
the extracted program. PN01 retains the original coordinate system
and does not mark the area outside the selection as incomplete.

The optional `--max-read` is an inclusive cap on input bytes across the
header, directory and selected pages. The default is 8 MiB. The reader
checks the entire selection before requesting the first payload page.
It can skip a damaged page outside the selected area. A corrupt selected
page or insufficient read allowance exits 3 before output.

C hosts can use `pp_read_region` from media.h with a synchronous callback
that copies exactly the requested bytes into the provided destination.
Return PP_OK on success or an error to stop. Use an immutable source
throughout the call. Provide a disjoint output buffer of up to 3 MiB.
On failure discard that buffer. Written length is zero. On success
use the indicated length with pp_open_edition. The input allowance
counts callback bytes, excluding storage-system read-ahead, scratch
and decoded memory. The reader validates the directory and fetched
pages. It relies on the producer to index every shape correctly.

The sample view took 25 callback reads totalling 25,791 bytes and
returned 50,257 bytes of PN01 on a local build. The callback check
interrupted each read independently, tested input and output limits
one byte short, and verified a subsequent successful extraction.
