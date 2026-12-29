# Glasswater

A ferryman waits at a flooded gate. A passing egret briefly eclipses the wick and its reflection. The gate lamps mark the near plane, the ferry sits behind the bird, and the sun catches broken water below a hillside village. All pixel marks, colours, masks and motion paths are original to this scene.

## Play and edit

From the repository root, use Node 24 and the Blood player.

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export PP_PACK_DIR="$(mktemp -d)/glasswater"
node experiments/living/crossing/write.mjs "$PP_PACK_DIR"
"$PLAYER" --compile 12 < "$PP_PACK_DIR/glasswater.json" > "$PP_PACK_DIR/demo.qfp.gz"
"$PLAYER" demo
```

[Open Glasswater](../?scene=glasswater) or load glasswater.living in the Living editor. The editable version 2 scene is clock-independent. Hosts without defaults for this painting can import `glasswater()` and `drivers` from [glasswater.mjs](glasswater.mjs) or read the scene and drivers from glasswater.json. Both the gallery and native compiler carry these defaults. The JSON makes the cadence explicit for other hosts. A host that assigns one second to every clock will miss many authored poses at 12 Hz.

| Clock | Turn | Starting phase | Direction |
| --- | --- | --- | --- |
| boat | 9 s | 0 | Three of 36 poses hold at the right mooring. The lantern-pause event spans positions 17–19. |
| flight | 3 s | 1/2 | The wing folds over the breast. The outer feathers inherit both shoulder and elbow movement. |
| glint | 4/3 s | 0 | Four water positions break up the two reflected subjects. |

At 12 Hz, sample 27 brings boat and flight to 9/36. Pause there. Inspect (80,43), then (80,71). The bird covers the lamp at both points with different inks. Pin the boat, set glint to zero and move flight to 14/36 to uncover both. The reflection mirrors the articulated body around row 57. The thin bill, leg and feather accents are deliberately lost on the water. The lamp echo uses a broken, warmer mask and reverses the vertical part of the hull path.

## Checks and review

```sh
node --test --test-isolation=none experiments/living/crossing/glasswater.test.mjs
```

Set PLAYER as above for exhaustive evaluation. The tests compare the native Blood compiler's output against the Wasm reader and a source rendering of each contiguous group of layers, composited in order. All paint is opaque or absent. The suite also compares selected full source renders and checks all event memberships. The 36 × 36 × 4 independent cells cover every held pose combination, including many outside the driver's 432-sample loop. This measures pixel agreement, not perceived motion quality.

Local review at fourfold nearest-neighbour scale covered both moorings, the raised-wing crossing and the low-wing reveal. The first pass had a flat arch, an abrupt correction in the flight path and matching wick and wing colours that concealed a real ownership change. The revised gate has masonry, hanging lamps and vine tips, and cooler plumage makes the eclipse visible. A return jump remains between flight positions 26 and 27. Removing the gate exposes it. The tests compare both frames against a bird-free reference and explicitly remove the gate as a negative control. Keep both piers opaque across the water when editing.

The local Blood build emitted 35,927 compressed bytes at 12 Hz and 144 Hz.
To regenerate the gallery program after editing, compile the newly generated JSON at 144 Hz and then rebuild the [gallery registry](../README.md).

```sh
"$PLAYER" --compile 144 < "$PP_PACK_DIR/glasswater.json" > "$PP_PACK_DIR/144.qfp.gz"
cmp "$PP_PACK_DIR/144.qfp.gz" experiments/living/crossing/glasswater.qfp.gz
```

 Cropped per-ink masks still leave much empty area in the 208,130-byte editor file. A change to a scattered colour can expand its rectangle. Inspect the cropped mask and its placement together, especially when reflecting joints with local coordinates.
