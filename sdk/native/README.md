# Headless Lifeblood library

Linux x86-64, little endian. Build from the repository root with Blood 0.0.25, Clang and GNU binutils on PATH. The default build needs zlib development files. The checks also need gzip, Python 3 and Node 24.

```sh
sdk/native/check.sh
sdk/native/out/mole sdk/native/out/north-mole.lfb 288 > /tmp/north-mole.rgba
```

The example writes 96 × 48 top-down RGBA8 to stdout and prints `passing-light` to stderr. [mole.c](mole.c) is a regular C11 application. It uses [phasepaint.h](phasepaint.h) and [media.h](media.h). To build just the library and example run `sdk/native/build.sh`. Keep all four headers, two libraries and pkg-config file in `out/` together for a relocatable development package.

```sh
export PKG_CONFIG_PATH="$PWD/sdk/native/out"
cc sdk/native/mole.c $(pkg-config --cflags --libs phasepaint) -Wl,-rpath,"$PKG_CONFIG_PATH" -o /tmp/read-scene
cc sdk/native/mole.c sdk/native/out/libphasepaint.a -pthread -lm -lz -o /tmp/read-scene-static
```

## How it is built

The library is Blood. [sdk/blood/lib](../blood/lib) holds the scenes, renderers, deadlines and gallery, and [sdk/blood/media](../blood/media) holds gzip and PP01 framing, editions, saved requests, takes, marks, collections and region reads. They build as two Blood packages and become two members of the static archive, so a program that uses no media call needs no zlib.

What stays in C or outside the library:

- The public headers, so that C and C++ callers compile as before.
- [panorama.c](panorama.c), the PN01 parser and renderer driver. See below.
- zlib, linked as before. Gallery limits count its allocations.
- `package-internal.h` and `strings-json.h`, which the desktop player builds, and `collection.h` and `collection-digest.h`, which belong to the `mole` example.

The shared object exports the `pp_*` symbols under `PHASEPAINT_1`. The archive localizes generated runtime symbols. No windowing library is needed. ABI revision 1 is under development. The browser and native SDK consume the same [Blood package assembly](../blood/assemble.sh), which consumes the portable kernel, span program and transport files in full. The desktop event and patch code lives separately.

### Why panorama.c is still C

A Blood port (branch `wip/blood-panorama-2`) returned the same results as C over the differential test. Measured against the C library on one x86-64 host:

| Panorama work | Blood against C |
|---|---|
| Full render | 0 to 3% slower |
| Retained frame | 11 to 14% slower |
| Open and parse | 22 to 28% slower |

The three share one parsed scene and one scanline walk, so keeping only the full render in Blood would mean two copies of the walk.

Reads and writes through a raw address are null checked by `std.ffi.ffi_ptr_nonnull`. In this library's module Blood 0.0.25 often leaves that check as a call: `reserve` in [base.blood](../blood/lib/base.blood), a few lines long, calls it out of line. In a standalone package the same accesses are inlined and this loop runs as fast as C (0.41 ns per 32-byte record for both), so the cost depends on how a large module is split and has no smaller reproduction yet:

```blood
@export("x_peek")
pub fn x_peek(at: u64, n: u64) -> u32 {
    provide { std.Unsafe } {
        let sum: u32 = 0
        for i in 0..n {
            let r = std.ffi.Ptr.from_raw<Rec>(at + 32u64 * i).read()
            sum = sum.wrapping_add(r.l.to_u32())
        }
        sum
    }
}
```

The same field summed through one slice view of the records takes 0.12 ns. A view checks its pointer once, so hot loops take slices ([loops.blood](../blood/lib/loops.blood)).

## Continuous playback from a browser request

The installed [reader](USING.md#resume-playback) can feed raw RGBA to a
video pipe or texture consumer. One PR01 sets the initial sample, camera
and holds. A positive sample stride selects successive frames. The host
controls pacing. The reader consults `pp_next_change` after drawing so an
event edge can wake a held view even when its pixels stay unchanged.
A stride crossing several edges evaluates the requested sample directly.
The event stream describes membership at displayed samples only.

`check-package.sh` compares ten sequences with unconditional Wasm renders
across QFP1, QFP2, LFB1, LFD1 and PN01. Each sequence starts at sample
287 and contains twelve frames at stride one or 97. The second uses a
partial hold where available. The first crosses North Mole’s light at
288. An intentionally frozen reader diverged on the second frame at
byte 35,485. The isolated Linux test mounts only the reader, edition and
request. The ARM64 check runs the extracted reader under QEMU. Neither
test measures presentation latency or physical device power.

## Fitting playback before allocating a renderer

The [reader and C API](USING.md#fit-a-saved-view-to-a-device) use
`pp_fit_playback` for QFP1, QFP2, LFB1, LFD1 and PN01. Use the resulting
area to choose a compact renderer and size the display buffer. For
panoramas each candidate goes through `pp_panorama_playback`. For
indexed and layered input, enforce scene work limits when opening the
scene. Shrinking the output cannot change those scene bounds.

```c
#include <panorama.h>

pp_result fit_screen(const pp_scene *scene, const pp_request *original,
                     pp_request *display) {
    return pp_fit_playback(scene, original, 1280u * 720u * 4u, NULL, display);
}
```

The example caps packed bytes. A wide destination can still exceed
1280 columns. The API preserves the requested camera and uses the
original output proportions, subject to integer rounding. Refit after
changing the crop, dimensions or phase holds. The returned phase
pointer is borrowed. The caller retains the original phase storage.

The packaged readers matched 44 fitted browser SDK records on Linux
x86-64 and emulated ARM64. Each of ten requests was tested at its exact
byte count, one byte below, 8,000 bytes and four bytes. Two panorama
requests also used tighter write and edge limits. The offline browser
and native CLI both selected 150 × 150 for a 160 × 160 synthetic view
whose moving group would exceed the profile after the opening frame.
The C test pairs every supported width with a rotating height, covering
every height across the set. It checks size transitions against a
separate floating-point reference using exact powers of two. Coverage
is per axis. The full Cartesian product remains untested.

## Install the native SDK

Build the full headless SDK from the repository root with GNU tar and
gzip. Choose an empty directory for the installation. The compiler,
Blood and source tree are only needed on the build side.

```sh
sdk/native/package.sh /tmp/phasepaint.tar.gz
prefix=$(mktemp -d)
tar -xzf /tmp/phasepaint.tar.gz -C "$prefix"
"$prefix/bin/phasepaint-render" experiments/living/lifeblood/programs/north-mole.qfp.gz 288 > /tmp/north-mole.rgba
```

The [installed guide](USING.md) covers linking, pixel ownership and
replaying a PR01 file. The archive includes the sample C client, both
licenses, public headers, pkg-config metadata, the static archive,
the versioned shared object and the command-line renderer. Move the
whole prefix together. The executable finds libphasepaint.so.1 relative
to itself. Rebuild the package for each target system. A Nix build can
still refer to the Nix store for its ELF interpreter, libc and zlib.
The archive alone does not provide these system dependencies.

Run `sdk/native/check-package.sh` with C11 and C++17 compilers plus
pkg-config or pkgconf. This builds twice and compares the archives,
extracts and moves the installation, then compiles clients in a fresh
directory. The CLI, shared client and archive client each replay ten
requests across QFP1, QFP2, LFB1, LFD1 and PN01. Mismatched editions
must fail without writing a frame. With the shared library withheld,
the CLI must fail and the archive client must still work. A separate
[C++ consumer](check-client.cpp) checks padded rows, events and both
wake deadlines after releasing the input and request bytes.

This is project-local integration evidence. The test uses the same
Linux workstation for producer and consumers. It does not establish
independent implementation or compatibility with another distribution.

## Standalone Linux playback

Each x86-64 and ARM64 Linux distribution includes a static position-independent
command-line reader. Only the executable, scene and optional PR01 request
need to be available at playback. Keep the included licenses when copying
the files. The SDK provides the same API through a separate glibc build
for clients that want to link the library.

```sh
PP_PORTABLE_LINUX=1 sdk/native/package.sh /tmp/phasepaint-portable.tar.gz
prefix=$(mktemp -d)
tar -xzf /tmp/phasepaint-portable.tar.gz -C "$prefix"
"$prefix/bin/phasepaint-render" experiments/living/lifeblood/programs/north-mole.qfp.gz 288 > /tmp/view.rgba
```

The build needs Bash, Nix with flakes, Clang and LLD in addition to the
usual native build tools. [linux-inputs.sh](linux-inputs.sh) resolves
musl, zlib and the guest glibc from the project's locked nixpkgs. Save
its output and set PP_LINUX_INPUTS to the absolute filename for offline
builds while those paths remain available. Blood compiles the CLI kernel
for the selected Linux musl target. The glibc shared library resolves libc.so.6,
libm.so.6 and libz.so.1 from the application environment. On NixOS,
make those libraries available to the loader or use the standard build.

### x86-64 isolation and guest checks

```sh
PP_PORTABLE_LINUX=1 sdk/native/check-package.sh
PP_PORTABLE_LINUX=1 PP_GUEST_KERNEL=/path/to/bzImage sdk/native/check-package.sh
```

Both commands need Bubblewrap with user namespaces. The second also
needs qemu-system-x86_64, GNU cpio and an x86-64 kernel supporting an
initramfs and serial console. Set PP_COMPARE_ARCHIVE to an absolute path
to compare a specific file with the two clean builds.

The [isolation test](check-linux.sh) inspects ELF dependencies and runs
each request twice in empty, network-isolated filesystems. One mounts
only the standalone reader and its two inputs. The other adds a small C
host, its loader, libphasepaint and system libraries. Withhold the loader
and the dynamic host must fail. The [guest test](check-guest.sh) boots
a separate kernel under software emulation with 256 MiB of guest RAM
and no network or disk. Its [test init](guest-init.c) launches a fresh
reader for each request and compares every byte of RGBA and event output.

Local x86-64 runs matched 20 isolated views and ten guest views across
LFB1, LFD1, PN01, QFP1 and QFP2 at sample 288 and the maximum u64 sample.
Linux 6.18.70 ran as guest on a 6.18.71 host. INJECT_GUEST_PIXEL=1 made
the guest check fail at nine matches. This verifies a separate kernel
and filesystem on the workstation. Performance, physical device behaviour
and other Linux distributions still require direct measurement.

## ARM64 distribution

Cross-build on x86-64 Linux with the standalone prerequisites above,
LLVM objcopy and qemu-aarch64. The ARM64 build uses the same pinned
nixpkgs revision for both target C libraries and LLVM compiler-rt.
Set LLVM_OBJCOPY to an absolute executable path if llvm-objcopy is
outside PATH. Resolve separate PP_LINUX_INPUTS lists for each target.

```sh
export PP_PORTABLE_LINUX=1
sdk/native/package.sh /tmp/phasepaint-x86.tar.gz
export PP_LINUX_ARCH=aarch64
sdk/native/package.sh /tmp/phasepaint-arm.tar.gz
PP_X86_ARCHIVE=/tmp/phasepaint-x86.tar.gz \
  PP_COMPARE_ARCHIVE=/tmp/phasepaint-arm.tar.gz \
  PP_GUEST_KERNEL=/path/to/arm64/Image sdk/native/check-package.sh
```

Omit PP_GUEST_KERNEL to test with user-mode emulation alone. With a
kernel, the check also requires qemu-system-aarch64 and cpio. Choose
an uncompressed ARM64 Linux Image with support for the QEMU virt
machine, initramfs and PL011 console. Without PP_X86_ARCHIVE, the test
builds its own x86-64 counterpart. Use trusted local package archives.

For offline checks, set `PP_X86_INPUTS` to the absolute path of the
x86-64 input list alongside the ARM64 `PP_LINUX_INPUTS`. Otherwise the
check resolves the host inputs with `linux-inputs.sh`. The two gallery
clients link zlib from matching pinned sources. Changing only the
x86-64 library from 1.3.2 to 1.4 increased the opening peak for the
packaged layered fixtures from 105,540 to 105,556 bytes. The local
unpackaged measurements below use 1.3.2. A host should measure its own
allocation ceiling before using these figures.

[Cross-package checks](check-arm-package.sh) compare the installed
headers, pkg-config metadata, architecture of each ELF object and
exported shared-library symbols. Both standalone readers consume the
same ten saved requests. Two C clients compiled against the extracted
ARM64 headers then replay them using the archive and shared library.
The checks cover PR01 serialization, pixel bytes, event membership
and visual and event wake deadlines. The guest runs only the static
musl reader. Both SDK library forms target glibc.

The local ARM64 Linux 6.18.71 guest matched ten of ten requests.
Supplying the ARM64 archive as the x86-64 reference failed the ELF check.
This is software emulation on an x86-64 workstation. A physical ARM
device and an unrelated consumer remain separate validation targets.

The [compiler-rt notice](LLVM-LICENSE.txt) accompanies the ARM64
builtins linked into the CLI. Its source is the [LLVM 23.1.7 compiler-rt
license](https://github.com/llvm/llvm-project/blob/llvmorg-23.1.7/compiler-rt/LICENSE.TXT).

## ARM64 replay

Run `sdk/native/check-arm64.sh` from the repository root on x86-64 Linux.
It also requires Bash, Nix with flakes enabled, ld.lld and qemu-aarch64.
Nix obtains guest glibc, zlib, headers and libgcc from the repository's
locked nixpkgs. For an offline build with those outputs already present,
set PP_ARM_PATHS to a file listing their five store paths, one per line.

Blood targets aarch64-unknown-linux-gnu. Clang and LLD link the shared
library and C hosts in a temporary directory, leaving the x86 build
intact. The harness verifies the ELF machine and runs guest programs
under QEMU. The host Node and Python readers supply reference results.
The optional PLAYER comparison runs on the build machine.

Local ARM64 emulation covered 196 layered requests including 84 visibility
overrides, 42 saved indexed views and 401 panorama views. The suites
also check malformed packages, held clocks, event membership, wake
deadlines, viewport changes and compact projections. A cropped CLI
request exposed stale errno after loading a scene. Each numeric argument
now starts with a cleared error indicator. Direct cropped CLI output
is checked against the same pixels as saved requests.

These checks exercise guest instruction execution and the Linux ABI.
Android libc, GPU presentation, sustained speed and battery life remain
unmeasured by this suite.

### On physical ARM64

On 1 January 2027 the static ARM64 reader matched all ten saved requests
byte for byte, pixels and events, on two Android phones. It ran from
`/data/local/tmp` over ADB with no Android build. The mean of 40 launches
at sample 288 covers process start, opening the scene and one 30,140-byte
frame. It is not a playback rate. Ranges span three batches.

| Phone | LFB1 | LFD1 | PN01 | QFP1 | QFP2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Galaxy S25 Ultra, Snapdragon 8 Elite, Android 17 | 6–8 ms | 7–9 ms | 7–9 ms | 11 ms | 55–59 ms |
| Xperia XZ, Snapdragon 820, Android 8 | 3 ms | 3 ms | 14 ms | 18 ms | 102–103 ms |

Process start dominates the small scenes, so they do not rank the phones.

## Playback under memory pressure

The example selects a compact indexed renderer for destinations up to
131,072 pixels. On this x86-64 Linux workstation the following request
failed under the old full-renderer allocation and produced all 30,140
bytes after the change. Every byte matched an unrestricted full renderer.

```sh
(ulimit -v 24576
 sdk/native/out/mole experiments/longform/demo.qfp.gz 617 0 0 1720 720 137 55 > /tmp/view.rgba)
```

The absolute process limit depends on the system loader and libraries.
For a repeatable check, [check-pressure.c](check-pressure.c) measures
virtual address space after loading the file and adjusts the soft limit
inside a separate Linux process. With 1 MiB of headroom, opening each
of two indexed fixtures must report PP_NOMEM without publishing metadata.
With 20 MiB the same input opens. Allowing 1 MiB above the open scene
then permits a compact view and denies a general one. The test rejects
an oversized request without touching the destination, resizes down,
seeks to the maximum sample, returns to the original view and checks
pixels and wake timing against a full renderer after restoring the limit.
This qualifies allocation failure handling on the host. Resident memory
is measured [separately](#native-gzip-opening).

## Opening distributed files

The default build opens the same PP01 packages as the browser for QFP1,
QFP2, LFB1, LFD1 and PN01. Pass the file contents to the library. The host chooses how
to read them. No filename, network, window or clock is required.

```c
pp_scene *scene = NULL;
pp_media_info media;
pp_limits caps = {8 * 1024 * 1024, 3440 * 1440};
pp_result result = pp_open_media(bytes, length, 2 * 1024 * 1024,
                                 &caps, NULL, &media, &scene);
```

Here the host allows 2 MiB on the wire and 8 MiB after decompression.
Hard ceilings are 36 MiB and 35 MiB respectively. The decoded profile
can impose a smaller limit. The fifth argument accepts a per-draw
[work budget](phasepaint.h) for layers. PN01 uses its spatial work API.
On success the caller can release the input immediately. The optional
metadata copy includes the format, both sizes, envelope and gzip flags,
UTF-8 title and ordered names for positional phase requests. Bare layer
programs use clock-0, clock-1 and so on. PN01 supplies its own names.
Close the scene after destroying its renderers.

The loader verifies both section CRCs and accepts one complete gzip
member or plain DATA. CRCs detect accidental damage. They provide no
publisher identity. Duplicate keys, conflicting PN01 bindings, invalid
Unicode, control characters in titles and trailing compressed bytes
fail admission. Trusted spatial extensions still require their matching renderer.

The static archive keeps media support in a separate object. Callers of
pp_open alone can omit -lz. For a build without zlib, run
`PP_DECODED_ONLY=1 sdk/native/check.sh`. This omits the media and saved request APIs and
builds the example for raw input. For custom zlib locations supply
ZLIB_CFLAGS and ZLIB_LIBS.

## Indexed playback

Open QFP1 or QFP2 with pp_open. For gzip or PP01 use pp_open_media or
pp_open_edition. The same pp_create_renderer, pp_render, pp_next_change
and [PR01](../media/PR01.md) functions work with these files. The source
is 1720 × 720. A request can crop and resize using the layered pixel-centre
rule. pp_describe reports track count in layers and the LF01 sample rate
when present, otherwise 12 Hz. Tracks have no external phase bindings or
events. The native and headless Wasm deadline queries intersect the
viewport with 32 × 24 tile masks. They include old and new sprite bounds
over a 384-sample turn. For LIFT, clip each destination run to the view and
include the tiles it currently reads, even across a row or outside the
camera. Wake by the next change of any intersecting shift or source ink.
Zero shifts preserve earlier writes, so overlapping runs contribute the
union of their dependencies. A held displacement over a static source
can sleep indefinitely. The desktop incremental draw path retains its
full displacement damage masks.
For overlapping palette tracks, each clock contributes its own earliest
possible change. The query walks at most one turn of palette entries,
using integer distances in the clock's direction. A skipped pose,
occlusion or a tile extending past the view can cause an early wake.
Partial phase holds, filtered draws, editable ground and patches require
other profiles.

The [Blood transport reader](../blood/indexed.blood) sizes a raw QFP2 payload
before allocating its expanded words. Limits apply to both stored and
expanded sizes. QFP2 input is capped at 35 MiB, expanded QFP1 at 32 MiB.
The native scene retains the expanded program and an index of 106,530 u64
entries. Each general renderer owns an index copy and two 1,238,400-pixel surfaces.
One holds the composite. The other alternates between the undisplaced
plate and a map of the final track and palette key at each source pixel.
For each axis take the smaller of source extent and output dimension.
If their product is at most 131,072, Blood projects those samples directly.
It reads displaced ink from the same immutable plate and key map, then
blends clipped sprites in original command order. Upscaling repeats the
selected pixels. Larger views use the original full compositor. Switching
paths rebuilds the source buffer, so reuse one renderer per recurring view.

pp_describe_work reports LIFT runs as max_spans. max_source_writes sums
two full frames (including a mode switch), track lengths, displacement run lengths and the largest
per-tick sum of sprite areas. It counts even transparent and clipped
sprites. The SDK rejects more than 66 million potential writes per draw.
This bounds source writes. It excludes destination transfer, validation,
memory reads and wall time. For T tracks, G displacement groups
and R runs, max_wake_edges bounds palette and displacement curve scans
and sprite ticks by (T + G + 1) × 384. max_wake_spans bounds tile mask
row comparisons and run visits by (T + 384) × 30 + R. Each run reads
its current shift. A 752-byte scratch area holds 30 source masks and a
4096-bit set to avoid scanning any group twice. Deploy the indexed Wasm
and JS binding together because the internal wake call now takes scratch.

Run `sdk/native/check.sh` with PLAYER set to the desktop Blood executable
to also compare its seeks through sample 1,000,000,000. The desktop CLI
has a smaller sample range. SDK checks cover UINT64_MAX directly.
`INJECT_INDEXED_PIXEL=1` forces the first pixel comparison to fail.
`INJECT_VIEW=1` corrupts one sampled pixel to exercise the crop oracle.
[Indexed time checks](check-indexed-time.mjs) compare reverse, stationary
and skipping clocks with a BigInt evaluator, including the palette words
passed to WebGL. This checks palette data before GPU presentation.

Run `node sdk/native/bench-indexed.mjs` to measure the Wasm CPU path
with caller storage. The table shows median milliseconds across 100
draws after 20 warmups, Node 24 on the development workstation. The
baseline ran the same script with the SDK and Wasm from 272fe47.
These are single local runs. They exclude loading, display and energy.

| Pack | 137 × 55 baseline | 137 × 55 projected | 1720 × 720 baseline | 1720 × 720 current |
|---|---:|---:|---:|---:|
| Long-form lighthouse | 10.312 | 0.141 | 10.430 | 10.314 |
| Displacement demo | 2.579 | 0.261 | 2.622 | 2.594 |
| North Mole LF01 | 1.158 | 0.087 | 1.188 | 1.167 |

The measurement covers a downsampled overview. Rebuilding the key map
each time a view switches size reduces the benefit. The alternating
lighthouse run had a p95 of 11.320 ms against 10.588 ms for steady full
draws. That benchmark uses the general renderer.

## Native gzip opening

The caller supplies the complete wire bytes. For gzip inside or outside
PP01, the native reader inflates QFP1 directly into its scene. QFP2
uses one 64 KiB input buffer and the same Blood chunk decoder as Wasm.
The optional [word count](../media/QFP.md) can avoid reallocations.
Without it, the reader grows the scene as blocks arrive. Growth may
temporarily require both allocations. The byte limit applies separately
to inflated and expanded data. Index memory, allocator overhead and
compressed input also contribute to resident memory. The reader checks
the gzip trailer and exact input consumption before indexing. The
ordinary layered loader uses an intermediate buffer. The gallery
loader inflates layered data into the scene. Both native loaders
[stream larger panoramas](#opening-compressed-panoramas).

Run on Linux from the repository root with Node and clang installed.

```sh
sh sdk/native/build.sh
node sdk/bench-open.mjs --native
```

The benchmark takes three fresh processes per case. Set PP_NATIVE_DIR to
a directory containing a compatible libphasepaint.so for comparison.
Each native process restores the Wasm PR01 request and returns all
137 × 55 pixels at sample 617 for byte comparison. All 30 pairs matched
locally across ten combinations of scene and packaging.

Median increase in process VmHWM in KiB from after reading the wire
bytes through opening, before creating a view, on this Linux workstation.

| Indexed scene | Packaging | d46e690 | Streaming |
| --- | --- | ---: | ---: |
| Demo | gzip | 14,312 | 9,968 |
| Demo | gzip with hint | 14,248 | 9,968 |
| Demo | raw | 9,912 | 9,912 |
| Long-form lighthouse | gzip | 26,816 | 15,180 |
| Long-form lighthouse | gzip with hint | 26,864 | 15,176 |
| Long-form lighthouse | raw | 15,124 | 15,120 |

The raw case already holds its larger input at baseline. Compare changes
within a row. These measurements exclude the cost of loading the input
and say nothing about mobile energy or steady playback.

## Spatial playback

Open decoded [PN01](../panorama/) bytes with the same pp_open, pp_describe,
pp_create_renderer, pp_render and pp_next_visual_change calls used for
layered scenes. World dimensions can reach 4,000,000 on each axis.
Supply a bounded output, at most 3440 × 1440. For this profile max_pixels
limits the destination area, including through the borrowed panorama API.
A native renderer never allocates a world-sized surface.

~~~sh
node --input-type=module -e "import {painting} from './sdk/panorama/painting.mjs'; process.stdout.write(painting())" > /tmp/scene.pn
sdk/native/out/mole /tmp/scene.pn 331 23920 18360 10240 5600 256 140 > /tmp/detail.rgba
~~~

After the sample, arguments are the world rectangle and two output
dimensions. The same optional crop works on a layered input. Omitting
the crop requests native size and fails before allocating a large output.

Use [panorama.h](panorama.h) to borrow the spatial scene with
pp_scene_panorama. Its lifetime ends with pp_close. Query clock names
and periods with pp_panorama_clock. Supply a phase prefix in file order.
Use {0,0} or omit trailing clocks to follow the sample. Other ratios
require a numerator smaller than a positive denominator, both u32.
The JS host also accepts signed and wider ratios. Spatial scenes have
no events or layer visibility controls. Layer-specific work, patch,
control and ground operations are unavailable.

Use `pp_panorama_playback` for a conservative bound on all samples
with the same camera, output and phase holds. Check the result against
any tighter host ceilings. As with the single-view check, require PP_OK
before using the counts. PP_LIMIT can reflect an overestimate.

Path interpolation between integer knots stays inside their coordinate
extrema, even after floor rounding. The check expands each shape by
these extrema for free clocks, keeping the exact translation for held
and single-step clocks. It charges every potentially visible shape on
the direct, reflected and overlay passes. The rows charged are bounded
by both the swept interval on the sampled grid and the ceiling of the
shape height scaled to that grid. The latter follows because the centres
are uniformly spaced and the shape interval is half open. Reversing
and clipping rows for the mirror preserves this bound. Columns and
horizontal mirror reach use the same ceilings as a single draw. No
joint period enumeration or frame history is needed.

pp_panorama_estimate computes the requested view's writes and shape
edges, including the mirror pass. pp_panorama_render accepts an optional
tighter budget, including literal zeroes. It checks all commands before
writing to the destination. The generic pp_render uses the profile
ceilings of 320 million writes and 12 million edges per frame. The
decoder recomputes commands during drawing to keep scratch storage
bounded. The input reader accepts up to 3 MiB of decoded PN01 and
uses integer JSON literals. Use the canonical encoder for portability.
The JS parser can also accept integral values written as decimals or
exponents. PP01 extraction and gzip decompression stay with the host.

[Blood](../blood/panorama.blood) handles projection rounding, ripple
displacement, polygon crossings, colour mixing, pixel writes and
segment and colour deadlines. [C](panorama.c) still handles parsing, bounds,
pass traversal, ellipse math and the library interface. This extension
builds into the native library only. Browser PN01 uses the independent
JavaScript implementation.

The [native checks](check-panorama.mjs) compare 401 requests and
5,511,130 pixels against JS, including partial phases, reflections,
a 64-edge self-intersection, an extreme world and maximum sample time.
They also check both work counts, deadlines, unaligned rows, unchanged
padding and 24 invalid or over-budget cases. Run
`(cd sdk/native && node check-panorama.mjs --inject)` to demonstrate
a deliberate pixel mismatch. The [browser suite](../conformance.mjs)
checks three disconnected views against fresh native processes.
These checks cover this Linux build. Ellipse rounding on other platforms
and independent third-party implementations remain open.

## Layered ownership and limits

- Supply a decoded LFB1 or LFD1 byte slice. The host owns decompression and file I/O. Use a bounded decompressor for untrusted input. The example uses local fixtures. The library copies at most 32 MiB at open, expands LFD1 in place and applies the Blood index checks. Pass NULL limits for profile maxima or set both fields to tighter ceilings for input bytes and source pixels.
- The scene is immutable. It can supply many independent renderers. All renderers share the scene’s 512-byte layer bounds index. Each retains one RGBA working surface at the painting's native size, up to 1,720 × 720, and a private pose index. [Large paintings](#large-paintings) size it by the output instead. Serialize access to each renderer. Destroy all renderers before closing their scene.
- Supply an unsigned 64-bit sample and an optional prefix of phase pairs in file order. Omitted entries and {0,0} follow the sample. Other entries hold a phase with numerator below denominator. [PR01](../media/PR01.md) carries these holds by name between hosts. Supply a positive integer world rectangle inside the source and an output up to 3,440 × 1,440. For destination column i, evaluate `x + floor((2*i+1)*world.width/(2*output_width))`. The same rule applies vertically.
- Destination bytes, request, phases and optional event mask must be valid, nonoverlapping host storage. Stride and capacity count bytes. The library checks the last row, writes opaque RGBA8 and leaves padding untouched. The caller retains the result across future draws. Events occupy bits in declaration order. `pp_event_name` writes to a caller-supplied 49-byte buffer.
- `pp_next_change` returns the number of samples to a possible pose or event edge. The query filters moving layers by bounds and compares projected coverage along the direction of each clock. An event always counts even if its subject is offscreen. Use `pp_next_visual_change` to skip event-only wakeups. Both queries account for the exact pixel centres sampled by the output. Occlusion, palette collisions and jumps over short poses can still cause early wakes. Use pp_next_filtered with a renderer to apply the same mask as pp_render_filtered. Its include_events flag keeps event delivery independent of ink visibility. A zero result means there is no later deadline through the last representable sample given the current holds. Recompute the deadline after every camera move, seek or external input change.

## Large paintings

LFB2 and LFD2 open through the same calls as LFB1, raw, gzipped or in a
PP01 package, up to the [contract's limits](../../assurance/large/CONTRACT.md).
A scene holds only its program. Nothing is sized by the canvas: a general
renderer allocates its frame on the first draw, as large as the sampled
output needs, at most 3440 × 1440 cells. `pp_limits.max_pixels` still
counts source pixels, so a caller can refuse by canvas area.

Drawing, holds, events, both next-change queries, `pp_control`,
`pp_patch_view`, `pp_patch_sequence`, fitting, saved requests, takes, the
gallery and `pp_describe_work` work as they do for LFB1. `max_source_writes`
keeps its definition of canvas area plus peak painted cells, which bounds any
view from above. A host that budgets it should expect values up to 2.8e11.

Two calls differ:

- `pp_set_ground`, `pp_update_ground`, `pp_patch` and `pp_patch_filtered`
  need a buffer the size of the canvas and return `PP_UNSUPPORTED`. Use
  `pp_patch_view` or `pp_patch_sequence`.
- A hidden-clock mask needs no ground. Hidden strokes show the flat
  background.

`pp_ink` and `pp_expand_patch` keep their 1720 × 720 source limit.

`./check-large.sh` holds the library, under address and undefined-behaviour
sanitizers, and the desktop player to every answer and refusal in
[vectors.json](../../assurance/large/vectors.json). It also holds deadlines,
patches, the gallery and work counts to full draws or brute force.
`check.sh` runs it.

On 2027-01-02, on a shared 16-thread x86-64 machine at load 4, the
vector paintings from 1721 × 720 to 65537 × 65535 opened in under 1 ms and
drew the whole canvas at 1720 × 720 in a median 0.53 to 0.59 ms, and a
320 × 180 detail at 1280 × 720 in 0.11 ms. Peak process memory for the
vector views was 3 to 6 MiB, and 26 to 42 MiB at 3440 × 1440.

## Editing a retained surface

Install a source-sized opaque RGBA ground with `pp_set_ground`. To switch a lamp and its reflection together, prepare the replacement pixels for each rectangle and call `pp_update_ground` for each one before drawing. The rectangle addresses the destination in source coordinates. Each input starts at the top left of its own replacement and may have padded rows. Validation precedes the copy. A rejected edit leaves all earlier accepted edits intact.

For a source-sized view, `pp_patch_filtered` takes the same hidden-clock mask as `pp_render_filtered`. Bit zero refers to the first clock. The mask hides associated strokes for that request and leaves event membership unchanged. The next `pp_patch` uses mask zero. Supply one 32-bit cell per 8 × 8 region, rounding up in both axes. Copy the marked cells from the borrowed surface before the next render. Multiple ground changes accumulate in one bounding rectangle. A full draw or successful `pp_set_ground` makes the next patch refresh the entire surface. A held phase can still need painting after a ground or visibility edit.

## Checks

A 19 × 17 fixture checks partial edge cells, static overlays, malformed ground edits and clock visibility. Across 2,880 North Mole samples, the native test applies up to two ground edits per request and varies the mask, then reconstructs each frame from reported cells alone. Full renders supply expected pixels and the event window is checked independently.

The static test exercises 16 simultaneous renderer objects, sample and phase equivalence, bounds, cropped scaling, row padding and the proposed sleep intervals against 1,440 consecutive North Mole frames. An additional 6 × 5 North Mole crop at (58, 26) falls inside an animated layer’s bounding box and misses all of its spans. Across all 2,880 samples of the joint cycle the visual deadline stays zero and every pixel stays fixed. The event-aware deadline still finds every entry and exit of `passing-light`. Shifting the crop left by one pixel includes an identical portion of the pole in all six poses. The query now sleeps through that whole cycle too. See the [projection checks](../#sleep-through-an-unchanged-view).

The dynamically linked example runs in 28 fresh processes across North Mole and Reed Light, LFB1 and LFD1, and seven samples through UINT64_MAX. Compare its outputs byte for byte with the Wasm decoder and compare event names. Run `INJECT_PIXEL=1 sdk/native/check.sh` to force a mismatch. That layered comparison covers software drawing. The separate indexed checks below exercise QFP.

## Bound work before creating a renderer

Use the [four derived counts](../media/LFB1.md#deriving-work-limits-from-validated-bytes)
to choose an edition. The original pp_open keeps its ABI. A caller that
already knows its budget can supply all four ceilings at once.

~~~c
pp_work limit = { .max_spans = 300, .max_source_writes = 16000,
                  .max_wake_edges = 150, .max_wake_spans = 1000 };
pp_scene *scene = NULL;
pp_result result = pp_open_bounded(bytes, length, NULL, &limit, &scene);
if (result == PP_OK) {
    pp_work measured;
    pp_describe_work(scene, &measured);
    pp_close(scene);
}
~~~

Zero is a real ceiling. NULL omits the work policy. The check runs after
validating and copying the program, before exposing a scene. A ceiling
failure returns PP_LIMIT with a null scene. Input byte limits remain
important. Use pp_describe_work on an already-open scene for discovery.

## Compact layered views

For an LFB1 or LFD1 scene, `pp_create_layer_view(scene, max_pixels, &view)`
allocates a renderer header plus four bytes per pixel up to the smaller
of the source area and the requested cap. The cap must be in
1 through 3,440 × 1,440. Rendering and filtered wake queries reject
outputs above the cap with `PP_LIMIT`. An optional editable ground adds
four bytes per source pixel per view. Source-sized `pp_patch` and
`pp_patch_filtered` require a general renderer and return `PP_UNSUPPORTED`
on compact views.

For either renderer use `pp_patch_view` to update a caller-owned,
tightly packed destination. Pass exactly width × height RGBA words,
a separate array of ceil(width/8) × ceil(height/8) 32-bit cells,
reset, an optional event pointer and a hidden-clock mask. Both
dimensions refer to the output. Set reset to 1 on first use, after
a resize or if the previous output was lost. Set it to 0 to compare
against the existing destination, including across seeks, new
camera positions, ground edits and clock changes. The caller can keep
separate arrays for independent views. The function updates the output
in place and sets each cell to 1 on reset or any visible difference
and 0 otherwise. Rendering invalidates any source-sized patch history.
The [browser API](../#destination-patches) uses the same Blood comparison.

Both general and compact renderers use [Blood projection](../#destination-sized-layered-drawing)
for smaller grids with or without a ground. The command-line reader reserves a
compact view for layered requests, including saved requests and
continuous replay. Targets can have padded, unaligned rows. The
renderer borrows the scene and must be destroyed before it is closed.

## Retained magnification

Use `pp_patch_sequence` for repeated layered draws into one exclusive
packed output. Supply the same buffers as for `pp_patch_view`, replacing
the reset flag with a pointer to a zero-initialised `pp_patch_layout`.
Keep one layout per output. Clear it to zero after replacing, editing
or losing the pixels. It has no pointers or scene ownership. Invalid
requests preserve the layout. The [sampling rules](../#magnification-and-repeated-views)
allow arbitrary seeks and camera changes. Use `pp_patch_view` with
reset zero to compare against arbitrary existing contents.

From sdk/native, after `./check.sh`, run

```sh
clang -std=c11 -O2 bench-zoom.c out/libphasepaint.a -lm -pthread -o out/bench-zoom
out/bench-zoom < out/north-mole.lfb
```

Local x86-64 results in median microseconds for alternating calls on
the 81 × 39 crop follow. Both retained paths update the caller's
destination in place. Direct draws copy the whole destination. Each
block checks the three buffers and both change masks. Timings exclude
presentation and the verification pass.

| Output | Direct | Arbitrary prior | Retained layout |
| --- | ---: | ---: | ---: |
| 137 × 55 | 8.6 | 16.5 | 16.4 |
| 639 × 359 | 23.3 | 310.5 | 12.8 |
| 1,920 × 1,080 | 122.7 | 2,646.8 | 20.0 |
| 3,440 × 1,440 | 310.0 | 6,374.5 | 42.5 |

## Expanding source damage

For a complete layered view at source size or larger, call
`pp_patch_filtered` on a general renderer and pass its borrowed
surface and source mask to `pp_expand_patch` before the next render.
Supply the source width and height in pixels and both cell counts in
32-bit words. Destination storage is tightly packed RGBA, one word
per output pixel, and must be disjoint from both masks and the source.
The output width and height must each be at least the corresponding
source extent and fit within 3,440 × 1,440.

Use reset 1 initially and whenever dimensions or buffer contents
change outside this sequence. Otherwise pass 0 and keep the last
output intact. If any intervening source patch was skipped, reset or
supply the union of all skipped and current damage. The function can
only see the source cells it receives. It marks every destination
block on reset and exactly the visibly changed blocks thereafter.
Use `pp_patch_sequence` for crops or mixed-axis reductions.

## Compact indexed views

For a fixed display choose a maximum **output** area between 1 and
131,072 pixels. The camera can still pan anywhere across the full
painting. The renderer borrows the scene index and allocates one header
plus three u32 words per maximum pixel. Destroy all views before the
scene. The general renderer remains available for full-size destinations.

```c
pp_renderer *view;
pp_result rc = pp_create_indexed_view(scene, 137 * 55, &view);
if (rc) return rc;
pp_request request = {331, {0, 0, 1720, 720}, 137, 55, NULL, 0};
rc = pp_render(view, &request, &target, NULL);
pp_destroy_renderer(view);
return rc;
```

Supply a caller-owned target as usual. pp_render and pp_next_filtered
return PP_LIMIT for output larger than the declared capacity. The scene
queries pp_next_change and pp_next_visual_change have no renderer cap.
The native scene's original pp_limits.max_pixels still applies to source
admission. Set the display bound separately at renderer creation.

Blood computes the final source address after ordered LIFT runs, then
reuses a cached track key if that address matches the previous draw.
On a miss it scans up to 64 tracks in reverse order, skipping uncovered
tiles and binary-searching the sorted addresses of remaining tracks.
The cache key includes the source address so camera moves and displaced
offscreen sources cannot reuse unrelated ink. The third word holds the
composite pixel. Sprite compositing and sampling use the same code as
the general projected path. A moving camera can incur more lookup work.

### Magnified indexed playback

`pp_create_indexed_grid(scene, 3440*1440, 137*55, &view)` sets separate
output and sampled grid limits. The CLI selects this mode automatically
when the grid fits. The older `pp_create_indexed_view` sets both limits
to the same value. In either case `pp_render` and `pp_next_filtered`
return `PP_LIMIT` before changing the destination or deadline if either
bound fails. Scene-wide queries remain independent of renderer capacity.

Use `pp_fit_indexed_grid` or [the command-line fitter](USING.md) to
choose a camera's destination before allocating the renderer. Blood
checks the same descending grids as the browser and keeps the sample
and world rectangle unchanged. The package check compares 56 fitted
PR01 records, including twelve compact-grid cases with pixel comparisons.

For [multi-pass sampling](../#bounded-indexed-strips), use
`pp_fit_indexed_strips` and `pp_create_indexed_strips` with matching
cell and pass limits. The grid functions select one pass. Both new
functions check the single-pass `pp_describe_work` span bound times
the allowed passes against the scene's opening budget. A zero pass
limit returns `PP_INVALID`. More than 64 or excessive span work returns
`PP_LIMIT`. The compact grid is reused across passes.
Use `pp_indexed_work` for the [exact camera query](USING.md#fit-a-saved-view-to-a-device).
It computes the required pass count without allocating a surface. A
single Blood function supplies that count for fitting, preflight and
renderer capacity checks.

For a 137 × 55 crop filling 3440 × 1440, the private grid takes 90,420
bytes plus a fixed header. The caller still provides 19,814,400 bytes
for tightly packed output. The shared scene is separate. The Linux
pressure check reserves the destination before loading, then allows
one MiB of additional address space after open. Both indexed fixtures
rendered under that limit while creating a general renderer failed.
The CLI matched the general Wasm output byte for byte on three packs.
[Browser usage](../#magnified-indexed-playback) uses the same sampling rule.

For QFP1 and QFP2, use `pp_patch_sequence` with a zeroed
`pp_patch_layout` per packed destination. Blood compares the projected
colours using the same functions as layered playback. Keep that layout
with the destination and zero it after losing the pixels. Use
`pp_patch_view` for arbitrary prior contents. Indexed scenes have no
event bits or hidden clock inputs. The [browser contract](../#retaining-indexed-output)
uses the same 8 × 8 mask convention.

The native zoom checks now include indexed packs. From this directory,
after compiling bench-zoom.c as above, run
`gzip -dc ../../experiments/longform/demo.qfp.gz | out/bench-zoom`.
The three columns time direct, arbitrary prior and retained layout
respectively. The latter two produce identical masks. The checker also
compares every destination pixel and cell to a separate source crop,
including changed grid shapes, partial edge cells and padded row guards.

### Adaptive indexed output

For QFP playback, keep a zero-initialized `pp_indexed_state` beside each
packed destination. Use the same disjoint pixel and cell buffers as
`pp_patch_sequence`. After a successful call, present the whole target
if `state.full` is set. The cell array is untouched in that case and
may contain stale data. Otherwise use the exact 8 × 8 mask and skip
presentation for an empty mask. Zero the state after losing the target,
modifying pixels externally or switching renderers.

```c
pp_indexed_state state = {0};
/* Keep state, pixels and cells across the calls in the playback loop. */
pp_result rc = pp_update_indexed(view, &request, pixels, pixel_count,
                                 cells, cell_count, &state);
```

The [shared Blood decision](../#adaptive-indexed-presentation) affects
transfer cost only. To compare all output bytes, verify exact masks
and check the stop after a moving camera, run from sdk/native after
`./build.sh`.

```sh
clang -std=c11 -O2 bench-retained.c out/libphasepaint.a -lm -pthread -o out/bench-retained
gzip -dc ../../experiments/longform/demo.qfp.gz | out/bench-retained
```

### Panning a compact indexed view

A pan can keep nearly every sampled source address and move it to a
different output slot. Blood searches the previous grid for the new
centre address and tries that offset across the grid. It copies in the
direction that preserves unread entries. Overlapping displacements and
camera changes can destroy ordering. The search result is only a hint.
Every copied key must match the new final source address exactly. Misses
use the usual reverse track lookup. The shift needs no new buffer.
The indexed Wasm size grew from 37,562 to 38,335 bytes.

Run from the repository root with the native library built. The optional
prior Wasm file adds a middle timing column between the full index and
the current compact renderer. The native harness reads an uncompressed
QFP1 or QFP2 on standard input.

```sh
node sdk/native/bench-pan.mjs
clang -std=c11 -O2 sdk/native/bench-pan.c sdk/native/out/libphasepaint.a -lm -pthread -o /tmp/pp-pan
gzip -dc experiments/longform/demo.qfp.gz | /tmp/pp-pan
```

Local median elapsed milliseconds per 256 × 128 compact draw, comparing
revision `578d2b8` with the shifted cache. Each case uses 16 warmups and
80 measured draws. Both harnesses compare every frame to the full index.
The native runs are separate processes. The Node harness rotates the
order of the two Wasm builds and the full index within a process.

| View | Native before | Native after | Wasm before | Wasm after |
| --- | ---: | ---: | ---: | ---: |
| Lighthouse, still camera | 0.215 | 0.204 | 0.333 | 0.330 |
| Lighthouse, horizontal pan | 1.531 | 0.253 | 2.321 | 0.406 |
| Lighthouse, diagonal pan | 1.513 | 0.269 | 2.347 | 0.428 |
| Lighthouse, 3 source pixels per step at 3× reduction | 1.778 | 0.252 | 2.825 | 0.413 |
| Lighthouse, 1 source pixel per step at 3× reduction | 1.780 | 1.792 | 2.822 | 2.823 |
| Lighthouse, jumps and resizes | 1.453 | 1.411 | 2.402 | 2.425 |
| Displaced demo, horizontal pan | 0.251 | 0.175 | 0.425 | 0.304 |
| Indexed North Mole, horizontal pan | 0.349 | 0.167 | 0.494 | 0.286 |

The benefit depends on shared sample positions. A one-pixel step at
threefold reduction samples a different lattice. Abrupt camera changes
can also cost slightly more. The general index remains a useful option
when memory permits. These runs exclude display work and power.

### Compact lookup during zoom and unaligned motion

For a miss in the shifted cache, Blood retains a search position in
each track for the duration of one draw. It occupies the high 32 bits
of the existing track offset word. Validated track addresses strictly
increase. If address A occurs at index i, an address A+d cannot occur
past i+d. Check that endpoint directly, then search only the remaining
interval. For a backwards displacement, check the adjacent gap before
searching the prefix. This also handles repeated addresses, competing
tracks and a camera with no positions in common with the previous view.
The choice of track still follows reverse paint order.

The two pan harnesses above include a centred zoom between 256 × 128 and
640 × 320 source rectangles with constant 256 × 128 output. Local median
milliseconds against the previous shifted cache at `587dcd9` follow.
These are fresh runs. The indexed Wasm grew by 286 bytes to 38,621 bytes.
Scratch sizes and the ABI are unchanged.

| Compact request | Native before | Native after | Wasm before | Wasm after |
| --- | ---: | ---: | ---: | ---: |
| Lighthouse, zoom | 1.617 | 0.488 | 2.737 | 0.635 |
| Lighthouse, 1 pixel pan at 3× reduction | 1.815 | 0.539 | 2.845 | 0.687 |
| Lighthouse, jumps and resizes | 1.473 | 0.442 | 2.328 | 0.577 |
| Lighthouse, aligned horizontal pan | 0.259 | 0.265 | 0.411 | 0.382 |
| Displaced demo, zoom | 0.578 | 0.262 | 0.969 | 0.403 |
| Indexed North Mole, zoom | 0.332 | 0.299 | 0.514 | 0.467 |

The largest gains occur on dense tracks during changes in sampling.
The native aligned pan was slightly slower in this run. Timing includes
neither GPU presentation nor decoding the painting.

After building native and Wasm, `node sdk/native/check-compact.mjs`
compares compact output against a direct mask formula across all 1,024
occupancy masks of ten cells and all 100 ordered pairs of reads per mask.
The test uses 64 tracks and displacement to select positions. Set
`PP_LOOKUP_FAULT=1` to corrupt a pixel and check the failure path.
This enumerates that finite input family only.

### Memory and switching measurements

Run `sh sdk/native/bench-memory.sh` after building the library. Each row
runs in a fresh Linux process using raw QFP2, including file input, scene
validation and 120 draws. Peak RSS is getrusage(RUSAGE_SELF). Timing
uses CLOCK_MONOTONIC around pp_render, excluding 20 warmups. These are
single local runs with one shared scene and round-robin 137 × 55 views.
The operating system can leave untouched allocations nonresident.

| Fixture | Views | General peak KiB | Compact peak KiB | General mean ms | Compact mean ms |
|---|---:|---:|---:|---:|---:|
| Displacement | 1 | 17,488 | 16,352 | 0.113 | 0.113 |
| Displacement | 16 | 103,244 | 16,084 | 0.117 | 0.147 |
| Lighthouse | 1 | 28,988 | 29,004 | 0.086 | 0.095 |
| Lighthouse | 16 | 108,240 | 28,984 | 0.086 | 0.095 |

Alternating the same renderer between 137 × 55 and 1720 × 720 took
1.117 ms per displacement draw and 4.148 ms per lighthouse draw on
average. Keeping separate compact and general renderers took 0.634 and
3.634 ms. Lighthouse p95 rose from 8.016 to 8.895 ms with separate views.

The [Wasm checks](check-compact.mjs) open 16 compact 137 × 55 views,
reuse closed slots and force linear-memory growth. The indexed Wasm
reader now stages packed blocks in 64 KiB of future index storage.
Blood carries cumulative deltas across chunks and checks each extent.
A QFP2 fixture spanning every splittable block type uses the same
linear space as its raw QFP1 equivalent and produces identical pixels.

| Wasm linear bytes | Previous compact × 1 | Compact × 1 | Compact × 16 | Full × 1 |
| --- | ---: | ---: | ---: | ---: |
| Displacement | 15,138,816 | 11,403,264 | 12,713,984 | 21,168,128 |
| Lighthouse | 28,114,944 | 16,711,680 | 18,022,400 | 26,476,544 |
| North Mole LF01 | 7,274,496 | 7,274,496 | 8,585,216 | 16,973,824 |

Previous figures use the loader at 5776d4e. These counts exclude host
buffers, the browser and the display. The JS host still inflates a complete
payload. A compact scene releases that reference after indexing. Full
instances still need the payload to open another independent view.
Native decoding already reads directly from the caller's supplied bytes.

### Choosing an index for interactive playback

On Linux, build with `sdk/native/build.sh`, then run
`python3 sdk/native/bench-session.py`. Use the general renderer for frequent
camera changes when memory permits. The compact view is useful for constrained
hosts and quick previews. Both reuse one renderer and one caller-owned target
throughout this test. Compact reserves capacity for 131,072 output pixels.

| Scene | Index | First draw including open (ms) | Resize (ms/draw) | Session (ms) | Peak RSS (KiB) |
| --- | --- | ---: | ---: | ---: | ---: |
| Lighthouse | General | 21.95 | 0.391 | 144.2 | 24,088 |
| Lighthouse | Compact | 19.38 | 0.893 | 311.0 | 19,440 |
| Displacement | General | 13.88 | 0.265 | 96.2 | 18,886 |
| Displacement | Compact | 11.82 | 0.489 | 154.8 | 14,236 |
| North Mole | General | 6.14 | 0.170 | 60.6 | 14,770 |
| North Mole | Compact | 4.80 | 0.543 | 158.5 | 10,144 |

Local x86-64 medians of six fresh processes per row, alternating order.
Each pair first passed a separate byte comparison of all 320 RGBA frames.
Set `PP_SESSION_FAULT=1` to check that the comparison stops at frame 128.
Five 64-draw stages hold the camera, zoom, resize from 128 × 64 to
512 × 256 and back, pan at maximum output and return to 256 × 128.
The return starts at the last unsigned 64-bit sample and seeks back.
Resize measures changing the grid within reserved capacity. Peak RSS is
the process high-water mark including decompression. The script also prints
resident samples before opening, at maximum output and after returning.

Session time includes opening compressed bytes already in memory, renderer
and target setup, and timed draws. It excludes disk reads, scheduling,
presentation and teardown. No battery or device-wide power inference follows.
The initial Blood surface now starts unassigned. A cropped first draw builds
keys directly, avoiding a redundant 4,953,600-byte plate copy. Full draws
still restore the original plate. The copy removal alone gave no clear
first-frame speedup against the preceding build.

## Native gallery memory

The [gallery API](USING.md#share-a-native-playback-budget) shares decoded
scenes across independently seekable views. In the Linux test the QFP2
demo uses a 501 × 213 destination. North Mole uses 137 × 55, with one
clock held. Both LFB1 and LFD1 inputs were checked. With 15 layered views
already present, a 24-pass indexed view used nine sampled rows at once.

| Registered resources | Requested heap bytes |
|---|---:|
| Gallery, two scene registrations, scenes and shared index | 10,161,464 |
| Each layered view including output | 49,724 |
| Indexed view including output at 24 passes | 482,112 |
| Total for 15 layered and one indexed view | 11,389,436 |
| Total for eight of each, all single-pass | 24,227,736 |

The x86-64 and emulated ARM64 packages agreed for these fixtures. The
x86-64 static library test in `sdk/native/check.sh` also wraps malloc,
calloc, realloc and free. It compares live requested bytes to the
gallery report, refuses a QFP2 shrink, forces each acquisition allocation
to fail and checks release. The wrapper observed no allocation while
drawing the tested views. Whole-process RSS and energy remain unmeasured.

One byte below the nine-row budget for a single indexed view, keeping
501 × 213 takes 27 passes of at most eight rows. With a 24-pass ceiling
and fitting enabled, the next accepted size is 470 × 200. The test
enumerates all allowed pass counts for 4,096 generated budgets and
cameras to cross-check Blood's exact-size choice.

The indexed validator now borrows the future sprite-row cache while
opening a scene. The 19,350 words of track overlap bits and at most
16,414 words of displacement bounds and masks use the same 92,160-word
area at separate stages. After successful validation Blood fills the
sprite bounds. The index size and the file format stay unchanged.

## Switching within the gallery limit

The [native replacement API](USING.md#switch-paintings-under-one-memory-limit)
keeps the previous scene and view alive until the candidate produces
pixels and event membership. The host can keep drawing after an invalid
camera, damaged stream, work refusal or allocation failure. A successful
swap invalidates the previous pixel pointer. For a live host the call is
synchronous. Measure opening latency separately from the memory limit.

With North Mole LFD1 retained, the following Linux x86-64 runs requested
a 96 × 48 crop at sample 288 and a 137 × 55 output for both scenes.
Each replacement passed at its measured peak and kept the old scene
playable one byte below that peak.

| Incoming file | Two destinations, bytes | Reused destination, bytes |
|---|---:|---:|
| North Mole LFB1 gzip | 115,288 | 105,540 |
| North Mole QFP1 gzip | 6,154,176 | 6,123,996 |
| Demo QFP2 gzip | 10,297,776 | 10,267,596 |
| Long-form QFP2 in PP01 | 15,629,400 | 15,599,220 |

The first column records the earlier separate-view implementation.
The current test reuses the packed output. For LFB1 the opening peak
now sets the minimum. At 105,539 bytes the loader stops before checking
a deliberately corrupted gzip trailer. At 105,540 it reads the trailer
and reports invalid data. Both errors leave the old frame usable.

Run `sdk/native/check.sh` on Linux. The static test wraps heap calls,
checks the opening peak separately from first draw, injects allocation
failures in sequence and corrupts gzip trailers. It compares pixels and
events against an ordinary renderer. The gallery accounts for inflater
state, window, alignment headers and the 64 KiB packed block buffer.
Scanning compressed QFP2 before filling the final allocation avoids
growth or shrink operations. This costs a second inflation pass. The
ordinary unbudgeted reader retains single-pass decoding.

The Linux address-space test also limits process headroom to 1 MiB
after opening each QFP2 fixture. The second open failed with `PP_NOMEM`.
The original view sought to sample 2⁶⁴ − 1 and matched a replacement
draw after restoring the process limit. The installed x86-64 and QEMU
ARM64 clients agreed on first-frame checksums, event masks, peak byte
counts and rollback for all four PP01 fixtures. Physical ARM64 timing
and memory use remain open.

## Panoramic gallery playback

The same [gallery slot](USING.md#panoramic-galleries) accepts PN01
worlds and PV01 cuts. Admission uses Blood's playback grids and checks
the camera over all samples under the supplied holds. The output is
packed RGBA. No panorama scratch allocation is needed during a full
draw. Registration counts each parsed scene once, including unused
space in each allocated page of shapes, coordinates, groups and paints.

The Bells of Hestvik water test compares the world with a cut starting
at (23920, 18360). It covers six draws including the maximum sample,
held boat and tide, a fitted 69 × 28 output under a 2,000-pixel limit
and rejection one column outside the cut. Removing shapes that stay
strictly above the crop changed 2,382 of 7,535 pixels at sample 288.
The gallery preserves those reflection sources. The static Linux check
also injects allocation failures and tests exact and one-byte-short
limits on raw, gzip and packaged inputs.

### Opening compressed panoramas

The native reader accepts raw or PP01-wrapped gzip for PN01 and PV01.
For expanded documents above 54 KiB the JSON parser consumes one 16 KiB
window at a time. It can finish a token in the next window, including
an escaped surrogate pair. The region header stays on the stack. The
reader checks the complete gzip trailer and rejects extra members before
returning a scene. A truncated refill cannot stand in for end of input.

For smaller documents the reader finishes inflation before allocating
geometry. Forcing the regional cut through the window raised temporary
heap from 50,261 to 56,360 bytes on the test host. The 54 KiB cutoff
keeps the previous path below that measured crossover. This policy
does not cap process memory. The gallery charges actual zlib allocations
and geometry capacity against the caller's limit.

Run `sdk/native/bench-pan-open.sh` after building the native library.
An optional absolute path to an earlier `libphasepaint.a` compares
the same input and host zlib across revisions. The benchmark opens
one gallery edition at a time, renders a water crop at 46 sample
positions and checks the sequence checksum across encodings and builds.
The synthetic fields share a second expected image. The reported
median and p95 cover opening alone after five warmups. Transient bytes
are the gallery peak minus the resident charge after admission. Wire
data, allocator overhead, the verification draw and host memory are
outside this measure.

Set `PP_BENCH_LIB` to an absolute path to use a packaged current
library. One matched Linux x86-64 comparison linked the archive from
`b2878f3` and `4e4c265` to the same zlib 1.3.2. The last row
pads the whole panorama with legal trailing whitespace to the 3 MiB
limit. It exercises parser consumption without adding any geometry.

| Input | Resident bytes | Earlier temporary bytes | Current temporary bytes |
|---|---:|---:|---:|
| Raw PN01 | 1,505,676 | 0 | 0 |
| Whole panorama in gzip PP01 | 1,505,676 | 361,191 | 56,360 |
| Regional cut in PP01 | 444,904 | 0 | 0 |
| Regional cut in gzip | 444,904 | 50,261 | 50,261 |
| Padded PN01 in gzip | 3,031,840 | 3,145,712 | 56,360 |

After the builds finished, two paired runs gave median whole gzip
opening times of 2.07 and 1.83 ms before the change, then 2.47 and
2.32 ms with the window. Median thread CPU time rose from 2.03 and
1.82 ms to 2.39 and 2.24 ms. Raw PN01 also slowed from 0.70 and
0.49 ms to 1.07 and 1.02 ms. This indicates additional parser cost
even without inflation. The whole gzip wall-time p95 varied from 3.50
to 59.97 ms on the new build. Treat the results as local evidence.
All cases produced the same sequence checksum. The x86-64 and emulated
ARM64 packages also matched on compressed whole and regional renders
with zlib 1.4.

### Geometry storage

The parser now allocates records as it encounters them. Each record
type starts with eight slots. A ninth entry promotes the first page
to its regular size, charging both allocations until the copy succeeds.
Each subsequent page holds 32 groups, 64 paints or 256 shapes. Paths
and polygons stay contiguous for Blood's geometry routines. Rectangles
and ellipses store their bounds once. Whitespace can cost parsing time
but no longer changes the retained geometry charge.

The integer parser checks for ten available bytes before taking the
contiguous path. That covers a sign, eight digits and a delimiter.
The first value above 16,777,215 fails immediately. Tokens near a
buffer boundary still use the refill path.

A Linux x86-64 run compared the `a0ebc19` library against `4e4c265`
with the same benchmark executable source and host zlib. Each pair is
earlier → paged. Both builds produced sequence checksum `7af04aa5`
for Hestvik and `5d56eaa5` for the two synthetic fields.

| Input | Resident bytes | Median opening CPU ms |
|---|---:|---:|
| Raw PN01 | 1,505,676 → 434,072 | 0.614 → 0.756 |
| Whole gzip PP01 | 1,505,676 → 434,072 | 1.961 → 1.909 |
| Regional PP01 | 444,904 → 73,496 | 0.167 → 0.124 |
| Regional gzip | 444,904 → 73,496 | 0.316 → 0.248 |
| Padded gzip | 3,031,840 → 434,072 | 8.379 → 8.045 |
| One rectangle | 5,508 → 6,752 | 0.001 → 0.001 |
| 20,000 rectangles | 1,619,012 → 653,664 | 0.800 → 0.761 |

The smallest field costs 1,244 extra bytes for page bookkeeping and
initial capacity. The compressed whole and cut still used 56,360 and
50,261 transient bytes. Other builds ran concurrently. Whole gzip
wall-time p95 exceeded 80 ms in both versions. Raw parsing regressed
in this run. After both builds finished, the same comparison gave
0.583 → 0.436 ms median CPU for raw PN01, 1.600 → 1.468 ms for
whole gzip and 0.735 → 0.636 ms for the dense field. All memory
charges and checksums repeated exactly. The change in timing direction
under load warrants isolated measurements before claiming a speedup.

The native checks exercise translucent neighbours across a page break,
2,048 groups with maximum paths, 2,048 paints and 300,000 shape
coordinates. Another triangle must fail. The gallery compares retained
bytes across encodings and injects allocation failures during replacement
of the one-shape and 20,000-shape controls on Linux x86-64.

The Linux suite wraps the allocator and checks peak bytes and rollback
at one byte below the measured limit. The media tests split UTF-8,
escaped surrogate pairs, signed values, clock names and the mirror
literal at window boundaries. They also cover invalid bytes on refill,
damaged trailers after whitespace, both sides of the short-input cutoff
and the 3 MiB document ceiling.

### Skipping off-camera geometry

At `93f180f` each complete run of 32 consecutive shapes added a
16-byte local bounding box. The [paired bounds](#paired-bounds) below
keep the same space per complete pair of runs. A traversal can skip the run only within one translation
group. Drawing tests the projected rows and horizontal reach, including
the water pass. An update checks both the old and new positions before
skipping and clears stale row intervals. Playback admission uses the
whole motion envelope of each free group. Wake planning preserves the
existing conservative path envelope and stops as soon as a moving
reflection requires the next sample. At the final sample it returns zero.

At that revision the pointer and boxes brought Hestvik to 438,128 retained bytes
for either the whole or padded file, and 73,952 for the regional cut.
The 20,000-rectangle field costs 663,672 bytes and one rectangle costs
6,760. There is no wire change or per-frame index allocation.

From `sdk/native`, save the earlier shared library as `out/before.so`
before rebuilding. Compare both load orders with the same compiler.

```sh
./build.sh
node check-water.mjs out
clang -std=c11 -O2 -Wall -Wextra -Werror bench-panorama.c -ldl -o out/bench-panorama
export PP_BENCH_CROP=1
for source in sparse dense scattered bands whole; do
    out/bench-panorama "out/$source.pn" out/before.so out/libphasepaint.so --both
    out/bench-panorama "out/$source.pn" out/libphasepaint.so out/before.so --both
done
out/bench-panorama out/whole.pn out/before.so out/libphasepaint.so --both boat
```

Local Linux x86-64 median thread CPU in microseconds, `a0ebc19` →
indexed. Each row uses 40 adjacent updates after five warmups. The
10,240 × 5,600 crop starts at (23,920, 18,360). Both libraries must
agree on deadlines, RGBA and changed cells at every sample. Injecting
`PP_BENCH_BAD_WAKE=1` failed the deadline check at sample six.

| Scene | Output | Wake | Retained update |
|---|---|---:|---:|
| One shape | 137 × 55 | 0.46 → 0.45 | 0.61 → 0.62 |
| 20,000 shapes | 137 × 55 | 118.12 → 1.29 | 25.72 → 2.68 |
| 20,000 shapes | 512 × 280 | 165.37 → 1.78 | 26.44 → 3.20 |
| Scattered 20,000 shapes | 137 × 55 | 106.43 → 34.27 | 27.13 → 38.80 |
| Hestvik | 137 × 55 | 261.98 → 28.02 | 229.98 → 220.13 |
| Hestvik | 512 × 280 | 384.05 → 49.76 | 1,117.76 → 1,130.80 |
| Hestvik, boat alone | 512 × 280 | 388.19 → 115.87 | 877.26 → 869.84 |

Reversing library order also showed a small regression for the larger
all-clock water update (1,153 → 1,182 µs). All 11,200 rows still needed
recomposition there. The dense control deliberately places 19,999
rectangles outside the view. Its gains depend on spatial locality in
paint order. The scattered control alternates the same number of
off-camera shapes between opposing corners. Each bounding box spans
the view. All three synthetic crops match checksum `5d56eaa5`, yet
scattered updates cost more with the index in both library orders.
These timings exclude display work and power.

### Paired bounds

The native reader now groups 64 consecutive shapes. It tries a split
at the midpoint of the horizontal range of shape centres and another
along the vertical axis. Each candidate encloses the **whole** shape
on the side containing its centre. Compare the sums of both box areas
in 64-bit arithmetic and keep the smaller pair, preferring horizontal
centre coordinates on ties. The split never changes drawing order.
A complete run inside a single translation group can be skipped only
when both boxes miss. Partial groups still visit individual shapes.

Splitting along the widest axis alone reduced CPU on the scattered
control. It left the banded control at 44.22 µs per retained update.
That field has three columns and two widely separated horizontal
bands. The longest dimension is horizontal, but splitting vertically
is what exposes the empty water crop. The area rule handles both.

The [same benchmark](#skipping-off-camera-geometry) compared
`93f180f` → paired bounds on Linux x86-64. Times are median thread
CPU in µs. The camera, holds and output dimensions stayed fixed.

| Scene | Output | Wake | Retained update |
|---|---|---:|---:|
| Dense | 137 × 55 | 1.19 → 0.97 | 2.45 → 2.50 |
| Scattered | 137 × 55 | 34.87 → 1.13 | 39.16 → 2.64 |
| Two bands | 137 × 55 | 34.45 → 1.31 | 44.91 → 2.88 |
| Hestvik | 137 × 55 | 23.17 → 23.80 | 207.60 → 211.26 |
| Hestvik | 512 × 280 | 48.76 → 49.56 | 1,084.91 → 1,076.99 |

Reversing load order gave 39.28 → 2.73 and 43.32 → 2.75 µs for
the two small scattered and banded updates. All compared output bytes,
damage cells and wake deltas agreed. Hestvik still redrew all rows.
These results depend on spatial separation within consecutive shapes.
A cluster spanning the camera can prevent skipping the entire run.

The paired boxes consume 32 bytes per complete run. The whole and
padded files now retain 438,112 bytes, the regional cut 73,952 bytes
and each 20,000-shape control 663,656 bytes. The last unmatched
32-shape block no longer needs a box. The loader still charges the
full index before admitting the scene.

With `PP_BENCH_CROP=1` the benchmark also alternates 40 timed opens
after six warmups per library. This times `pp_panorama_open` on raw
bytes, excluding decompression, I/O and close. After the builds finished,
two runs pinned to CPU 3 with opposite library orders gave the following
median thread CPU times in µs. The extra partition work is paid at open.

| Input | Earlier → paired | Reversed order, earlier → paired |
|---|---:|---:|
| Scattered | 708.25 → 766.80 | 708.76 → 760.23 |
| Two bands | 699.35 → 763.82 | 694.36 → 754.37 |
| Hestvik | 448.40 → 479.53 | 453.81 → 481.12 |

The conformance cases include individual visible shapes in either box,
a shape spanning the split, coincident centres and reflected views.
A local mutation that skipped on either miss instead of both failed
the sample-zero check. It reported 4,027,840 writes against 4,141,360
in the reference. The installed package checks also compare the
scattered and banded controls on x86-64 and emulated ARM64.

### Reusing polygon crossings

Native PN01 and its regional views batch the visible rows of a polygon
in Blood. Source rows advance in ascending order even for reflections.
The active edge list changes when a vertex is reached or skipped. Each
distinct source row still needs sorted intersections because edges can
cross between vertices. Repeated source rows reuse their intersections.
Clipping, row origin, gradient, opaque coverage and paint stay local to
each destination row. The additional scratch array holds 64 byte-sized
edge indices for the duration of one call. No renderer or scene owns it.

A single-row polygon takes the original scan path. In the initial
implementation, fully active contours walked the vertices directly. These two cases
limit the benefit of filtering. The existing per-row edge charge still
applies for admission and scheduling. There is no file or ABI change.

Local Linux x86-64 medians for Hestvik, all clocks advancing, against
`8d76726`. Each pair alternated call order, discarded five updates and
compared 40 timed updates with `bench-panorama --both`. The two overview
runs swapped library positions. These are thread CPU times under load.
They exclude display and do not predict frame delivery or energy.

| Output | Earlier | Batched |
| --- | ---: | ---: |
| Water 137 × 55 | 200 µs | 169 µs |
| Water 512 × 280 | 1,165 µs | 902 µs |
| Overview 1280 × 535 | 10.12 / 10.41 ms | 8.10 / 8.23 ms |
| Overview 3440 × 1440 | 30.63 / 33.24 ms | 25.84 / 26.83 ms |

Run `node check-water.mjs out` in this directory to generate two stress
inputs. Use `PP_BENCH_CROP=1` with `out/comb.pn` or `out/chips.pn` and
the same two libraries. The 64-edge comb at 512 × 280 went from
649 / 651 to 776 / 717 µs. The 4,096 triangles went from 652 / 741
to 714 / 776 µs. Both regressed. Keep those cases alongside the
panorama when changing the crossing loop.

The conformance fixture covers a self-intersection, horizontal shelves,
degenerate edges, opaque bands and reflected gradients at four output
heights. Delaying edge membership until strictly after the vertex
failed at sample zero, byte 488.

### Carrying edge order between rows

Blood now inserts each fresh crossing into the processed prefix of the
active edge list, moving the edge ID with its x coordinate. The next
distinct row starts in the previous order. Crossing edges still swap,
and the next vertex height rebuilds membership. This uses the same
64 edge IDs and 64 coordinates. The native walk also remembers the
last animated ink by identity. The estimate pass reuses its change
flag and the draw pass reuses its base colour. Neither survives a
walk, so a held clock or a different view cannot inherit stale ink.

Median thread CPU for retained draws on Linux x86-64, compared with
`7b2acde`. The two columns of numbers in each cell are runs in opposite
library orders using the procedure above. Wake queries are separate.

| Workload | Previous | With edge order and ink reuse |
| --- | ---: | ---: |
| 64 active edges, 512 × 280 | 582 / 593 µs | 372 / 412 µs |
| 4,096 triangles, 512 × 280 | 556 / 500 µs | 380 / 354 µs |
| Hestvik water, 512 × 280 | 832 / 748 µs | 754 / 749 µs |
| Hestvik overview, 3440 × 1440 | 21.40 / 21.35 ms | 21.29 / 21.40 ms |

Both stress cases also beat the pre-batching `8d76726` library in a
separate paired run. The ordinary overview showed no clear difference.
The new tests reverse polygon winding and alternate inks whose shared
clock produces different rounded changes. Deliberately losing an edge
ID during an insertion produced a mismatch at sample zero, byte 16.

### Blood scanline rendering

The private native `pn_scan` entry point takes one destination row,
the projected world origin, up to two clip strips and the active inks.
Blood computes polygon crossings, samples columns at pixel centres,
clips and paints in one call. C supplies the two endpoints for rectangles
and ellipses, plus the same fixed 64-edge scratch array as before.
The work estimator, event clock, wire representation, Wasm build and
public ABI are unchanged. GNU size reported 404,977 text bytes for the
local x86-64 shared library, up 1,224 from `2e69282`.

On 3,500 consecutive 512 × 280 water updates at `2e69282`, a local
Linux CPU sampling run attributed 123 of 375 in-library samples to
paint, 58 to polygon intersections and 30 to column mapping. This
motivated keeping the operations together. Sampling is approximate.

The blend computes red and blue in parallel, separated by 16 bits.
Each weighted sum is at most 65,025. Adding 128 and then its high byte
gives at most 65,407, so the low lane cannot carry into the high lane.
Shifting each result right by eight gives the same rounding as adding
127 and dividing by 255. Green still uses that division directly.
On Linux, `check.sh` exposes the private symbol in a temporary archive
and [compares](check-mix.c) the compiled routine with scalar arithmetic
for all 16,777,216 source, destination and opacity triples in each
channel. Setting `PP_BAD_MIX=1` injected a one-bit error and failed
the comparison. The [ordered alpha tests](#consecutive-translucent-rectangles)
cover two consecutive blends through the public player.

For playback, use the [crop benchmark](#skipping-off-camera-geometry)
with the earlier shared library from `2e69282` and `whole.pn`. Run
`--both`, `--both boat` and `--both tide`, then repeat with
`PP_BENCH_CROP` unset for the full panorama. Each pair below gives
median thread CPU milliseconds for 40 retained updates in both library
orders on Linux x86-64, pinned to CPU 3.

| Output and clocks | Earlier | Blood scanline |
|---|---:|---:|
| 512 × 280 water, all | 1.097 / 1.351 | 0.914 / 1.140 |
| 512 × 280 water, boat | 0.882 / 1.379 | 0.723 / 1.167 |
| 512 × 280 water, tide | 1.125 / 1.093 | 0.935 / 0.911 |
| 3440 × 1440, all | 30.24 / 30.84 | 24.02 / 24.48 |
| 3440 × 1440, boat | 13.86 / 14.74 | 11.44 / 12.50 |
| 3440 × 1440, tide | 17.49 / 16.54 | 14.62 / 13.05 |

Both orders matched RGBA and damage cells at every sample. The crop
also matched wake deadlines. These measure the combined changes.
The packed blend alone had mixed results on small crops. Concurrent
builds affected timing. Median wall time for the new all-clock ultrawide
draw was 89.54 / 98.78 ms. These runs cannot establish sustained
presentation cadence or device energy consumption.

### Reusing projected rows

The renderer keeps the most recent direct and reflected intervals ahead
of the strip pixels. The key contains the camera rectangle, output
dimensions and one exact step per clock. Its 24 to 152 bytes count
against the existing 1 MiB scratch budget. No new public state or wire
data is needed. A new allocation starts with a zero width and cannot
hit the cache.

A group can reuse its intervals when its translation clock still has
the same step on the same grid. Ink changes still affect paint and
damage. Reflected intervals already include the full horizontal reach
of the tide. A moving group can reuse its earlier interval for erasure
only if the stored step agrees with the caller's previous state. This
distinction matters when two outputs alternate on one renderer.
Preflight recomputes costs and opaque coverage. Even a rejected work
budget leaves the key paired with the intervals just computed.

For a fresh projection, Blood's `pn_column` inverts the pixel centre
mapping on either axis. A reflected row reads source coordinate
`2 * waterline - 1 - y`. Its lower bound counts direct rows at or
above the numerical threshold `2 * waterline - edge`, clipped to the
water. Preflight and wake planning need only the extreme sampled rows.
Only composition computes the ripple at each row.

[Forward sampling](check-projection.c) enumerates 54,739 views over
a four-million-unit world and checks writes and edges against direct
row counts. `PP_BAD_PROJECTION=1` shifts the reflected source by one
and failed at output height one. A local build ignoring translation
clock changes failed the retained pixel comparison in the alternating
camera and hold cases. These also exercise reversed seeks, waterline
ties and equal-area resizes.

Using the [crop benchmark](#skipping-off-camera-geometry) with
`c21e34e` and both library orders gave the following median thread
CPU times in µs. Each column shows earlier → current for one order.
The all-clock 512 × 280 view saved wake CPU consistently. Small-view
scheduling and update costs varied. The old and new libraries matched
on deadlines, all output bytes and changed cells.

| Water crop | Metric | Earlier loaded first | Current loaded first |
|---|---|---:|---:|
| 137 × 55 | Wake | 29.01 → 31.19 | 28.41 → 29.61 |
| 137 × 55 | Update | 237.27 → 216.64 | 227.18 → 218.89 |
| 512 × 280 | Wake | 64.60 → 40.93 | 63.26 → 34.33 |
| 512 × 280 | Update | 1,381.60 → 1,205.15 | 1,218.50 → 1,198.98 |
| 512 × 280, boat alone | Update | 997.68 → 1,050.24 | 977.33 → 962.92 |
| 512 × 280, tide alone | Update | 1,461.79 → 1,294.12 | 1,186.60 → 1,222.72 |

One 3440 × 1440 run gave 32.33 → 31.14 ms with all clocks, 14.23 →
14.23 ms with the boat and 17.80 → 17.18 ms with the tide. Concurrent
builds pushed median all-clock wall time above 290 ms in both versions.
This is evidence about work on one Linux x86-64 host under load.
It cannot establish a frame rate or a general draw speed improvement.

For a cold projection on every update, set `PP_BENCH_PAN=1` and
run the same `--both` benchmark. It moves the camera 157 units across
and 50 down per sample, crossing the waterline and returning. With
the builds finished, 512 × 280 wake CPU fell from 50.32 to 28.89 µs
and 50.12 to 28.74 µs in opposite orders. Update CPU changed from
925 to 912 µs and 901 to 895 µs. The 137 × 55 wake results were
28.63 to 24.21 µs and 29.01 to 24.51 µs. The moving-camera wake gain
comes from the inverse projection and avoiding ripple work during
planning. The interval cache is used only for patch composition.

### What the destination costs

After `sdk/native/build.sh`, run `sdk/native/bench-gallery.sh` on Linux.
Each case starts a fresh process with one preloaded file and a live
view. Draw seeks in that view. Stage opens into a second slot before
clearing the first. Replace reopens the same bytes in the original slot.
Timings exclude file reads, display and the full-buffer checksum.
The script compares the sequence checksums across representations and
modes at each size.

### Reusing a destination

For an exclusive slot the planner counts the existing destination
once. It keeps both scenes and renderers charged through the first
draw. When the selected pixel count matches, a new stride can use the
same block. The test switches 137 × 55 to 55 × 137 and back. A different
area requires a new block. Indexed strip rendering also uses a separate
block because the next strip can fail after earlier rows were written.
A 512 × 280 indexed test checks single-pass refusal and two-pass recovery
against an ordinary renderer.

Layered evaluation resolves events in private storage before the final
transfer. Single-pass indexed evaluation likewise completes in scratch.
Panorama checks work before clearing the target. Preserve these ordering
guarantees when changing the renderers. Any new path with fallible work
after the first output write needs separate staging.

At 3440 × 1440 the world-to-cut test first fails to open a second slot
under a 24 MiB gallery limit. A move one column outside coverage leaves
every previous byte intact. Reusing the slot at full size then succeeds
with a peak of 20,328,688 requested bytes, including 4,496 bytes for
the two spatial indexes. Before paged storage the peak was 21,767,204.

### Switch measurements with a shared destination

One local Linux x86-64 run at `b2878f3` used five warmups and 40 timed actions per
process. The 512 × 280 camera covers 10,240 × 5,600 units. The
3440 × 1440 camera covers 10,148 × 4,248 from the same origin. Whole
is a gzip world in PP01, cut is the regional PV01 package and raw is
the uncompressed PN01 world. The pixels agreed across all three modes
and all three files at each size.

| Output | File | Stage / replace median ms | Stage / replace peak requested bytes | Stage / replace peak RSS KiB |
|---|---|---:|---:|---:|
| 512 × 280 | Whole | 2.30 / 2.39 | 4,160,496 / 3,947,095 | 7,920 / 6,784 |
| 512 × 280 | Cut | 1.12 / 1.11 | 2,038,952 / 1,465,472 | 4,608 / 4,292 |
| 512 × 280 | Raw | 1.64 / 1.57 | 4,160,496 / 3,587,016 | 6,012 / 5,640 |
| 3440 × 1440 | Whole | 12.41 / 12.42 | 42,642,416 / 23,188,055 | 64,120 / 25,440 |
| 3440 × 1440 | Cut | 11.95 / 11.08 | 40,520,872 / 20,706,432 | 42,340 / 22,744 |
| 3440 × 1440 | Raw | 12.06 / 11.36 | 42,642,416 / 22,827,976 | 44,740 / 24,408 |

The ultrawide whole-world median barely changed. Reuse saved 19,454,361
requested bytes there, slightly less than a full output because the
expanded document remained live during parsing. The process peak also
depends on allocator policy. Repeating with
`MALLOC_MMAP_THRESHOLD_=131072 sdk/native/bench-gallery.sh` gave the
same requested peaks. For the ultrawide whole file, stage and replace
peaked at 42,708 and 23,768 KiB RSS, with medians of 19.03 and 12.44 ms.
That setting was a diagnostic variation. The SDK leaves allocator
configuration to the host.

These timings exclude presentation. The fixed-threshold cut reached
58.44 ms p95 on replacement. In a separate run concurrent with builds,
the staged ultrawide world reached an 81.20 ms median. Neither the
median nor the memory bound guarantees frame delivery on a busy host.

## Resident pipe transfers

The [delta stream](USING.md#keep-the-last-frame-in-the-host) reuses the
Blood indexed update and layered patch paths. Use it when the host can
keep the previous surface and the view stays relatively still. For a tour
with frequent output changes, ordinary streaming is simpler and can be
faster. Each response still includes the current events.

From the repository root with a local [camera kit](../corpus/) and
extracted portable reader, run

```sh
python3 -B sdk/corpus/delta.py --bench sdk/native/out/phasepaint-cameras-v2.zip /path/to/bin/phasepaint-render
```

One x86-64 Linux run with the packaged musl reader gave these results for
the QFP2 long-form lighthouse. MB are decimal bytes through stdout including
headers. Timings are wall time from writing the request through reading
the full reply and applying any patches in Python. They exclude the first
reply and digest verification. Peak RSS is the reader's Linux VmHWM alone.

| Camera | Replies | Mode | MB | Median ms | p95 ms | Peak KiB |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| Fixed ultrawide | 50 | full | 990.72 | 6.937 | 20.222 | 39848 |
| Fixed ultrawide | 50 | delta | 103.50 | 0.127 | 13.917 | 40148 |
| Moving and resizing | 220 | full | 209.26 | 0.072 | 6.124 | 39864 |
| Moving and resizing | 220 | delta | 208.99 | 0.080 | 18.804 | 39872 |

The fixed view magnifies an 81 × 39 source region to 3440 × 1440.
Samples 0 through 47 are followed by two returns to zero. Four replies
were full, 13 carried rectangles and 33 carried no pixels. The two other
fixed crops were visually still over these samples. The moving run
repeats the 42 camera cases plus two returns five times. Small outputs
dominate its median. Every resize needs a complete replacement and the
Python delta receiver copies full replacements into mutable storage.
The ordinary receiver can retain immutable bytes. The fixed run compares
each reconstruction against full reader output. The moving run uses the
kit's whole-plate reference digests. Both modes ran sequentially with
other work on the host. Tail latency is sensitive to scheduling. These
are local pipe costs and exclude display, energy and network delivery.

### Compact indexed pipes

Use the [compact archive](../corpus/#compact-indexed-playback) and the
packaged reader to reproduce a 501 × 213 output with 48 samples, then
two returns to zero. The first run supplies every frame digest.

```sh
python3 -B sdk/corpus/delta.py --compact "$kit" /path/to/bin/phasepaint-render
```

The fixed view samples the whole displacement demo. The pan moves an
811 × 301 crop one pixel per sample. Compact playback allows 4,608 cells
and 24 passes. In one local x86-64 Linux run after compilation, using
the same measurement method as above, the six comparison runs matched all 300 reference
frame checks.

| Camera | Pipe | MB | Median ms | p95 ms | Peak KiB |
| --- | --- | ---: | ---: | ---: | ---: |
| Fixed | Default full | 21.34 | 0.496 | 0.649 | 11328 |
| Fixed | Default delta | 20.92 | 0.605 | 0.801 | 11336 |
| Fixed | Compact full | 21.34 | 0.931 | 1.220 | 10424 |
| Fixed | Compact delta | 9.60 | 0.999 | 1.374 | 10296 |
| Pan | Default full | 21.34 | 0.897 | 1.263 | 11328 |
| Pan | Default delta | 20.92 | 1.013 | 1.269 | 11336 |
| Pan | Compact full | 21.34 | 0.944 | 1.192 | 10424 |
| Pan | Compact delta | 20.81 | 1.259 | 1.601 | 10424 |

Explicit grid limits select exact cell comparison for deltas. Both
compact delta runs produced one full frame, 48 patches and one empty
reply. Most of the pan changed on each step. For that workload prefer
full replies unless transfer size dominates. A separate local build
during compilation saw p95 above 80 ms, so the timings do not guarantee
frame pacing under load.

### Panorama updates through the same pipe

PN01 now supports `pp_patch_view`, `pp_patch_sequence` and
`--stream-delta`. A reset draws directly into the caller's packed surface
and marks every 8 × 8 cell. Subsequent requests preflight the complete
view and record the visible row interval of each shape for this request.
One 32-bit word per shape and one per reflected shape share the 262,144
word scratch area with the strip pixels and a projection key. Each word stores a half-open
interval of two 16-bit row indices. Zero means empty. The last strip may
be short. Earlier strips end at cell boundaries. Projection uses the full
viewport, including the reversed row order for reflections. The Blood
`program_delta` kernel compares final colours after all passes.

The renderer retains at most 1 MiB for intervals and strip pixels per
view, allocated on demand. The host still supplies the retained output and damage cells.
The usual scene and output limits apply. The spatial work estimate counts
drawing writes and edges. A patch also compares every output pixel and
visits the interval table once per strip. At most 40,000 words are
reserved for intervals and at most 38 for the key. At 3440 × 1440
this leaves at least 64 aligned rows per strip, or at most 23 strips.
Each strip projects its own row coordinates. Use the existing wake
query to avoid unnecessary renders.
Hidden-clock masks remain unsupported for PN01.

Before interval reuse, the pipe benchmark above replayed 20 PN01 views at 1031 × 519,
1031 × 518 and 3440 × 1440 with camera motion, partial and held phases,
a maximum-time seek and a return. On the packaged x86-64 reader one
local run transferred 148,826,826 bytes in full mode and 56,651,597
bytes with delta replies. Four frames were complete, 15 were partial
and one repeated. The reconstructed frames matched full draws. Median
request time rose from 10.88 to 12.97 ms and reader peak RSS rose from
20,236 to 21,572 KiB. These mixed-size figures include Python host work
and concurrent compilation. They do not predict display cadence.

### Cost of panorama row searches

Build the earlier native library from `97d6920` and save a copy outside
the output directory. With the new SDK built, run from `sdk/native`

```sh
node --input-type=module -e "import {painting} from '../panorama/painting.mjs'; process.stdout.write(painting())" > out/bench.pn
clang -std=c11 -O2 -Wall -Wextra -Werror bench-panorama.c -ldl -o out/bench-panorama
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --patch
out/bench-panorama out/bench.pn out/libphasepaint.so ./earlier.so --patch
```

Use a path containing a slash for each shared object. The benchmark
alternates the build drawn first, warms up five times and measures 40
sample jumps of 1,597 per size. It compares all RGBA bytes and damage
cells outside the timed interval, including during warm-up. Setting
`PP_BENCH_BAD_CELL=1` flips a damage flag to exercise that check.

Median thread CPU milliseconds on the local x86-64 workstation follow.
Each pair gives the original and reversed library order. Both versions
include preflight and the Blood comparison. Neither includes pipe or
display work.

| Output | Earlier | Reuse intervals |
| --- | ---: | ---: |
| 1280 × 535 | 11.52 / 12.43 | 10.11 / 11.04 |
| 3440 × 1440 | 46.29 / 48.24 | 33.74 / 34.63 |

The fixture has 8,121 shapes including 4,633 in the reflected groups.
The measured reduction includes clipping projection to each strip and
omitting unused work counts while drawing. Concurrent builds and tests
affected wall time substantially. These timings do not establish a
display refresh rate or energy savings.

A separate full-draw control without `--patch` took 34.62 and 34.90 ms
of median thread CPU at 3440 × 1440 for the earlier and updated libraries.
The incremental improvement brings patch CPU close to full drawing in
this workload. It does not imply a comparable gain for full draws.
The native ceiling check also fills 20,000 shape and 20,000 reflection
intervals at the maximum output and rejects a 20,001st shape.

### Skipping unchanged panorama rows

[Retained panorama updates](USING.md#retain-a-panorama-in-a-native-application)
keep the previous clock steps per destination. With unchanged camera and
dimensions, preflight marks the previous and current vertical extent of
each translated shape. A shape with fixed geometry needs marking only
when its evaluated ink changes or its reflected rows can shift with the
tide. Old coverage is considered even when the new shape is offscreen.
The renderer skips untouched strips and trims their ends at 8-row
boundaries. It recomposes every layer in the remaining bands in order.
The Blood comparison still reports exact dirty cells after occlusion.

A seek depends on the two requests alone. No intermediate pose is
visited. Every request still goes through the full work bounds. The
native view uses a 16-bit paint order per row and the retained update
uses one byte per row for possible changes. The arrays have 1,440 entries
each on the stack. The 1 MiB heap scratch limit remains unchanged.

Use the same benchmark setup as above with the earlier library from
`7e701d5`. The updated library uses `pp_update_panorama` and the earlier
one uses `pp_patch_sequence`. Supply a single free clock to hold all
others at zero. The adjacent mode advances one sample per request.

```sh
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --retained boat
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --retained birds
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --retained
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --adjacent
```

Local x86-64 results at 3440 × 1440 across 40 measured draws after five
warmups. Times are median milliseconds of thread CPU. All pixels and
damage flags matched the earlier build.

| Free clocks | Sample step | Rows recomposed of 57,600 | Earlier | Retained |
| --- | ---: | ---: | ---: | ---: |
| Boat | 1,597 | 20,800 | 31.62 | 20.82 |
| Birds | 1,597 | 10,928 | 33.42 | 4.13 |
| All | 1,597 | 57,600 | 32.08 | 32.96 |
| All | 1 | 57,040 | 30.93 | 31.40 |

These single runs show a gain for isolated motion. With all clocks
advancing, lighting and water can affect most of the view and the
additional checks cost CPU. This is a conservative bound before
occlusion. It measures neither physical presentation nor energy.

### Opaque coverage and rounded tides

In the direct, reflection and foreground passes, preflight records the
last fully opaque rectangle spanning each screen row. A reflected
rectangle must cover the camera plus twice the ripple amplitude at each
edge. Drawing starts at that rectangle for the row, skipping the initial
clear and earlier shapes. An unchanged opaque cover also cancels earlier
damage. A one-column opening, a translucent wash or a nonrectangular
silhouette cannot cancel earlier damage under this rule.

A reflected horizontal gradient would need further checks. PN01 gradients
vary vertically. A rectangle spanning every possible horizontal sample
therefore has the same source colour across the row. For other shapes,
when only ripple displacement may matter, Blood compares the old and new
integer shifts at the sampled world row. It folds the surviving rows into
8-row damage bands. Changed geometry or tint takes precedence. The work
estimate continues to charge the full scene before pruning. This
optimization changes neither the serialized representation nor the
wake deadline.

For the comparison below use the benchmark setup above, saving a library
from `349191e` as `./earlier.so`. The `--both` option compares retained
updates in both libraries at consecutive samples. The third run adds a
synthetic opaque foreground panel over the water in a separate test file.

```sh
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --both
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --both tide
python3 - <<'PY'
from pathlib import Path
import json
a = json.loads(Path('out/bench.pn').read_bytes()[4:])
a[5].append([0x4288ff,0,0,0,255,-1,0])
a[8].append([-1,0,[0,0],[[len(a[5])-1,0,0,18360,68800,28800]]])
Path('out/bench-cover.pn').write_text('PN01'+json.dumps(a,separators=(',',':')))
PY
out/bench-panorama out/bench-cover.pn ./earlier.so out/libphasepaint.so --both tide
```

Local x86-64 results at 3440 × 1440. Each row covers 40 measured frames
after five warmups. CPU times are median milliseconds per request.
The two builds matched on every pixel and damage flag.

| Clock inputs | Earlier rows | Current rows | Earlier CPU | Current CPU |
| --- | ---: | ---: | ---: | ---: |
| All running | 57,040 | 57,040 | 33.54 | 33.70 |
| Tide only | 21,120 | 21,120 | 19.02 | 19.03 |
| Tide behind opaque panel | 21,120 | 0 | 19.20 | 0.82 |

The synthetic panel isolates fully hidden work. The original panorama
showed no meaningful speedup. Visible translucent water still depends
on the reflected scene. Tests cover adjacent opaque rectangles, alpha
254, an opening, ripple margins, a moving foreground and distinct samples
with equal rounded displacement. Set `PP_BAD_COVER=1` during the panorama
check to challenge the expected recomposed row count.

### Consecutive translucent rectangles

The native PN01 reader can draw two adjacent translucent rectangles
in one traversal of each destination row. They must have identical
coordinates in the same motion group. Each ink still uses its own
clock, vertical gradient and opacity. The Blood kernel rounds after
each blend and reuses the result across a run of equal underlying
colours. It stores only the final colour. Preflight still charges both
layers and checks their dependencies separately. The wire format,
public API and scratch limits stay the same.

The reference panorama contains one such pair, two washes over the
water covering 1,795,680 pixels at 3440 × 1440. Using the benchmark
above with `d5b3604` as the earlier library, run the two commands
below and repeat after swapping library arguments.

```sh
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --both
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --both tide
```

Median thread CPU milliseconds for 40 adjacent updates on x86-64.
The two numbers give the two library orders. Every pixel and damage
flag matched. These are local CPU timings with concurrent work on the
host. Display cadence and energy remain unmeasured by this benchmark.

| Output and clocks | Earlier | Paired |
| --- | ---: | ---: |
| 3440 × 1440, all | 33.55 / 34.46 | 32.27 / 32.91 |
| 3440 × 1440, tide | 19.78 / 19.72 | 18.20 / 18.35 |
| 1280 × 535, all | 10.78 / 10.66 | 10.55 / 10.72 |
| 1280 × 535, tide | 6.26 / 6.40 | 6.05 / 6.08 |

The smaller all-clock case showed no consistent improvement.
[Blend checks](check-blends.mjs) exercise every ordered alpha pair in
1…254 for two inks over three source colours. The independent arithmetic
uses two integer rounding steps per channel. From this directory use
`node check-blends.mjs out/mole` or pass a packaged reader command.
Set `PP_BAD_BLEND=1` to inject a channel error. The panorama suite also
compares moving gradients, clipped reflections, separate translation
groups and single-coordinate changes against the JavaScript reader.

### Retained horizontal strips

`pp_update_panorama` projects both the old and new horizontal bounds
of moving shapes to eight-column cells. Blood records interval starts
and ends and finds the largest uncovered gap. The composition pass can
then skip one interior gap of at least four cells as well as both margins.
A change to the mirror clock alone can affect only the edges of a
stationary rectangle, since its colour is constant along each row.
Both readers include the full ripple reach around each such edge.
Moving, recoloured and nonrectangular shapes keep conservative bounds.

The native reader still admits work at full cost. It adds a fixed
431-entry signed counter array (1,724 bytes) to the local damage record.
The existing 1 MiB heap scratch ceiling, external state, API and file
format are unchanged. Blood compares only the initialized strips against
the retained image and marks the exact 8 × 8 cells containing changed
pixels. A full-width band still uses the general delta path. The row
counter measures vertical coverage and can stay the same even when
most of each row is skipped.

Use the earlier library at `7b647ce` and the benchmark above. To create
the two synthetic inputs in an empty scratch directory, run the fixture
section of [check-strips.sh](check-strips.sh) there. The packaged Linux
suite uses the same inputs for x86-64 and emulated ARM64.

```sh
# From sdk/native, with the old library saved as earlier.so
src=$PWD
work=$(mktemp -d)
(cd "$work" && bash "$src/check-strips.sh" --fixtures)
for file in "$work/split.pn" "$work/wide.pn" out/bench.pn; do
    out/bench-panorama "$file" ./earlier.so out/libphasepaint.so --both
done
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --both boat
out/bench-panorama out/bench.pn ./earlier.so out/libphasepaint.so --both tide
```

Local x86-64 median thread CPU milliseconds at 3440 × 1440 across 40
adjacent draws after five warmups. The second number in each column
reverses library order. Every RGBA byte and damage flag agreed in both
orders at this size and at 1280 × 535.

| Active motion | Whole rows | Strips |
| --- | --- | --- |
| Two objects, background ends at viewport | 8.13 / 8.32 | 1.77 / 1.71 |
| Two objects, background extends past ripple reach | 7.60 / 7.83 | 1.69 / 1.74 |
| Panorama boat | 21.93 / 30.52 | 13.90 / 14.34 |
| Panorama tide | 17.82 / 20.03 | 18.01 / 20.12 |
| Panorama all clocks | 33.39 / 35.48 | 33.76 / 35.25 |

Concurrent builds and emulation caused substantial contention, particularly
in the second boat run. Full-width workloads show no convincing speedup.
These are computational costs only. Neither display timing nor power was
measured here.

## Browser archive interoperability

See [native ZIP playback](USING.md#play-a-browser-gallery-zip) for commands
and the borrowed byte spans in request.h. The Blood function `tg_archive`
bounds local and central records and checks common fields byte for byte.
The C adapter verifies names, CRCs, painting and recording identities
and opens each pair through the normal decoders before exposing an index.
This is the stored wall backup profile only.

From the repository root, `node sdk/check-gallery-archive.mjs` uses the
built reader and compares direct ZIP playback with unpacked files and
the standalone Python reader. On each of Linux x86-64 and QEMU AArch64
the mixed fixture exercised five formats at two instants and six stream
requests per member. Stream comparison includes actual payload bytes,
events and the next wake translated to elapsed gallery time. The fixture
includes a saturated position and an event turning on. The test also
compares the full advanced archive with the JavaScript and Python outputs.

The default native check builds and runs check-backup.c for capacity,
resource limits, malformed records and unchanged destinations on failure.
It uses five and 128 members. Run `sdk/native/check-arm64.sh --backup` to
target these checks under emulation. These are functional results only.
They do not measure physical ARM timing or power.

### Gallery opening cost

Run `sdk/native/bench-backup.sh` after building the Linux SDK. Supply a
second native build directory relative to `sdk/native` to compare against
it. Each row runs in a fresh process. The timer measures five calls to
`pp_backup_open` on an archive already in memory. It excludes file reads,
process startup and the first frame. The harness verifies keys, positions,
release of heap storage and constant allocation counts and peak requested
heap as more recordings reuse the same set of paintings.

Local Linux x86-64 medians against 8926cd7, using the same archive for
each pair. CPU times are per process. Other workstation activity made
elapsed time variable. These numbers describe validation and indexing.

| Fixture | Members | ZIP bytes | CPU ms before | CPU ms after | Allocation calls before → after | Peak extra heap bytes after |
|---|---:|---:|---:|---:|---:|---:|
| North Mole | 1 | 2,776 | 0.024 | 0.024 | 2 → 2 | 14,144 |
| North Mole | 128 | 339,148 | 5.616 | 0.267 | 256 → 2 | 14,144 |
| Different North Mole titles | 128 | 340,574 | 5.965 | 3.041 | 256 → 256 | 14,144 |
| Five formats | 5 | 1,032,828 | 28.046 | 25.716 | 74 → 74 | 15,485,132 |
| Five formats | 128 | 25,954,085 | 619.671 | 31.322 | 1,919 → 74 | 15,485,132 |
| Long-form QFP2 | 1 | 891,501 | 21.091 | 22.764 | 3 → 3 | 15,485,132 |
| Long-form QFP2 | 64 | 57,047,964 | 1,264.685 | 32.384 | 192 → 3 | 15,485,132 |

The title control changes metadata on the same underlying painting, so
each edition has distinct bytes. The mixed fixture cycles through PN01,
LFD1, LFB1, QFP2 and QFP1. Every recording has its own sample origin.
Blood validates the sorted TG01 once and finds each row by binary search.
The adapter verifies exact painting bytes before sharing a decoder and
checks each recording against that edition. It releases each scene before
opening the next. The single dense edition was slower in this run.

Peak extra heap was unchanged in these comparisons. It counts requested
SDK heap bytes using linker wrappers and excludes the ZIP, stack,
allocator overhead and allocations inside shared libraries. The 64-member
dense run still reached 73,676 KiB process high-water RSS from Linux
`/proc/self/status`. The archive contains 64 copies of the painting.
Measuring a transport that stores each painting once is the next step
for that case. These synthetic repetitions do not predict the savings
for a gallery of unrelated artwork.

### Shared painting transport

The optional [shared ZIP layout](../media/TK01.md#shared-painting-references)
lets many recordings borrow the same painting bytes. Blood validates
reference order, target type and expanded size. The native index points
directly into the original ZIP. The JavaScript wall still makes independent
copies during import, so the following memory figures apply to native code.

The same benchmark now reports a second row with the suffix `-ref` for
repeated paintings. In addition to validation time, it measures rewinding
and reading the file, validating, reopening the first member, drawing a
96 × 48 RGBA frame and releasing the renderer. The file is already open
and normally cached. No network, window, presentation or browser overhead
is included. Medians use five runs. The process high-water mark now
includes rendering. Local Linux x86-64 results follow.

| Recordings | ZIP bytes full → shared | Peak RSS KiB full → shared | First frame CPU ms full → shared | Elapsed ms full → shared |
|---|---:|---:|---:|---:|
| 5 North Mole | 13,352 → 4,412 | 2,784 → 2,844 | 0.063 → 0.073 | 0.064 → 0.074 |
| 5 lighthouse | 4,456,977 → 893,137 | 22,396 → 18,904 | 38.949 → 36.339 | 42.987 → 36.648 |
| 64 lighthouse | 57,047,964 → 917,484 | 73,788 → 18,924 | 53.704 → 37.755 | 60.549 → 41.530 |
| 128 across five formats | 25,954,085 → 1,083,719 | 43,312 → 19,052 | 35.632 → 27.389 | 91.812 → 33.055 |

Elapsed times fluctuate with workstation load. The small five-view case
used slightly more time and RSS in this run. Savings come from repeated
painting bytes. Every recording remains in the ZIP.
