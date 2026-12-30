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
```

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
