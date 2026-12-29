# TreeTuber · The willow at dusk

[Play full scene](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/) · [Direct control](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/?demo=0) · [Transparent lower right](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/?overlay=1&scale=.55&anchor=right) · [Dry cutout](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/?overlay=1&water=0&fx=0)

This faceless avatar is a 384 × 288 original pixel painting. To run locally, start `python3 -m http.server 8080 --bind 127.0.0.1` from the repository root and open `http://127.0.0.1:8080/experiments/living/treetuber/`. No build step.

**Quick demo:** Open the full scene and watch the 72-second choreography. Drag the tree or click a signal slider to take control; focus the portrait and hold Space to speak, S to open blossoms, use arrows to lean, or press L to startle it. Enter a visitor name and choose Call bird. Open **Transparent lower right** to see the isolated avatar; use **Dry cutout** to remove its root water. Choose Demo to return to the choreography.

## Capture

Choose a light or dark backing or preview a local video. The video loops silently beneath the avatar and stays in this page. H toggles transparent capture in place, keeping current inputs. Overlay opens an independent transparent session. Copy its link for a browser source that supports alpha.

- `?overlay=1` hides all controls, landscape and backing video.
- `scale` runs from 0.25 to 1. Set `anchor` to center, left, right or bottom. Left and right align to the bottom corners.
- `water=0` removes the reflected roots and rings from the cutout. A luminous root seam responds to voice instead. `fx=0` disables the passing light, fireflies and falling leaves.
- Use `demo=0` for direct control. Optional starting values are `voice`, `smile` and `mood` in [0,1]. Head turn and tilt sliders, drag, and arrow keys drive tracking; Center tracking eases back to neutral. If mic access is denied or stops, the voice slider and Space remain available.

Use mic requests audio only after a click in a secure context. Stop mic releases the stream. Returning to Demo, starting a replay or leaving the page also releases it. No camera, remote audience connection or telemetry. A same-page adapter can call this function with any subset of signals. Values persist until changed, except shock which pulses. Yaw and tilt range from −1 to 1.

```js
window.treeSignal({voice:.7, yaw:-.3, tilt:.25, smile:1, mood:.45, shock:true, visitor:'Reed'})
```

Shock is a short decaying event pulse. Smile tracking uses a small release band to absorb threshold chatter.

Record phases stores up to 18,000 numeric frames in memory and captures the overlay size, anchor, root water and effects toggles at the start. Replay restores those settings, and saved version 2 logs retain them. Version 1 phase logs remain readable. Starting a new recording replaces the previous one. Save downloads a local JSON file. The backdrop and chosen local video stay outside the log; select the same backdrop for the same scene pixels. Logs contain voice levels and a deterministic visitor hash that can identify a known name. They contain no raw media.

## Linked view

Choose **Link a second tab**, then **Open linked view**. Keep the controls and linked portrait visible in separate windows of the same browser profile and origin. Browsers can suspend hidden tabs. The second view draws the supplied phases without its own simulation, even if the controller is paused or replaying. It follows size, anchor, water and effects. The environment and preview video stay in the control window.

The temporary URL fragment identifies a local BroadcastChannel. Treat the link as private. Only the numeric phases and layout are shared, never the chosen video, mic samples or visitor name. The follower redraws incoming frames and holds its last frame when the controller pauses or disconnects; it does not run a separate animation clock. Reloading the control page requires a new pairing. A different browser or embedded streaming browser may have separate storage and cannot be assumed to receive this channel. For independent use, the ordinary overlay link and same-page adapter work without pairing.

## Reproduce

From this directory with Node 24, the repository Playwright dependency and Chromium installed, run the following. Set CHROME to a browser executable if using a system Chromium. Set SHOTS to an existing scratch directory to inspect screenshots.

```sh
node driver.test.mjs
node paint.test.mjs
node check.cjs
```

The driver owns smoothing, integration and demo inputs. The renderer accepts named phases in any order. Landscape light turns slowly from dusk to dawn using local elapsed phase time, with cooler winter air and water; it does not read the system clock. The public Blood Wasm cycle rotates a 16-colour firefly ramp, checked against JavaScript for all steps. The remaining painting is JavaScript. Browser checks intercept requests locally and replace media devices with a denial stub. The moving video test encodes synthetic canvas bars. Timing measures calls to the supplied signal adapter through the next canvas write, excluding sensor and display latency.
