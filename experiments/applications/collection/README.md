# A collection you can reopen offline

Make a folder for another artist, or give a viewer just its self-contained
`index.html`. Double-click the HTML file in a current Chromium browser.
It uses the same compressed programs as the desktop player. No server, model,
network request, browser storage or install step is needed for viewing.

## Make the first edition

From the repository root with Node 24 and the [native Phasepaint Player](../../../blood-native/life/).
Once built, the executable can be reused offline by setting `PLAYER` to its path.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
tool=experiments/applications/collection/deliver.mjs
work=$(mktemp -d)
node "$tool" build "$work/first" 144 experiments/living/collection.living
node "$tool" verify "$work/first"
(cd "$work/first" && sha256sum --check SHA256SUMS)
echo "$work/first/index.html"
PP_PACK_DIR="$work/first/packs" "$PLAYER"
```

Choose a new folder for every edition. Copy the finished folder out of
temporary storage to keep it. The builder checks every member in a sibling
staging directory before renaming it into place. A failed export leaves the
previous edition usable. An interrupted process can leave a `.building-*`
directory. Discard that incomplete copy and rebuild from the source.

## Add a painting or revise one

Supply one or more v2 JSON scenes, verified v1 envelopes or collections of
v2 scenes, or JSON objects with `scene` and `drivers`. Start with
[Reed Light](../../living/scene.json). Use a unique lowercase slug for each
painting. The builder expands [default bindings](../../living/drivers.mjs)
into editable JSON, including a one-second turn for an unknown clock.
The stored source retains the scene and timing, with normalized formatting.

For example, revise the sway without changing the glow. The following uses
the shell variables above and keeps the first edition intact.

```sh
cp -R "$work/first/source" "$work/edit"
node --input-type=module - "$work/edit/reed-light.json" <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
const file = process.argv[2]
const painting = JSON.parse(readFileSync(file))
painting.drivers.find(d => d.id === 'sway').seconds = [160,351]
writeFileSync(file, JSON.stringify(painting,null,2))
JS
node "$tool" build "$work/second" 144 "$work/edit"/*.json
node "$tool" verify "$work/second"
cmp "$work/first/packs/north-mole.qfp.gz" "$work/second/packs/north-mole.qfp.gz"
```

To add another painting, include its path after the glob. For a scene editor
that reads bare v2 files, edit the `scene` member and put it back alongside
its drivers. Match each named clock exactly once. Use rational seconds per
turn and a fractional turn for the initial offset. The export accepts integer
rates from 1 to 1000 Hz. Higher rates can reveal short events, though the
display may still skip samples. See the [compiler limits](../../../blood-native/life/)
for coverage, masks, arithmetic and program budgets. Delivery accepts 1–8
paintings, at most 1 MiB per input and per normalized source, at most 32 MiB
gzip combined and 32 MiB decoded per painting. The native JSON subset also
applies to the original input, including duplicate-key and digest checks.
Legacy tick scenes and QFP packs stay with their existing readers.

## Try both targets

| Target | Preserved | Host behaviour |
| --- | --- | --- |
| Desktop SDL | LFB1 sample rate, authored crop, opaque RGBA8 and event membership | Left and Right switch, Space pauses, F3 shows statistics. Optional native journal. |
| Offline browser | Same program, exact unsigned 64-bit seeks and clock fractions | Select a palette or press Left or Right. Seek pauses. Step by one sample. Hidden tabs hold their last sample. Reduced motion starts paused. |
| Embed or game | Standalone HTML in a trusted frame, or the supplied reader and Wasm | A game can own the sample counter and poll `events(t)`. The viewer never journals. |

Open **Clock bindings & delivery** to inspect rational turns, event windows,
the selected output, pack sizes, load cost and hashes. Try North Mole at
sample 288 at 144 Hz. The passing light is active at 2/5 of a turn. Membership
is sampled over half-open spans. A host that needs every transition must
check intervening samples. Browser playback follows elapsed visible time
and can skip samples after a stall. Neither viewer promises real-time
presentation, HDR, live driver controls, audio or persistent resume.

Both catalogues sort by slug with `demo` first. A successful switch starts
at zero. The browser keeps the old canvas and clock running or paused while
checking the next pack. Only the latest request can replace it. If a pack
fails, retry with its exact `packs/<id>.qfp.gz` from a good copy. That repair
lasts for the open page. Replace damaged files from the verified edition
before reopening. For an unreadable HTML shell or runtime, reopen a known
good copy. The browser needs Web Crypto on local files, Wasm, gzip
DecompressionStream, async stream iteration, BigInt and Canvas 2D.

## Inspect and verify

`index.json` version 1 records the profile, host differences, scene versions,
dimensions, features, palette, event windows, ordered clock slots, source and
pack paths, lengths and SHA-256 digests. Each slot evaluates
`(initial + sample × step) mod modulus` using integers. Bind slots to the
decoded program digest. Check `index.sha256` for the index and `SHA256SUMS`
for the deliverables. These hashes detect damage. Only run HTML, code and
packs from trusted sources. Keep artwork permissions with the work. The
included licence notices cover the player code.

The standalone viewer contains the index without its self-reference, the
reader, Wasm and independently compressed packs. It checks metadata and
runtime digests, bounds decompression, verifies both pack digests and checks
the first frame before switching. It loads the whole HTML into memory and
decodes one candidate alongside the active painting. Frame sizes exclude
Wasm memory, compressed strings and browser overhead. No tile sharing or
cross-scene delta dependency is required.

For custom hosts, read the files named by the index, verify their sizes and
hashes, bound gzip expansion to the recorded decoded length and pass the
Wasm and decoded Uint8Arrays to `openProgram` from `program.mjs`.
Copy `draw(t)` if keeping a frame across calls. Its array is reused.

`verify` recompiles each normalized source in temporary storage and compares
the entire directory byte for byte, including the viewer and file inventory.
Use the same compiler, reader, Wasm and delivery code. A changed toolchain
can produce a different edition. For a transfer check without those tools
use the checksum command above. Each build compares the original and
normalized programs, native and Wasm cropped pixels at samples 0 and 1,
clock residues at both samples and event membership against the source
at samples 0, one second and 10¹².

## Reproduce the checks

With the repository's Playwright dependency, `PLAYER` and optionally
`CHROME` pointing to Chromium, run from the root.

```sh
node --test --test-isolation=none experiments/applications/collection/deliver.test.mjs
PP_PACK_DIR="$work/first/packs" time -f 'seconds=%e peak-KiB=%M' "$PLAYER" --switch-check 0 1
```

On 29 December 2026 the example built and verified on a Ryzen 7 7800X3D,
Node 24.22.2 and Phasepaint Blood 0.1.0. North Mole occupied 2,150 gzip
bytes and 6,260 decoded. Reed Light occupied 5,196 and 42,032 respectively.
The standalone viewer occupied 43,975 bytes. One headless native switch
check took 0.01 s and peaked at 24,268 KiB process RSS. One offline
Chromium 159 opening measured 22.5 ms from selecting North Mole through
first frame verification, excluding page startup and display presentation.
These are single observations on two small fixtures.

The tests exercise duplicate fields and ids, truncation, stale digests,
missing drivers, oversize input, a revised binding, native rollback and
offline browser recovery including a wrong repair file, racing selections,
a 64-bit seek, a narrow viewport and reopening. The native frame probe
requires the literal name `demo`, so the builder uses a temporary copy
outside the final pack catalogue.

## Keep a separate artist backup

A gallery can be small because it leaves working relationships out of the viewer.
Keep those in a private archive alongside a copy of the exact scene sources
and drivers. From the repository root with `PLAYER` set, supply the directory
of a verified edition, a fresh archive path and optionally the original rig
projects and phase takes used with those revisions.

```sh
tool=experiments/applications/collection/archive.mjs
node "$tool" save "$work/first" "$work/studio.ppa"
node "$tool" restore "$work/studio.ppa" "$work/recovered"
```

Append any matching rig and take JSON filenames to the save command. The
restored `work/` folder holds editable inputs, named by scene. Open a rig
in the joint editor to keep the attachment links. The `edition/` folder
contains the rebuilt gallery. Keep the original compiler and project
revision available. Restore checks the rebuilt catalogue against the
archived digest before placing anything at the requested destination.

The original PPA1 archive contains sources, bindings, rigs and takes.
It remains the default without map options. Use trusted backups.
The checksums detect damage. Archives are unencrypted and may contain
private source imagery. Limits are eight scenes, 64 edit files, 8 MiB per
edit, 24 MiB combined edits and 32 MiB decoded archive.

If a changed viewer or compiler prevents an exact rebuild, use
`node "$tool" recover-work "$work/studio.ppa" "$work/sources"`.
This checks the archive and revision links, then recovers just the editable
files under `sources/work/` without requiring a player or recreating a viewer.


### Keep editable maps, camera backing and a directed shot

Add `--maps DIRECTORY` to include one [Map room](../../../studio/maps/)
project in a PPA2 archive. Use a compiler directory or an extracted
project ZIP. For a layered stage include its whole working directory as
the map project. Optionally pair it with the matching [live camera
export](../../../studio/spatial/) and a shot saved by that viewer.
Use the studio Python dependencies for saving and full restore.

```sh
tool=experiments/applications/collection/archive.mjs
export PY=python3
node "$tool" save "$work/edition" "$work/private.ppa" \
  --maps "$work/dusk/stage" --camera "$work/camera" --shot "$work/shot.json"
node "$tool" restore "$work/private.ppa" "$work/reopened"
node experiments/applications/collection/check-recovery.mjs "$work/reopened"
```

Open `reopened/camera/index.html` offline and choose **Direct a shot →
Open shot**. Select `reopened/work/camera/shot.json`. To revise the masks or
hidden surfaces, open `reopened/work/maps` in Map room or the spatial editor.
The check uses Playwright, Chromium and PLAYER to compare the saved view,
the wrap and a distant seek against native Blood.

Only declared inputs travel. These include the base painting, map planes,
editor recipe, source reference and binary corrections when present,
plus surface textures, geometry and painted backing. A compiler directory
without editor metadata cannot recover earlier editing history. Keep
original sequence frames, unused artwork, unimported rear plates and
alternate takes separately. The camera report binds the stage files and
the shot binds its camera profile. The backup stores neither executable
HTML nor a second copy of the camera pack. Full restore rebuilds both
and checks every rendered pose digest and the pack and viewer identities
before making the destination visible.

Use `recover-work` for source-only recovery with Node alone. It verifies
archive, asset and shot integrity without invoking Python or Blood. It
does not rebuild or render. The original report remains in
`work/camera/camera.json`. The PPA2 map budget is 64 files of up to
16 MiB each, 40 MiB combined before base64 encoding, one camera and one
128 KiB shot. The decoded archive limit is 96 MiB. Keep each destination
fresh. Use the same tool versions for byte-identical full restore.

Run `node --test --test-isolation=none experiments/applications/collection/*.test.mjs`
with PY, PLAYER and CHROME set for the recovery and damaged input tests.
