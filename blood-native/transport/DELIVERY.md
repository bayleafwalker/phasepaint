# Versioned delivery

Publish one immutable directory per edition. Give the reader an edition
URL and a trusted SHA-256 pin. A returning reader checks its cache,
chooses a matching [revision](REVISIONS.md) if available, and downloads
the whole pack when it cannot reconstruct it. Blood indexes the result
and draws sample zero before the host stores it. The prior edition keeps
its own identity and can be reopened.

## Build a static publication

From the repository root set `old` and `new` to existing gzip packs.
The commands use Python's standard library. The output is local until
you explicitly serve the directory.

```sh
out=$(mktemp -d)
old_pin=$(python3 -B blood-native/transport/delivery.py publish "$out/site" old "$old")
new_pin=$(python3 -B blood-native/transport/delivery.py publish "$out/site" new "$new" --base "$old")
printf '%s\n' "$old_pin" "$new_pin"
python3 -m http.server 8757 --bind 127.0.0.1 --directory "$out/site"
```

Each directory contains `edition.json`, `demo.qfp.gz` and any smaller
direct patches. Keep the files byte-exact. In particular, serve the
pack as a binary file without a gzip Content-Encoding. The pack itself
is a gzip member. Repeat `--base` for up to eight supported previous
versions. New directories only, lower-case ASCII version names of 1–63
letters, digits, underscores or hyphens starting with a letter or digit.
The publisher writes the manifest last. If interrupted, choose a fresh
version name.

Pin the exact manifest from a trusted source, such as a trusted host
configuration. Its schema `Life1` binds a version to byte lengths and
SHA-256 digests of the full gzip and inflated transport and lists each
patch's digest, length and two base digests. Patch filenames derive only
from validated hashes. No manifest field supplies arbitrary URLs.
Verification does not establish authorship or freshness. The host chooses
which pin to load and when to offer a rollback. A patched edition needs
the same access restrictions as its complete pack.

## Install for desktop Blood

Pass the corresponding pins and a writable cache directory in another
shell. Use HTTPS for a remote origin. HTTP is allowed on loopback.
The installer needs the native Blood player on PATH or in PLAYER.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
cache=$(mktemp -d)
python3 -B blood-native/transport/delivery.py install \
  http://127.0.0.1:8757/old/edition.json "$old_pin" "$cache"
python3 -B blood-native/transport/delivery.py install \
  http://127.0.0.1:8757/new/edition.json "$new_pin" "$cache"
```

The JSON receipt includes `path`. Set `PP_PACK_DIR` to its parent and
run `"$PLAYER" demo`. The installer retains full verified gzips under
`packs/<gzip digest>/demo.qfp.gz`, so normal playback needs no delivery
code. Each install validates with a headless native `--sample-stream`
draw in an isolated directory before replacing an invalid entry or
adding a new one. File replacement is atomic. Keep the last working
path until the new command succeeds. If the local zlib cannot reproduce
a patch's exact target gzip the installer fetches the complete gzip.

## Open in a browser

Serve the modules with the same relative paths as the repository and
the edition under the same secure origin. Use a current browser with
Web Cryptography, DecompressionStream and AbortSignal.timeout. No service
worker or package runtime is required. The application supplies the
trusted Life Wasm bytes and expected pin.

```js
import {loadEdition} from './blood-native/transport/delivery.mjs'

let active
async function select(wasm, versionURL, pin, signal) {
  const next = await loadEdition(wasm, versionURL, pin, {signal})
  signal?.throwIfAborted()
  active = next
  return next.program.draw(0)
}
```

Abort earlier selections when racing a new choice. A rejected selection
leaves the previous program in place. The returned object includes
`program`, `version`, `mode` (cache, patch, full), `fallback` (a patch
attempt failed), `persistent` (cache operations available), `bytes` and
`requests`. With storage denied, playback can still use a verified full
download. The Cache Storage namespace `phasepaint-life1` stores verified
inflated bytes before LFD1 expansion and pinned manifests. Programs with
different gzip wrappers over identical transport bytes can share a web
cache entry. Desktop caches use exact gzip identities.

Both readers use at most one patch attempt, starting with the smallest
whose base verifies. They check the result against the manifest and
recover from a bad patch with one full request. A corrupt manifest,
invalid program or failed full download rejects the install. Downloads
have 15-second I/O timeouts. Manifest, wire and inflated program limits
are 16 KiB, 32 MiB plus 64 KiB, and 32 MiB respectively. Neither reader
prunes old editions. Hosts need a retention budget. Browser quota and
eviction may require a new download. A zero-byte hit concerns edition
files alone. Offline use still needs the host application and player.

## Loopback measurements

The [HTTP request logs](delivery.json) cover one Last Ferry colour edit
and the actual editable and sunlight River hours packs. Both native and
headless Chromium 159 readers issued matching requests. The harness
counted response bodies independently at the loopback server and checked
successful reader receipts. Counts include manifest bytes. They exclude
headers, TLS, redirects (rejected), failure response pages, JS, Wasm and
the application. A 404 in these tests has an empty body.

| Operation | Last Ferry bytes | River hours bytes |
| --- | ---: | ---: |
| Cold install of prior edition | 4,885 | 888,510 |
| Upgrade using prior edition | 632 | 22,853 |
| Install new with no usable base | 5,126 | 888,802 |
| Repeat either edition or roll back | 0 | 0 |
| Repair corrupt new cache from prior | 149 | 22,364 |
| Missing patch, recover in full | 5,126 | 888,802 |
| Damaged patch, recover in full | 5,275 | 911,166 |

The River upgrade used a 489-byte manifest and a 22,364-byte patch.
Compared with the complete new install this saved 97.43% or about
693 ms at 10 Mbps before local processing. When both patch and full
download were damaged, both readers rejected the upgrade and reopened
the older edition with no transfer. An unrelated or corrupt base
triggered a full download without requesting a patch. A correctly
pinned program with zero width still failed Blood validation. The tests
also exercise an oversized descriptor and a corrupted manifest.

### Reproduce

Run from the root with Python, Node, Playwright, CHROME and PLAYER.
The test starts an ephemeral IPv4 loopback server and a fresh Chromium
profile. The fixture and caches live in a temporary directory. The first
command uses the repository control. The second takes two locally owned
editions that produce a smaller patch. The recorded pair came from the
host-local waterfall delivery set, `editable/demo.qfp.gz` and
`sunlight/demo.qfp.gz`. The recorded JSON contains no pack or patch.

```sh
python3 -B blood-native/transport/check_delivery.py
python3 -B blood-native/transport/check_delivery.py --river "$old" "$new"
```
