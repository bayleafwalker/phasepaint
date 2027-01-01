# Phasepaint Studio · A painting from repair to replay

Build five paintings, a viewer-controlled winter scene and an editable artist
backup from the repository. No third-party footage, remote services or
downloaded model weights are used. Playback uses the native and WebAssembly builds of [Phaseblood](../ARCHITECTURE.md). Python and Node run the authoring and verification steps.

Use Node 24, the studio [Python packages](requirements.txt), CPU PyTorch
(tested with 2.8), Git and Phasepaint Player. Set `PY` to the Python executable
with these packages. With Playwright installed, set `CHROME` to Chromium for
the additional 300-view camera test. From the repository root run

```sh
export PLAYER="$(nix build .#blood --no-link --print-out-paths)/bin/phasepaint"
export PY=python3
out="$(mktemp -d)/workshop"
node studio/workshop.mjs "$out"
PP_WORKSHOP="$out" node studio/serve.mjs
```

Open [the scene editor](http://127.0.0.1:8765/). The server binds to loopback
and reads the exported pages once at startup. Supply only trusted local
exports. Only the four standalone viewer pages are loaded from PP_WORKSHOP. The source project, artist archive and takes stay on disk. Use a fresh output directory for each build. Copy working files
out of temporary storage to keep them.

1. Choose **Last Ferry** and open `last-ferry.take.json`. Scrub to 3000 ms
   and inspect pixel (70, 43). The saloon is at zero-based pose 24. Compare
   the source stack with `trace.json`. The build checked all 361 samples
   through native Blood, Wasm and the scene renderer. To redirect the same
   motion, choose **Adapt a performance** and load `willow.json`. The
   example assigns shimmer to crossing and sway to wind, leaving current
   on its own timeline.
2. Open the [gallery](http://127.0.0.1:8765/gallery/). The repaired lantern
   and its reflection share a joint in Evening Bell. In the [joint
   editor](http://127.0.0.1:8765/experiments/living/rig/) compare the
   deliberately slipped fifth pose with `bell/repaired.rig.json`.
   [Repair scores](../experiments/predict/) explain why simpler fits can win.
3. At the [winter window](http://127.0.0.1:8765/camera/), press Play, drag
   to lean and tap the window to focus. The example uses 25 positions and
   12 time poses. The native pack keeps one weather choice. Keep the
   `dusk/` source for a new path or different snow.
4. [Hold the ferry](http://127.0.0.1:8765/experiments/applications/hosts/dashboard.html?scene=last-ferry&phase=crossing:1/4)
   and vary clock skew on the simulated LED display. Watch which surfaces
   agree after the tab sleeps.
5. Open [Loop desk](http://127.0.0.1:8765/loops/). Choose **Ferry crossing**
   under **Landmark**, set **Source detail** to 50% and press **Restore in
   landmark**. Compare **Before detail** and **Show detail**, then try 100%.
   Save the revision to keep that edit. The [capture](../experiments/signals/REEL.md)
   follows eight seconds of the original clocks. It repeats the excerpt,
   including a possible seam in the water and sky. Keep the scene to change
   the underlying clocks.
6. The build reopens `artist.ppa` into `restored/` and verifies the rebuilt
   gallery and winter camera. This [artist archive](../experiments/applications/collection/)
   includes original scene inputs, clock bindings, the rig, the adapted
   take, editable stage maps, hidden backing and a 45-second shot.
   Open `restored/camera/index.html` offline, choose **Direct a shot →
   Open shot** and select `restored/work/camera/shot.json`. At 18 seconds
   the camera is approaching the lamp. The Chromium check compares this
   picture, both loop endpoints and a distant seek with native Blood.
   Edit `restored/work/maps` to revisit the stage. Keep the original
   performer file and unused source material separately.

Run the five-scene catalogue on the desktop with
`PP_PACK_DIR="$out/edition/packs" "$PLAYER"`. Open an exported
`index.html` directly for offline playback. The gallery runs authored clocks.
The scene editor plays the supplied performance.

## Local camera and waterfall editions

The [camera director](spatial/) saves timed views, zoom and easing in the offline camera edition. The workshop exercises the director when running browser checks. Set PP_CAMERA_HTML to a local camera edition for the /camera/ route.

Build [River hours](current/) from a local clip. Set PP_CURRENT_HTML and PP_COMPACT_HTML to the two generated HTML paths before starting the studio server. The optional /current/ and /compact/ routes serve only the selected files. Keep private captures out of the repository.


## Inspect scheduled crossings

Open [Glasswater](http://127.0.0.1:8765/reveal/) and compare the ten
possible crossings with eight reached by the export at (80,43).
[Inspect the reflection](reveal/) next. In the
[scene editor](http://127.0.0.1:8765/experiments/living/?scene=glasswater)
save a checkpoint before editing. A checkpoint belongs to a particular
source revision. If another tab saves a conflicting edit, the editor pauses automatic saves and retains your open work.

### Direct a missing branch

The workshop also hides four bough positions in Evening Bell. Open
`bough/pin-guide.html` or add `PP_PIN_HTML="$out/bough/pin-guide.html"`
alongside `PP_WORKSHOP="$out"` when starting the launcher. The guide
shows where the finished pictures disagree. Place an observed joint,
save the sparse track and [repeat the repair](../experiments/predict/#which-pin-should-i-add).
The guide contains observations, so the server only exposes it when
explicitly selected.

## Compare delivery choices

Open `delivery.html` in the output directory or add
`PP_COST_HTML="$out/delivery.html"` to the server environment and visit
`/delivery/`. This [report](../blood-native/transport/COSTS.md) uses the
actual Inlet painting and measures its editable ZIP separately. The
[background rehearsal](spatial/#rehearse-a-turn) writes `prefetch.json`.
