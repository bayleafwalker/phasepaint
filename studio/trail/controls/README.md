# Waymarks · After the Rain

Hold the travellers, then scrub forward. Their footfalls, carried lights and reflections share the same held phase. The sky reflected in the puddle and the movement of the leaves continue. The rain selector retains zero to three authored depth planes. Each carries its own drops, impacts and rings. Switching off a stone lamp replaces the flame and warm spill down to the wet verge, leaving the stone, unlit glass and shadow in place.

Bookmark moment saves the current sample, rain plane count, held walk sample (a dash follows the clock) and lamp bits in the URL fragment. [Example](http://127.0.0.1:4878/#3599,1,617,6) shows sample 3599 with the walkers held at 617 and the two middle lamps lit. The farthest light is bit zero. The fragment refers to this particular edition. An offline edit needs no fetch once the site has loaded. Reopening the URL needs the files again.

## Reproduce locally

Use the original After the Rain working directory with bare.png, ground.rgba, the nine raw .lfb files and the packed site. Keep Allen Yan's credit with the artwork. Use the Python environment with NumPy, Pillow and SciPy and a current Blood build.

```sh
sh experiments/living/lifeblood/build.sh
bash studio/trail/controls/build.sh "$SOURCE" "$OUT"
"${PY:-python3}" -B studio/trail/controls/reference.py "$SOURCE" > "$OUT/reference.json"
python3 -m http.server 4878 --bind 127.0.0.1 --directory "$OUT/site"
```

With the server running, use `node studio/trail/controls/check.mjs "$OUT"` with Playwright and CHROME set to Chromium. The compiler compares all sixteen combinations with fresh full-ground paintings. The test compares seven complete 4K browser frames to a Python reader of the source spans, restores a bookmark and corrupts a replacement asset to test the poster fallback.

The four unlit PNG crops add 661,670 bytes. Two cross tile boundaries. The host retains both versions of each crop and a ground copy for each affected tile. It redraws all nine tiles on a changed request. The existing default-clock damage estimate cannot cover arbitrary edits. These memory and redraw costs belong in any comparison with the plain minute edition.

## Renderer contract

For grounded layered scenes, `draw({sample, hidden:['shower','drops'], phases:{walk:[617,3600]}})` suppresses every stroke on the named clocks for that draw. The native equivalent is `pp_render_filtered` with clock bits in directory order. Static layers remain visible and events keep their original meaning. Call `setGround(rgba)` on a renderer opened with a ground to replace its private opaque copy, or `pp_set_ground` in C. The next retained draw must rebuild its surface. Each view is independent. A host should redraw after changes to the ground, phase overrides or visibility even if the default sample is unchanged.
