# Offline generated layer assets

`generate.mjs` bakes the scene's existing deterministic ripple recipe into a
portable asset. It is an authoring step: the asset contains one binary coverage frame per clock tick cropped to the recipe rectangle, so playback does not need to
run the generator. A player can choose `(tick % period + offset) % period`
to map the layer clock to the baked cycle. The baker accepts up to 384 phases and 8 MiB of raw coverage.

From this directory, with Node 24:

```sh
node generate.mjs scene.json reflection /tmp/reflection.generated.json
node generate.mjs --verify scene.json reflection /tmp/reflection.generated.json
node --test generate.test.mjs
```

The generated JSON records the source scene SHA-256, layer id, recipe version,
seed, rectangle, clock, and cycle length. Every cropped frame has a SHA-256
digest and base64 binary coverage (`0` or `255` per pixel). Verification
rebuilds the artifact from the scene and requires every field and byte to
match. The CLI refuses to overwrite an existing output path; choose a fresh
path or remove an old generated file before baking again.

This is a deterministic seed recipe, not a learned image-generation model.
It shows how generated material can become an inspectable offline asset, but
does not yet define a manifest reference or playback layer kind for baked
assets. The scene's existing ripple evaluator remains the playback fallback.
