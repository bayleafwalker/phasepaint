# Sparse time and bounded Blood playback

A 4,096-pose LFB1 layer holds just over 68 seconds of distinct 60 Hz poses. A lighthouse might sit unchanged for days between visits. SPT1 stores only the authored changes. It also lets a continuously changing track cross a physical layer boundary. The application opens one held, single-ink track, supplying the requested unsigned 64-bit sample. The [native Blood reader](src/sparse.blood) and JavaScript reader each validate the entire track and resolve arbitrary samples independently. The unmodified Blood drawing interface receives one ordinary [LFB1](../media/LFB1.md) page and a page-local sample.

## Use

Run from the repository root with Node 24, the checked-in Wasm and a native SDK build.

```sh
sdk/native/build.sh
sdk/limits/build.sh
node sdk/limits/schedule.test.mjs
node sdk/limits/native.test.mjs
node sdk/limits/stress.mjs
```

```js
import {encodeTrack, openTrack} from './sdk/limits/schedule.mjs'
import {readFileSync} from 'node:fs'

const bytes=encodeTrack(
  {width:8,height:2,hz:60,background:0xff221100,ink:0xff99ddff},
  [[0,[]],[90,[1721,1724]],[5184000,[]]]
)
const track=openTrack(bytes)
const renderer=track.renderer(readFileSync('experiments/living/lifeblood/life.wasm'))
const dusk=await renderer.draw(4000000n,new Uint8Array(8*2*4))
console.log(track.info,track.nextChange(4000000n),dusk)
renderer.close()
```

Serialize requests per renderer. An omitted destination returns borrowed storage. Concurrent and closed calls reject. The index owns a copy of the input. Each renderer retains one active Blood page. Switching pages entails validation, instantiation and scratch storage in the SDK. Garbage collection may defer release. Neither the file budget nor the page size is a process memory cap.

## Native integration

The [C API](schedule.h) takes SPT1 bytes directly. Call `spt_open` with NULL limits for defaults, read costs through `spt_describe`, then use `spt_seek` or `spt_render`. Release with `spt_close`. The time in a native render request is global. Source crop, output size and stride follow the existing SDK. Phase overrides are rejected. Each handle owns one cached renderer, so serialize its calls. The returned next key time is absolute. Zero means no later change. The JavaScript binding uses null for that case.

The local Linux build links the sparse Blood library against the shared native SDK. Linking both Blood archives statically caused duplicate runtime metadata sections to be discarded by the linker. The build confines sparse symbols and uses the SDK's shared object instead. Keep the two libraries together when deploying. The command below uses the [sample client](sample.c), with a file, page byte limit, pose limit, painted cell limit, then absolute sample numbers. It sends concatenated tightly packed RGBA to stdout and prints costs and the selected positions to stderr.

```sh
sdk/limits/out/sample /tmp/track.spt 8388608 4096 64000000 0 90 18446744073709551615 > /tmp/three.rgba
```

Blood makes a counting pass before allocating the exact page directory, then fills it in a second pass. Opening is linear in keys and runs. The native directory takes four bytes per page plus a four-byte sentinel. In the 65,536-key case this takes 68 bytes beside the 1,310,752-byte input copy. 1,048,576 empty keys occupy 12,582,944 bytes and require 1,028 directory bytes. The SDK keeps one active page and a full source RGBA surface. During page selection, budget for a temporary page and its SDK copy, each at most `largest_page_bytes`. The previous page is released before building its replacement. Allocator overhead, code, runtime internals, caller buffers and the original input are outside these counts.

Neither reader supplies general PP01 dispatch, multi-ink composition, automatic wrapping, event delivery or external clock bindings for SPT1. This extension leaves the existing file readers intact.

## Wire specification

Read little-endian integers. The first eight u32 words are ASCII SPT1, width, height, samples per second, background ink, stroke ink, key count K, and zero. Width, height, rate, opaque inks and span geometry follow LFB1. Every key occupies twelve bytes. Read a u64 starting sample and a u32 absolute exclusive end offset in **words**. The first span starts at word 8 + 3K. Subsequent starts equal the previous end. End offsets never decrease and the last exactly consumes the file. A key's spans are sorted disjoint u32 pairs on fixed 1,720-cell row pitch. Empty poses are allowed. Validate every pose before rendering.

Start at zero, then increase strictly. A pose owns its start and holds up to the next start, excluding it. The final pose holds through 2⁶⁴ − 1. No automatic wrap. Use exact BigInt samples or safe integer numbers. Binary search gives the last start no greater than the request. A second search resolves the page. A seek crosses no intervening frames. The next-change function returns the next authored start, or null after the final start. Identical adjacent poses can wake the host early.

Greedily append poses while the page fits. Each page costs 60 bytes plus four bytes per key and eight bytes per span. Set its sole clock to [P, 1, 0] for P poses, using step zero for P = 1. Reject a single oversized pose. Splitting never changes the selected pose. Callers may lower the following budgets.

| Option | Default | Hard maximum |
| --- | ---: | ---: |
| maxBytes | 64 MiB | 64 MiB |
| maxKeys | 1,048,576 | 1,048,576 |
| pageKeys | 4,096 | 4,096 |
| pageBytes | 8 MiB | 32 MiB |
| maxWrites, sum of painted span lengths per page | 64,000,000 | 64,000,000 |

Dimensions, sample rate, pitch, and per-page writes retain the original decoder limits. Large worlds still require a spatial profile or multiple tiles. SPT1 removes duration-driven allocation. File size still scales with authored keys and total drawn runs. Packing a dense track this way adds timestamp overhead.

## Failure and repair record

The stress test places a white point at all 65,536 different positions in a 256 × 256 field. Starts are equally spaced from zero through the maximum u64 sample. A control that mistakenly wraps the first page at sample 4,096 draws the wrong pixel. A physical LFB1 page declaring 4,097 poses is rejected. Six further tests cover every truncation of a short file, a damaged last pose, overlapping runs, row padding, unsigned extremes, page cuts on independent resource bounds, concurrent draws, the last possible screen cell and 1,048,576 empty keys.

The initial page directory reserved a word per key, wasting 262,148 bytes for 16 pages. A failing 128-byte index check motivated a growing directory. The repaired index uses 128 bytes in the same case. Reallocation is tested across 4,099 single-key pages.

The local Node 24 run checked 131,072 lookups and all 32 page boundary frames in nonsequential page order. Native Blood and Wasm matched an independent full-frame pixel oracle. Wire storage was 1,310,752 bytes and the largest generated page occupied 49,212 bytes. One run measured 9.18 ms for opening the track and 40.19 ms for the lookup loop including assertions. These figures exclude display, page instantiation and drawing. Re-run the harness for the current host.


## Native acceptance

The build checks ownership after the caller overwrites the input, reduced budgets, unsigned crop overflow, phase rejection, destination stride, untouched padding and no writes on target errors. The four native test cases compare exact output and costs with Wasm on arbitrary gaps and on either side of all 15 page cuts plus both endpoints. All 104 truncations of the small fixture fail, as do malformed directories, unreachable span corruption and invalid policy overrides. A dense 52-pose field at 1,720 × 720 forces a split after the 51st pose because the next pose would exceed 64 million painted cells. A separate million-key test checks direct first, middle and terminal seeks. The stress harness additionally compares generated page output with the independent one-point oracle.

## Ordered inks

`ensemble(inputs, options)` in [ensemble.mjs](ensemble.mjs) accepts 1–64 SPT1 byte arrays in paint order. They share dimensions, background and sample rate. Each layer retains its own key times and page boundaries. The host resolves all current pages into one ordered LFB1 program, rebuilt when any page changes. Each pose is addressed by its slot divided by the actual count on its page. Using the configured maximum here skipped the final key of a partial page. The regression uses five keys and a page size of three.

The host caps aggregate input at 64 MiB by default, shares 32 MiB of program space and 64 million page writes evenly among tracks and can lower the input or work ceiling. The equal split may reject a heavy single layer even when others are cheap. Transient decoder storage and old pages during replacement need separate accounting. The multi-ink host is JavaScript calling the Blood Wasm renderer. The native SPT1 reader currently handles one track. Run `node sdk/limits/ensemble.test.mjs` for overlap, erasure, all 64 clocks, aggregate limits and last-page seeking.
