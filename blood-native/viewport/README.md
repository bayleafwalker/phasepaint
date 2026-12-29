# Panning with retained Blood pixels

[viewport.blood](viewport.blood) stages a moving rectangle of the native
player's final RGBA plate in a circular buffer. Camera motion can expose
a few thousand pixels while half a million stay in place. The viewport
costs one RGBA rectangle and seven u64 words. This standalone runner
uses the actual pack loader, draw loop and damage masks. The desktop
executable and its SDL upload policy remain unchanged.

## Run

From the repository root use Blood 0.0.25 with the same compiler, headers
and link libraries as the [desktop](../README.md). A Nix development
shell for the Blood derivation supplies the toolchain. The build script
works on a temporary copy with a different entry point.

```sh
out=$(mktemp -d)
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
nix develop .#blood -c bash blood-native/viewport/build.sh "$out/viewport"
python3 -B assurance/viewport/check.py "$out/viewport" --player "$PLAYER" --bench
```

With the toolchain already on PATH and BLOOD_CC set, invoke
`bash blood-native/viewport/build.sh "$out/viewport"` directly.
See [paired measurements](../../assurance/viewport/) for costs and
negative controls.

## Read the circular surface

Set PP_PACK_DIR to the directory containing demo.qfp.gz. Run
`viewport demo WIDTH HEIGHT COUNT ring` with exactly COUNT input records
followed by EOF. One little-endian record is a u64 sample below 2⁵³ and
two u32 coordinates for the top left. The complete plan is checked
before drawing. The count range is 1–65,536. The rectangle must fit
the authored plate at every step. Repeats and jumps are allowed.

Each output record begins with three little-endian u32 values giving
horizontal origin, vertical origin and updated pixel count, followed
by WIDTH × HEIGHT pixels in RGBA order. These are physical buffer rows.
A local viewport coordinate (i,j) reads column `(originX+i)%width`
and row `(originY+j)%height`. [The verifier](../../assurance/viewport/check.py)
reconstructs the exact view from these bytes. Ring mode skips the
reference crop. The diagnostic stream still writes the complete buffer
to stdout. Pipe throughput is separate from retained rendering.

`bench` checks the same camera plan against ordinary full crops and emits
per-sample statistics on stderr, in order of scene draw ns, full crop ns,
retained crop ns and retained pixel writes. `check` also emits the linear
reference crops. `stale` drops damage and `inject` flips a channel on the
second sample for negative testing.

## Integration contract

1. Allocate a distinct buffer of width × height pixels and a zeroed
   seven-word state. Keep them together across updates. Reset state[6]
   after destination loss, a pack switch, a skipped update with no
   cumulative damage, or failure of a subsequent host transfer.
2. Call `draw_from` using the previous **presented** sample. Pass its final
   plate and the ACTIVE slice of BANDS masks to `view_update`. If only
   the camera changed, use zero masks. Never discard changes to a
   palette, reflection, sprite footprint or foreground layer just
   because time held. Bounds in the helper refer to the full 1720 × 720
   allocation. The host checks smaller authored crops.
3. `view_update` returns the number of pixel writes or SIZE+1 for invalid
   arguments. For state s, the display origin is
   `((x+w-s[2])%w,(y+h-s[3])%h)`. A zero-write hold needs no transfer.
   Use wrapped texture coordinates or up to four nearest-neighbour
   rectangles for display. A host that needs linear pixels must account
   for unwrapping. Uploading the entire circular surface each time
   forfeits any transfer saving.
4. To wire a retained GPU texture, collect the physical subrectangles
   touched by `view_rect`, split at the two seams, and coalesce according
   to measured submission costs. A dense redraw resets both origins and
   needs a full transfer. This runner measures CPU staging only. Use
   direct texture cropping when the complete plate is already resident.

The retained region is the intersection of old and new world rectangles.
The top and bottom strips cover the exposed rows. Left and right strips
exclude those rows. Runs of set 32 × 24 damage tiles are clipped to the
intersection, so corners and newly exposed pixels are copied once.
Unchanged world pixels stay at the same physical address until the
anchor resets. A fresh or resized buffer, large jump, or estimate of at
least half the viewport needing updates takes the ordinary linear path.
The estimate can overcount partially clipped tiles. This affects the path
choice only. Full-scene drawing, paging of larger source art and hardware
presentation remain separate costs.

## Stream physical texture updates

The runner also accepts `delta` in place of `ring`. Pass the same
plan on stdin. The little-endian stream contains four u32 values per
frame (zero-based sequence, origin column, origin row, rectangle count)
then that many rectangles. Each is four u32 values (physical left, top,
width, height) followed by its tightly packed RGBA8 rows. The first
packet populates the entire surface. A held frame takes 16 bytes.
This stream describes one local surface at the agreed dimensions.
Restart with a full packet after losing the device or a frame.

A Blood caller can allocate 8 + 4 × capacity state words to request the
rectangle list. Capacity must be positive. Word 7 holds the count.
Splitting at both seams keeps each transfer contiguous within a row.
The last 32 rectangles are candidates for exact horizontal or vertical
joins. A full ring refresh replaces an overflowing list. The original
seven-word state avoids this bookkeeping. The CLI allows 512 rectangles.
Use `short` to force a one-rectangle budget during testing.

[texture.mjs](texture.mjs) accepts a complete Uint8Array packet at a
time. Supply a dedicated WebGL2 context at the viewport dimensions with
premultipliedAlpha disabled. Keep texture unit zero active. The reader
checks the entire layout before upload and rejects gaps, overlap, trailing
data, impossible dimensions and partial initialization. Call close on
disposal. After an error recreate the viewport and start a fresh stream.
The local stream assumes trusted pixel data and reliable byte delivery.
For persistent files use a painting pack with its revision and checksums.

[Hardware measurements and reproduction](../../assurance/viewport/UPLOAD.md)

For hosts with high per-call overhead, `join` and `wide` produce the
same packet format as `delta` with bounded extra coverage. They change
only the upload list. The [paired measurements](../../assurance/viewport/UPLOAD.md#when-is-copying-extra-paint-worthwhile)
show why both remain optional. The runner is a separate build, so this
policy adds no work to the standard player.
