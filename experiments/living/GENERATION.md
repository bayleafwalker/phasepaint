# Offline generated layer assets

`generate.mjs` bakes the deterministic ripple recipe into a portable review
asset. Each frame is the exact binary coverage crop for one recipe pose. V1
uses the clock period as its cycle length; v2 uses the layer's declared
`poses` count. Both are bounded to 4,096 phases and eight MiB of raw coverage.

From this directory with Node 24:

```sh
node generate.mjs scene.json reflection /tmp/reflection.generated.json
node generate.mjs --verify scene.json reflection /tmp/reflection.generated.json
node --test generate.test.mjs
```

The artifact records the source scene SHA-256, layer id, recipe version, seed,
rectangle, clock and cycle length. Each cropped frame has its own SHA-256 and
base64 row-major mask bytes (`0` or `255`). Verification rebuilds every field
and byte from the source scene and rejects changes. The CLI will not overwrite
an existing output path.

The browser renderer prepares a bounded finite set of v2 ripple masks, then
selects by exact phase. It does not run a model during playback. A `.living`
scene stores the ripple recipe; the generated artifact is a separate offline
review output and is not yet a scene-manifest asset reference. Exact masks and
authored parts can be inspected or edited in the scene lab.
