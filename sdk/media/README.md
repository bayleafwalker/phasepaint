# Phasepaint media discovery · PP01

`index.mjs` accepts bytes in Node, browser workers and page scripts. It reads no files, fetches no URLs and never selects an implementation from a path in a painting. Callers supply a Uint8Array or ArrayBuffer. Gzip input uses the host's DecompressionStream.

```js
import {packMedia, openMedia, spatialMedia} from './index.mjs'

const file = await packMedia(northMoleGzip, {
  title: 'North Mole', clocks: ['turn', 'swell']
})
const scene = await openMedia(file, {maxBytes: 8192})
const mail = await packMedia(spatialMedia('mail'), {title: 'The Night Mail'})
```

Names in this example illustrate host bindings. Pass clock names in the program's physical slot order. Bind each revision to the appropriate list. Missing names default to `clock-0`, `clock-1` and so on. Layered programs and PN01 expose independent clock inputs.

`openMedia` returns a frozen descriptor with format, profile, width, height, hz, clockCount, clocks, renderer, title, packaged and bytes. The returned bytes are a private copy owned by the recipient, mutable even though the descriptor and clocks are frozen. The data is ready for its profile decoder with gzip removed. The decoder must still verify the program, including spans and animation commands. See [the SDK](../core.mjs).

| First four bytes after inflation | Profile | Description |
| --- | --- | --- |
| LFB1 or LFD1 | layers | [Exact phase bindings and events](LFB1.md). Blood expands LFD1 while indexing its own copy. |
| LFB2 or LFD2 | layers | [Large canvases](../../assurance/large/CONTRACT.md), up to 1,048,576 pixels on an edge. Only the requested view is drawn, and patches repaint what moved. [Browser and SDK notes](../../experiments/living/lifeblood/LARGE.md). Ground layers and resident spans are unavailable. |
| [QFP1 or QFP2](QFP.md) | indexed | 1720 × 720, nominal 12 Hz. Reports track count. QFP2 stays block encoded until scanout preparation. |
| PN01 | spatial | [Declarative panorama](../panorama/). Its title and ordered clocks must match any PP01 metadata. |
| SP01 | spatial | Exactly eight bytes. The second little-endian u32 selects a trusted host renderer from the table below. |

The SDK and `libphasepaint` refuse [LFC1](../../assurance/composite/CONTRACT.md),
layers over a full-colour background. Phasepaint Player and
[painting-file.mjs](../../experiments/living/lifeblood/painting-file.mjs) open it.

| ID | Name | World | Samples/s |
| --- | --- | --- | ---: |
| 1 | mail | 68,800 × 28,800 | 240 |
| 2 | field | 3,440,000 × 1,440,000 | 12 |

SP01 identifies a particular version of an installed renderer. Keep its reviewed shader, palette and implementation with the player when archiving a work. A host without the extension must report unsupported media. There is no shader source, script, external resource name or arbitrary procedural language in SP01.

## PP01 binary layout

All offsets and lengths count bytes. Integers are unsigned little-endian 32-bit words. Each four-byte tag is ASCII in file order. PP01 wraps exactly one raw or gzip representation. Retain the original compressed bytes. The envelope itself stays uncompressed for range access.

| Byte offset | Contents |
| ---: | --- |
| 0 | PP01 version tag |
| 4 | Complete file length |
| 8 | Directory entry count, exactly 2 |
| 12 | Reserved, zero |
| 16 | META directory entry |
| 32 | DATA directory entry |
| 48 | First byte of META |

Each 16-byte entry contains the tag, absolute offset, stored length and CRC-32 of the stored bytes in that order. Use the gzip CRC-32 convention, reflected polynomial 0xedb88320, initial and final XOR 0xffffffff. This detects accidental damage. A publisher still needs a trusted source for authenticity.

META and DATA must be contiguous, in order, nonempty and cover all bytes after the directory. META contains at most 8192 UTF-8 bytes encoding a JSON object. The only keys are optional `title` and `clocks`. Title contains up to 256 UTF-16 code units excluding ASCII controls and DEL. Clock names are unique lowercase ASCII slugs matching `^[a-z][a-z0-9-]{0,47}$`, one per external clock. Reject duplicate object keys and unpaired Unicode surrogates. Default missing title to the empty string and missing clocks to clock-0, clock-1 and so on in file order. Render title as plain text. DATA contains one supported representation. Reject other versions, unknown tags and nested containers.

For a host-managed range read, pass the first `directoryBytes` bytes and known total length to `readDirectory(prefix, totalBytes)`. Both entries describe `name`, `offset`, `length` and `crc32`. The directory alone validates layout. Full opening checks both checksums and binds names to the decoded header.

## Bounds and verification

Hosts can lower `maxBytes` (36 MiB), `maxDecodedBytes` (35 MiB), `maxWidth` (3,440,000) and `maxHeight` (1,440,000). Counts apply to wire bytes, inflated payload and the authored world. A QFP2 payload also has its logical expansion checked before dispatch. QFP1, expanded QFP2 and layered program storage are capped at 32 MiB. These limits apply per representation. Simultaneous copies, host decoder scratch, GPU resources and output surfaces need separate budgeting.

Run `node sdk/media/media.test.mjs` from the repository root. Tests include two incompatible files with the same name, a compressed span through the actual Blood decoder, a far larger world than its stored descriptor, damaged indexes, excessive expansion and forged gzip lengths.

### Packaging for single-pass indexed opening

For a QFP2 input already gzipped with no optional header fields, use

```js
const wire = await packMedia(gzippedQfp2, {title: 'Harbour'}, {indexedHint: true})
```

This optional [gzip allocation hint](QFP.md#optional-gzip-allocation-hint)
adds 14 bytes and leaves the deflate stream intact. The default packager
preserves the supplied DATA bytes. QFP1 already has an exact size in its
gzip trailer. The streaming route belongs to the indexed Wasm CPU
binding. The standalone openMedia function continues returning a complete
inflated byte array.
