# Current brush

Move the timing of a single crest, silence a flicker or put a detail back without touching the rest of the painting. This local editor works from a fitted [River hours painting](FALLS.md#correct-the-current-map) and its original maps. The browser never needs the camera file. It uses the same Blood WebAssembly player as River hours.

## Make a portable editor

Set `mapped` to an output directory created by `falls.py --save-maps`. It must contain `demo.qfp.gz`, `report.json`, `binding.json`, `owners.png` and `hold.png` from the same compile. Keep those files together and unmodified. From the repository root with Node 24 and the repository dependencies installed, run

```sh
desk="$(mktemp -d)/brush.html"
node experiments/signals/current-desk.mjs "$mapped" "$desk"
printf '%s\n' "$desk"
```

Open the file directly in Chromium. It includes the painting, engine, ownership data and controls. It does not send requests or persist a session. Apply the same sharing limits to this HTML as to the source painting.

## Work on one detail

1. **Show currents** reveals the fitted ownership colours. Choose a numbered current to restrict the brush to it, then hide the overlay. Strokes stop at its boundaries even when the pointer crosses into a neighbour. **All** allows a stroke across currents.
2. Select **Shift** and choose a signed number of poses. At 12 samples per second, +3 shows the water a quarter second ahead. Negative values delay it. Shift zero removes the edit. A second stroke sets an absolute offset from the same original painting.
3. **Hold** reveals the painted static plate. **Erase** restores the original movement. An area already held in the fitted map has no saved motion to recover here. Refit from the camera file to release such a hold or move an ownership boundary.
4. Drag to paint. A radius of zero edits one pixel. With the canvas focused, use the arrow keys to position the brush and Enter to stamp. **Show strokes** marks advances in turquoise, delays in lilac and holds in orange.
5. Play the animation, scrub or step one sample at a time. **Original** switches the image at the same instant. Check the edge of the brush at several phases. A large offset can separate a crest from its neighbours. The brush preserves exactly what you paint and does not apply the compiler's edge balancing again.
6. **Save edits** downloads `currents.json`. **Open edits** replaces the current strokes and is undoable. The file is bound to the exact original pack and maps. Keep the matching desk. There are 32 undo steps within an open session.
7. **Export painting** downloads a ready-to-play `demo.qfp.gz`. Store it in a fresh directory. Set `edited` to that directory, then run either command below.

```sh
PP_PACK_DIR="$edited" "$player" demo
node studio/current/edition.mjs "$edited/demo.qfp.gz" "$edited/river.html"
```

The brush previews the original sample rate and captured palette. River hours can apply its independent timing and daylight controls afterward. Export retains the original palette order and every clock. An edited pack has a new identity, so use the saved edit file with the original desk for further changes.

## How local edits stay local

A stroke stores a byte for each affected pixel, grouped into consecutive runs. Code 0 holds the plate. Code 128 restores the original. Other codes encode an offset from 128. The UI offers offsets from −12 to +12. Map identity includes the original gzip and all three binding files. Invalid edits leave the current revision intact.

The editor partitions each moving span at stroke edges. For a shift of `s`, an ink at source pose `p` moves to `(p − s) mod period` in the same layer. Holds remove moving ink there. Adjacent spans of the same colour rejoin within a row. Other pixels keep their original ink at every phase, including under independent clock control. The editor keeps the static spans, clocks and ink order and rebuilds the absolute pose offsets. An unchanged export returns the original gzip verbatim.

The browser writes [LFD1](../../blood-native/transport/), reopens it through Blood, compares every expanded word with the edited LFB1, then checks four poses against the preview before download. This checks transport fidelity and sampled preview parity. It cannot certify that an artist's new seam is pleasing.

## Reproduce the checks

```sh
node --test experiments/signals/current-edit.test.mjs
CHROME="$(command -v chromium)" node experiments/signals/check-current-desk.mjs "$mapped" "$player"
```

The synthetic checks need no footage. They cover all twelve combinations of two clocks with 18 edit patterns and include split spans, both shift directions, holds, a nonuniform base, malformed edits and damaged transport. The browser check uses the 320 × 180 five-current waterfall control with three passages and editable maps. Pass an optional fresh directory after the player to retain the desk, edits, exported program and measurements locally.

In one run the editor was 1,301,078 bytes. The browser applied +3 to 353 pixels of the third current, −4 to 213 pixels and a hold to 169 pixels. The saved edit file took 796 bytes. The native export took 918,283 bytes with browser gzip. An unfiltered LFB1 browser export of the same edits took 1,796,174 bytes. The independent Python span codec reproduced the expanded bytes.

Across 148 native poses the edit changed 79,926 pixel samples. All 8,416,020 samples outside the strokes matched. Three independent phase vectors also matched. Offline Chromium exercised save, reopen, undo, redo, current clipping, invalid revision recovery and a 390-pixel viewport width check. The measurements cover direct playback with the original lighting.

## Find edges made stronger by a stroke

Choose **Check stroke edges** before export. The desk compares the maximum
RGB root mean square distance across each touched horizontal or vertical
edge before and after the edit, separately at all 1,024 light settings.
Use the reported pose to inspect the strongest increase. Its earlier maximum
can occur at a different pose. A sharper edge can be intentional.

Equal shifts on a common clock preserve its possible pairs. Two independent
clocks retain every relative offset under a shift. Holds require a fresh
comparison because they reveal the base. The check stops above 16,384
candidate edges or 500,000 distinct comparisons across edges. Divide a large
edit into smaller groups when this happens. It measures spatial contrast,
leaving temporal continuity and art direction for separate review.

On the sunlight control a mixed edit touched 1,581 edges. Of 499 requiring
comparison, 167 exceeded a previous maximum. The largest increase was
43.24 to 202.78 levels below (118,150) at light 16/1024. The resulting
918,463-byte export preserved all 8,416,168 exterior samples over 148 poses.

## Revisit a camera edge after painting

The [individual daylight check](../../assurance/river/#find-a-single-hard-edge-inside-a-passing-join)
writes a JSON witness file for the exact capture, pack and ink driver.
Supply that file as the final argument when building the desk. The builder
verifies the asset digests, neighbouring coordinates, current ownership
and reproduced original RGB separation. Use a trusted camera report.
Verifying the recorded camera peak itself requires the source clip.

Choose a current pair in **Camera comparison**. The strongest increase is
listed first. **Locate edge** centres the brush on the upper or left pixel.
Paint, then choose the pair again to see the same independent pose vector
and grade. The two magnified views show the unedited and edited program.
The full canvas keeps its running timeline. Rechecking a saved witness
does not find the new maximum. Use **Check stroke edges** to search the
entire affected neighbourhood for newly increased peaks.

### Serve a reviewed edition

`node experiments/signals/current-web.mjs MAPS NEW_DIRECTORY [WITNESS]`
builds a static editor with separate, digest-checked painting, ownership
and Blood assets. Serve over HTTPS or loopback. Keep the module, style
sheet and HTML together. Source footage and saved strokes are excluded.
The owners and painting are recoverable by visitors. Only distribute
cleared editions and include appropriate attribution and licence text
in the host page. The offline single-file desk remains useful for private work.
