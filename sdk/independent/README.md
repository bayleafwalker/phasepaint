# Standalone Phasepaint decoders

This Python 3.9+ standard-library implementation uses the [LFB1 specification](../media/LFB1.md) and the North Mole and Reed Light input files. No player, compiler, SDK code or generated decoder tables are required. The specification supplies North Mole's expected checksums and events. Reed Light exercises internal consistency only. Synthetic programs cover cases including wraparound, occlusion, invalid spans in unreachable poses and the aggregate cell limit.

From the repository root, run the tests and render North Mole.

```sh
python3 -B -m unittest discover -s sdk/independent -v
file=experiments/living/lifeblood/programs/north-mole.qfp.gz
python3 -B sdk/independent/lfb1.py "$file" --sample 288 --crop 1 0 16 12 --size 96 48 > /tmp/mole.rgba
python3 -B sdk/independent/lfb1.py "$file" --phases 2/5 0/1 --events
```

The first command after setting the path writes 18,432 bytes of tightly packed RGBA8 with CRC-32 `3e76b300`. The last prints `passing-light`. Event output contains one active name per line in file order. It is empty when no event is active. Invalid input exits with status 2.

## Python API

With `sdk/independent` on the Python import path, use the following calls.

```python
import lfb1

p = lfb1.load("experiments/living/lifeblood/programs/north-mole.qfp.gz")
pairs = list(p.resolve(288))
pairs[1] = (0, 1)
frame = p.draw(phases=pairs)
assert p.events_at(phases=pairs) == ("passing-light",)
assert p.mask(phases=pairs) == 1
layers_at_origin = p.stack(0, 0, phases=pairs)
```

- `load(path)` recognizes bare LFB1 and gzip by content. `decode(raw)` accepts immutable, already decoded LFB1 bytes. Both validate the entire program before returning. Both also accept [LFD1](../../blood-native/transport/#wire-contract-and-checks) span transport and [LFB2](../../blood-native/life/README.md#larger-canvases) large canvases. Use request.decode for PP01. The decoded length limit is 33,554,432 bytes.
- `draw`, `events_at`, `mask` and `stack` take an unsigned 64-bit sample, default zero. An explicit `phases` sequence replaces the sample calculation. Supply one integer pair per clock in file order, with `0 <= n < d <= 4294967295`. The caller owns clock names and any signed wrapping. To replace a subset, edit a copy of `resolve(sample)` as above.
- `draw` returns new bytes. Optional `crop=(x,y,w,h)` defaults to the full frame. Optional `size=(columns,rows)` defaults to the crop dimensions and is capped at 3440 by 1440. Optional `palette` contains opaque integer inks in 0xffBBGGRR order, background first and then one per layer. The evaluator paints the whole frame before sampling the viewport.
- `mask` returns the event bits and `stack(x,y)` returns all covering layer bits at an original frame coordinate, including hidden layers. Bit zero denotes the first record in each case.

## Indexed views

[Indexed playback](indexed.py) supports the [QFP1 and QFP2 software
profile](../media/QFP.md) with the same request module. Indexed PR01
has no holds, hidden layers or events.

The reader uses a grid with the smaller of crop and destination sizes
on each axis. For up to 65,536 grid positions and at most 65,536
displacement runs it keeps up to four recent camera plans per edition.
It maps pixel centres to source addresses and resolves winning palette
tracks once. A displacement can read outside the crop. Each nonzero
shift uses the original address, and overlapping shifts retain file order.
Sprites blend in command order after displacement. A stationary grid
without projected displacement reuses its ground and visits only animated
positions before sprites. Every sample remains directly seekable.

Magnification repeats completed RGBA samples at integer pixel centres.
Outputs with the same crop and grid can reuse a plan across different
display sizes. The whole-plate implementation covers larger workloads
and supplies an unconditional comparison. The input still decodes in
full. Planning adds startup work when the camera changes frequently.

The least recently used plans leave first. Their combined array payload
is limited to 330,120 unsigned words, the upper bound for one maximum
plan. This covers two address and key arrays, row and column coordinates
and either projected runs or fixed pixels and active indices. The bound
excludes Python object overhead, spare array capacity, incoming plan
construction, the decoded painting and destination buffers.

Run `python3 -B sdk/independent/bench_indexed.py` from the repository root.
It compares every byte at eleven sample positions including reverse
seeks and the last unsigned 64-bit sample. Each local process CPU time
below is in milliseconds for a 137 × 55 overview. The first draw includes
planning and excludes opening the file. The other columns are medians
over the next ten draws, alternating which path runs first.

| Input | Whole plate | First projected draw | Reused plan |
| --- | ---: | ---: | ---: |
| Long-form lighthouse | 786.130 | 17.907 | 5.525 |
| Displaced demo | 67.362 | 11.846 | 2.743 |
| North Mole indexed | 0.831 | 1.211 | 0.009 |

These results describe the Python replay checker only. In particular
the sparse scene costs more to draw once through the projected path.
The checks in `test_indexed.py` also exercise boundaries, displaced
reads, overlapping tint and sprites, cache replacement and crop changes.

```python
import request

scene = request.decode(request.read("blood-native/packs/demo.qfp.gz", request.WIRE))
moment = scene.save(617, crop=(100, 30, 500, 300), size=(137, 55))
pixels, events = scene.evaluate(moment)
assert len(pixels) == 30140 and events == ()
```

### Moving and revisited cameras

From the repository root run the following after building the native SDK.
Omit the native option to run with only Python and the three fixtures.

```sh
python3 -B sdk/independent/bench_camera.py --native sdk/native/out/mole
```

The benchmark compares every output byte with whole-plate rendering
and optionally sends each saved PR01 to a fresh native process. The
`--fault` control changes one byte and must fail on the first frame.
Each edition receives ten unique pan positions, ten alternating views,
three visits to four viewpoints and ten output sizes or revisits on a
fixed crop, including 3440 × 1440 and mixed reduction and enlargement.
Samples include the last unsigned 64-bit instant and reverse seeks.

Local median Python process CPU milliseconds per draw follow. The
baseline used the reader at dbd935a on the same paths. Both runs
include planning and output creation, excluding file opening,
verification and presentation. The zoom sequence mixes sizes and
its median does not describe full ultrawide throughput.

| Scene | Pan before / after | Alternating | Four views | Zoom |
| --- | ---: | ---: | ---: | ---: |
| Lighthouse | 18.942 / 18.883 | 17.827 / 5.941 | 16.518 / 5.973 | 796.469 / 6.370 |
| Displaced demo | 10.779 / 10.983 | 12.993 / 5.109 | 13.580 / 4.942 | 72.247 / 2.863 |
| North Mole | 1.140 / 1.205 | 1.120 / 0.007 | 1.114 / 0.008 | 1.974 / 0.613 |

All 126 views matched both comparisons. The largest observed retained
plan payload was 484,920 bytes. Revisits benefit most. A continuous pan still rebuilds each plan and
can cost more than full composition for sparse art. The tests exercise
the entry count and payload limits separately. This reader is maintained
in the same project. Third-party implementation remains unverified.

## Panoramic views

[The PN01 evaluator](panorama.py) opens bare, gzip and PP01 editions.
A package must match the panorama title and ordered clocks. Save a
camera with explicit dimensions and optional named holds. Reflections
can read outside that camera. Evaluation preflights the projected write
and edge counts before allocating RGBA output. The implementation uses
binary search on sampled integer coordinates. It does not allocate a
world-sized image or load shaders.

```python
import request

e = request.decode(request.read("fjord.pp", request.WIRE))
q = e.save(331, crop=(23920, 18360, 10240, 5600), size=(256, 140),
           holds={"boat": (1, 2)})
pixels, events = e.evaluate(q)
```

## Checking work before drawing

The standalone [bounds reader](bounds.py) accepts the same edition and
PR01 as the pixel reader. It implements the [work and fitting rules](../media/PLAYBACK.md)
using Python integers. It counts panorama rows by inverting the sampling
inequality at each endpoint. Reflected intervals map back to the original
camera before counting. No destination pixels or projected row arrays
are needed.

```sh
python3 -B sdk/independent/bounds.py harbour.pp window.pr --frame
python3 -B sdk/independent/bounds.py harbour.pp window.pr
python3 -B sdk/independent/bounds.py harbour.pp window.pr --fit --output-bytes 4096 > small.pr
```

The first two commands return JSON for the requested frame and for
continuous playback respectively. The third writes a complete PR01.
Fitting also accepts `--writes` and `--edges` on PN01. Indexed and layered
files take `--spans`, `--source-writes`, `--wake-edges` and `--wake-spans`.
For QFP, add `--grid-pixels 4608 --grid-strips 2` to a report or fit.
The Python tool checks the receiving player's compact policy. Its own
pixel reader retains a separate projection plan. Run `node sdk/check-grid-fit.mjs`
from the repository root to compare exact fitted records against native
Blood and Chromium.

To transfer a layered view across compatible editions, use

```sh
python3 -B sdk/independent/bounds.py detail.pp saved.pr --fit --from-base base.pp --spans 259 > candidate.pr
```

The [native transfer](../native/USING.md#transfer-a-view-to-a-detailed-edition)
and Python reader both verify the old request and require matching title,
dimensions, rate and ordered clock names. The target determines work costs.
Run `node sdk/check-progressive.mjs` to compare the resulting PR01 bytes
and exercise rejection of mismatched pairs and excessive work.

In Python call
`bounds.work(edition, record, playback=False)`, `bounds.work(edition, record)`
or `bounds.fit(edition, record, outputBytes=4096)`. Check failures use
the same process exit statuses as the saved-view reader.

The panorama suite checked both estimates on 401 accepted requests
across the Python, JavaScript and native readers. The test deliberately
altering the first playback write count failed at case one. Reproduce
from sdk/native with `INJECT_PLAYBACK_BOUND=1 node check-panorama.mjs`
after building the check binary. These are project-maintained comparisons.
Reproduction by an outside implementer remains open.

## Saved layered views

[request.py](request.py) opens bare or single-member gzip LFB1 and LFD1,
with or without the [PP01 directory](../media/README.md). It binds the
[PR01 request](../media/PR01.md) to the exact file length and CRC before
resolving held clocks by name. This catches accidental edition changes.
CRC provides no authentication. Supply trusted player code separately.

```python
import request

with open("north-mole.pp", "rb") as f:
    scene = request.decode(f.read(request.WIRE + 1))
record = scene.save(287, crop=(13, 4, 52, 36), size=(31, 27),
                    holds={"turn": (2, 5)})
pixels, events = scene.evaluate(record)
with open("moment.pr", "wb") as f:
    f.write(record)
```

The example requires the SDK site's North Mole package, whose clocks
are turn and swell. An unnamed program defaults to clock-0, clock-1 and
so on. The API returns raw RGBA8 and an ordered tuple of active event
names. Applying `hidden=("turn",)` to evaluate suppresses ink on that
clock while preserving its events. Visibility is a separate host input.
The saved record itself carries only the original view and clock holds.

```sh
python3 -B sdk/independent/request.py north-mole.pp moment.pr > moment.rgba
python3 -B sdk/independent/request.py north-mole.pp moment.pr --events
```

## Portable conformance corpus

Run from the repository root. Generation uses the native development
toolchain. The output path must be new.

```sh
out=$(mktemp -d)
PP_REQUEST_CORPUS="$out/requests.jsonl" PP_INDEXED_CORPUS="$out/indexed.jsonl" PP_PANORAMA_CORPUS="$out/panorama.jsonl" sh sdk/native/check.sh
cp sdk/independent/{lfb1,indexed,panorama,request,replay}.py "$out/"
(cd "$out" && python3 -B replay.py requests.jsonl && python3 -B replay.py indexed.jsonl && python3 -B replay.py panorama.jsonl)
```

The copied directory is self-contained. Python 3.9+ suffices for replay.
The SDK suite normally creates and replays its own temporary copy.
`INJECT_REQUEST=1` corrupts one expected pixel to exercise the comparison.

The first JSON line specifies version 1 and profile layered-pr01, indexed-pr01 or panorama-pr01.
An edition row selects the base64-encoded edition for subsequent
requests. Each request is hexadecimal PR01. A row with reject set to
true must fail during restore. Each valid row supplies hidden clock
names, expected top-down RGBA8 in base64 and expected event names in
file order. Use the program's background ink as the opaque ground for
visibility changes. Compare all bytes including alpha and all events.

The four layered editions cover LFB1 and LFD1, raw and gzip package bodies,
and coordinated permutations of clock names, schedules, layer indices
and event indices. The 196 valid requests include 84 filtered views.
All 27 rejection cases exercise the request or edition binding.
Generation checks every positive record in both directions across
Python, native Blood and Wasm. Native and Wasm additionally compare
wake estimates. The Python reader independently evaluates pixels and
events without scheduling. This is a separate implementation in the
same project.

The indexed corpus covers six editions, 78 saved views including 36 moving camera requests and six damaged
requests. Set INJECT_REPLAY_PIXEL=1 during generation to corrupt the first
pixel. The suite also checks 14 invalid indexed editions and nine
full-frame checksums. The author consulted the Blood implementation
while filling gaps in the specification.

The panoramic corpus adds 401 views (5,511,130 pixels) and six
damaged requests. It covers held phases, self-intersecting polygons,
mirrors, the maximum sample and a 3440 × 1440 overview. The four-million
unit stress fixture uses raw PN01 and directly constructed PR01 records
because its dimensions exceed the web package limits. Other records
also agree with the SDK serializer. Set INJECT_PANORAMA_REPLAY=1 to
corrupt the first expected panoramic pixel. Python, JavaScript and
native code are all project-local. The author inspected existing source.
Independent third-party reproduction from the specification remains open.

## Offline playback reports

The [offline reader](../#checking-playback-on-a-device) exports a JSON
report for a specific painting and saved view. Copy the following files
to a Python 3.9+ machine alongside the painting and report.

```sh
cp sdk/independent/{lfb1,indexed,panorama,request,playback}.py "$out/"
cd "$out"
python3 -B playback.py painting.pp playback.json
python3 -B playback.py painting.pp timed.json --scan-holds
python3 -B playback.py painting.pp timed.json --scan-poses
```

The checker uses only the standard library. The edition must match the
recorded PR01 binding, file format and sample rate. The saved view carries
the camera and any fixed clocks. Supported formats are LFB1, LFD1, QFP1,
QFP2 and PN01. SP01 needs a graphics host.

* Version 1 covers up to 60 consecutive samples, ending at the maximum
  unsigned 64-bit sample. Python evaluates every sample from scratch,
  including skipped draws, and compares the frame CRC and event names.
  It also compares every held result byte for byte with the last draw.
* Versions 2 through 4 record elapsed time. The checker validates the window,
  offsets and wake ordering. It checks pixels and events at the first
  draw, each new time bucket and the last draw. A bucket spans one
  thirtieth of the requested duration, including when the run ends early.
  Version 2 uses 30 seconds. Versions 3 and 4 support 30, 120 and 300 seconds.
  The [packed trace](../#timed-report-encoding) in version 4 keeps the
  maximum draw count inside the same 8 MiB input budget.
* With `--scan-holds`, Python also renders each timed draw with a hold
  and every sample the scheduler promised could be skipped, up to the
  next declared wake or the end of the window. It compares all bytes and
  events, including changes invisible in the pixels. Late samples after a
  wake are outside that promise. This can require hundreds of thousands
  of evaluations. Use trusted reports for full scans.

* With `--scan-poses`, the checker includes every overdue sample as well.
  It reports [visual runs and stale samples](../#count-skipped-poses-in-a-timed-report)
  and checks all promised holds. Use this option only with timed reports.

For indexed and layered reports Python checks that the optional
`presentation` totals fit the number of draws, output area, 32 writes per
draw and Wasm page size. The [JS replay](../#reusing-indexed-and-layered-pixels-offline)
can independently recalculate the sequence of Canvas write plans.
Python evaluates the pixels without implementing that presentation policy.

These checks can demonstrate missed changes within a measured window.
They cannot prove a deadline is optimal, measure physical presentation,
or validate the reported timing against a second clock. CRC equality is
weaker than pixel equality. The [portable check](../#portable-playback-check)
uses raw native RGBA and event lists and requires exact agreement from
`request.py --with-events` before embedding the 20 reference views.

The Linux Chromium run checked 300 consecutive samples across five
editions, including 167 skipped draws. The 30-second North Mole run at
144 Hz covered 4,320 slots. The browser drew 361 times and was overdue
by one sample. Python checked 31 recorded witnesses and re-evaluated
all 3,958 held samples without any pixel or event discrepancies.
This is project-local evidence on one run. The unit tests deliberately
suppress an event while the image stays still and require rejection.

## Regional playback

Use a seekable PI01 file and the exact world rectangle from the saved
view. The standard-library reader can emit a cut or render directly.

```sh
python3 -B sdk/independent/regions.py --region regional.pi 23920 18360 10240 5600 --max-read 25791 > water.pn
python3 -B sdk/independent/regions.py --region regional.pi 23920 18360 10240 5600 --request held.pr > held.rgba
```

The [regional cases](../corpus/#regional-reconstruction) include both
inputs. Run `python3 -B sdk/independent/test-regions.py EXTRACTED_DIR`
to compare the byte ranges actually requested against the browser
reader and check that a short budget stops before page reads. The
budget counts source bytes, excluding filesystem caching and read-ahead.

## Decoder-free distribution

Build the [portable playback corpus](../corpus/) from the repository root
with the native reader in `sdk/native/out/mole`. Use a new output name
for each build. The builder refuses to replace an archive.

```sh
kit=sdk/native/out/phasepaint-compact-v2.zip
python3 -B sdk/corpus/build.py --browser "$kit"
python3 -B sdk/corpus/test-kit.py "$kit"
```

The archive contains the five CPU representations in PP01 editions,
PR01 camera and hold records, raw pixel witnesses, event lists, format
documents and a standard-library Python process checker. It excludes
SDK code, compiled decoders and shader extensions. A recipient can use
the manifest from another language or run the checker from the extracted
directory. Each case starts a fresh reader. A rejected request returns 2 and a rejected painting returns 3. Crashes, timeouts and stray pixel bytes fail the comparison.

The builder compares native and Python processes. With `--browser` it
also opens the same bytes in offline Chromium after loading the SDK.
The extraction test then runs the shipped checker against native playback
and deliberately damages pixels, frame length, event membership, rejection
expectations and manifest coverage. Use only a locally built archive for
that test because it executes the enclosed script.

The optional `--compare frame`, `--compare playback` and `--compare fit`
checks use PLAYBACK.md and the same input corpus. Expected counts and
fitted records come from the standalone Python reader. The builder
compares them against native output and, with `--browser`, offline
Chromium. See the [extracted checker instructions](../corpus/).

The local suite covers 35 accepted views, 26 invalid requests and 30
invalid paintings. Each damaged painting has a matching request.
Checks cover PP01 section corruption, escaped duplicate keys, gzip CRC
and inner format rules. SP01 remains outside this CPU corpus. The same project
maintains every reader used in this check. A separate implementer can
now work from the archive alone. External reproduction remains open.

### Compact grid replay

The 9,019,765-byte local archive includes [twelve compact cases](../corpus/#compact-indexed-playback).
The standalone Python fitter generates the records and work reports.
Whole-plate Python composition provides the frame digests, including
an overlapping displacement from outside the camera. The extracted
driver checks the native reader against these expectations. Chromium
checks the same records, limits and pixels offline during a browser build.

Run `python3 -B sdk/corpus/check-linux.py "$kit" --grid-only` for just
the compact cases on both packaged architectures. Pass `--packages DIR`
when the tarballs are outside `sdk/native/out`. The Linux check adds
a resident pipe sequence around the off-camera reads. Its reconstructed
frames must also match after a refused camera, a repeated record and
a reverse seek. Use locally built kits
only. The driver executes the enclosed checker.

### Portable camera replay

The earlier camera archive occupied 8,841,834 bytes. It added 126 indexed
camera records to the 91 core cases. A full reference draw supplies each
RGBA digest. The Python projection, fresh native processes and a retained
offline Chromium renderer per painting matched every view. The extraction
test also changes a frame digest, a width, a sequence index and an input
digest, removes a step and requests an incompatible profile.

To check both standalone Linux packages from the repository root, build
the two portable archives in `sdk/native/out` and run the following command
with the locally built kit. This executes the kit's checker and both
packaged readers. It requires Python with tar extraction filters and
`qemu-aarch64` on an x86-64 Linux host.

```sh
python3 -B sdk/corpus/check-linux.py "$kit"
```

This checks cold requests, events, preflight work and fitted records.
ARM emulation supplies functional evidence only. A physical ARM device
is needed for native timing and energy measurements.

## Reopen a collection

Add a new directory name after the HTML output in the [collection
builder](../#carrying-a-collection-across-browser-restarts). Transfer this
directory to a disconnected machine. It contains only data. Use its
`start.json` for authored views and fitted overviews, or substitute the
browser's downloaded `positions.json` to return to a particular visit.

```sh
node sdk/offline.mjs --collection list.json collection.html shelf
python3 -B sdk/independent/collection.py shelf shelf/start.json > first.rgba
python3 -B sdk/independent/collection.py shelf positions.json --native sdk/native/out/mole > current.rgba
python3 -B sdk/independent/collection.py shelf positions.json --member 0 --replace edited.pr --save > return.json
```

The Python launcher handles the directory in both modes shown here.
The [standalone reader](../native/USING.md#resume-a-collection) also
accepts these files directly, including repeated switches over a pipe. By default the
standalone Python decoder checks and renders each requested position.
With a trusted executable supplied by the caller, native Blood checks
every surviving view and renders the selected one. Standard output is
packed RGBA and standard error carries active event names on success.
Check the exit status before using either stream. Use **Resume positions**
in the HTML reader to import `return.json`. Member numbers begin at zero.
Only visited members appear in a browser save. Use `start.json` to select
any member before a first visit.

The directory contains `collection.json` with `rows` and `id`. Each row
holds a unique name, the SHA-256 of the numbered file `N.pp` and either
the SHA-256 of its authored `N.pr` or null. Use lowercase hexadecimal.
The ID hashes the UTF-8 bytes of ECMAScript JSON.stringify applied to
`["Phasepaint collection 1",rows]`. Keys are well-formed Unicode, 1–128
UTF-16 units. The position document contains numeric version 1, the ID,
the current member number or null and ordered `views` pairs of member
number and standard base64 PR01. Each index can occur once. Starting
positions already include the authored cameras, so replay needs no
separate camera reads.

Missing or mismatched paintings are skipped within the input limits.
A lost current member falls back to the first surviving saved position.
An explicit selection must succeed. Wrong identities, malformed requests
against intact media and over-budget input fail before output. A save
drops unreadable members, so keep the original file for recovery.
The limits are 1 MiB per JSON file, 128 members, 36 MiB per painting
and 64 MiB total painting input. Digests detect corruption. The sender
must provide the correct directory and matching positions together.

Run `node sdk/check-offline-collection.mjs` to exercise browser export,
both decoders, corruption recovery and return to Chromium.

## Open a browser gallery directly

Copy this directory and a wall backup to a machine with Python 3.
No extraction, browser profile or native build is needed for playback.
Both full and shared archives work. Advancing a shared ZIP preserves
the reference records. The 64 MiB limit counts each resolved pair.
The first command lists display keys, exact decimal microseconds and
frame sizes. Substitute a listed key for `harbour`.

```sh
python3 -B gallery.py phasepaint-gallery.zip
python3 -B gallery.py phasepaint-gallery.zip --render harbour > harbour.rgba
python3 -B gallery.py phasepaint-gallery.zip --advance 123456789 > later.zip
```

Use a different output filename so shell redirection preserves the original.
The second command sends tight RGBA8 to stdout and active event names to
stderr. The third advances every recording by 123.456789 seconds with
independent saturation at the unsigned 64-bit limit. Select the resulting
ZIP on an empty wall to resume. The reader validates the complete
[gallery](../media/TK01.md#gallery-backup-interchange), including
unselected pairs, before writing output. It decodes one member at a time
and keeps the compressed archive in memory. It targets the five CPU
representations covered by the standalone readers.

From the repository root with the native SDK reader built, run
`node sdk/check-gallery-archive.mjs` for mixed TK01, TD01 and TC01
recordings. The check compares pixels and event output with native
playback before and after a time shift, checks the entire advanced file
against the browser encoder and exercises a replaced recording inside
an otherwise valid ZIP. The implementation uses this project's existing
Python readers. It demonstrates a separate software path under local
test. Independent adoption by an unrelated implementer remains open.
