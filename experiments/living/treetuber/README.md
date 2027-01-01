# TreeTuber · The willow at dusk

[Play full scene](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/) · [Direct control](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/?demo=0) · [Transparent lower right](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/?overlay=1&scale=.55&anchor=right) · [Dry cutout](https://bayleafwalker.github.io/phasepaint/experiments/living/treetuber/?overlay=1&water=0&fx=0)

This faceless avatar is a 384 × 288 original pixel painting. To run locally, start `python3 -m http.server 8764 --bind 127.0.0.1` from the repository root and open `http://127.0.0.1:8764/experiments/living/treetuber/`. No build step.

**Quick demo:** Open the full scene and watch the 72-second choreography. Drag the tree or click a signal slider to take control; focus the portrait and hold Space to speak, S to open blossoms, use arrows to lean, or press L to startle it. Enter a visitor name and choose Call bird. Open **Transparent lower right** to see the isolated avatar; use **Dry cutout** to remove its root water. Choose Demo to return to the choreography.

## Capture

Choose a light or dark backing or preview a local video. The video loops silently beneath the avatar and stays in this page. H toggles transparent capture in place, keeping current inputs. Overlay opens an independent transparent session. Copy its link for a browser source that supports alpha.

- `?overlay=1` hides all controls, landscape and backing video.
- `scale` runs from 0.25 to 1. Set `anchor` to center, left, right or bottom. Left and right align to the bottom corners.
- `water=0` removes the reflected roots and rings from the cutout. A luminous root seam responds to voice instead. `fx=0` disables the passing light, fireflies and falling leaves.
- Use `demo=0` for direct control. Optional starting values are `voice`, `smile` and `mood` in [0,1]. Head turn and tilt sliders, drag, and arrow keys drive tracking; Center tracking eases back to neutral. If mic access is denied or stops, the voice slider and Space remain available.

**Use mic** requests audio only after a click in a secure context. Cancel invalidates a pending request and stops any late stream. Stop mic or moving the voice slider releases the mic. Esc or Release devices also unloads the preview video, including while capturing. Pause holds the painting and leaves the mic connected. Returning to Demo, starting a replay or leaving the page also releases it. No camera, remote audience connection or telemetry. A same-page adapter can call this function with any subset of signals. Values persist until changed, except shock which pulses. Yaw and tilt range from −1 to 1.

```js
window.treeSignal({voice:.7, yaw:-.3, tilt:.25, smile:1, mood:.45, shock:true, visitor:'Reed'})
```

Shock is a short decaying event pulse. Smile tracking uses a small release band to absorb threshold chatter.

## Remember a performance

1. Open **Local recovery** under the transport, then **Open local shelf**. Choose **Today’s bird** for the willow’s repeatable UTC-date visitor, or call a bird by name. Choose **Keep pose** to remember the current painting. The date alone never saves anything. A clock change can affect the next daily visitor. It cannot change a stored pose.
2. Check **Save new recordings here as I perform** before **Record phases** for interrupted-take recovery. Otherwise recording stays in memory. Change the voice, lean and root water, then press **Stop log**. **Save take** makes a separate shelf entry. Recording again replaces the open in-memory take.
3. Reopen the shelf in the same browser profile and origin after reload. Select a pose, take or **Recovery** entry and choose **Open**. It starts paused. Use the frame slider, arrows, Home or End. **Resume** plays from there and **Replay** starts at the beginning. An open copy stays in memory if another tab deletes the saved entry.
4. Switch the backdrop or press H to capture with alpha. **Go live** continues from the displayed phase and filter state. A continuous adapter cannot break pause or replay. It can supply new targets once live. Sliders show targets during performance and the adjacent readings show source and filtered level, including bloom for Smile. Replay shows the stored phases and the next frame interval.
5. **Delete** removes one entry and **Reset history** empties only the willow shelf. **Clear session** discards this page’s in-memory take, releases devices, stops the link and clears signals. Downloads remain independent. Export JSON to keep a portable copy before clearing browser data.

The shelf opens IndexedDB only on request. Recovery commits the first frame, then batches of 60 and the final remainder. A crash can lose uncommitted frames. Each transaction appends frames and advances the count together. A deleted entry rejects further checkpoints. IDs order entries even when the device clock moves backwards. Dates are local display metadata. Other open shelves receive refresh notices where BroadcastChannel is available. Use Refresh shelf otherwise. Denied storage or a failed checkpoint leaves the in-memory take available for export. Browser storage can be evicted.

Logs hold up to 18,000 numeric poses including voice levels, filter history and a deterministic visitor hash that can identify a known name. Version 3 follows scale, anchor, water and effects at every frame. Version 2 has one layout and version 1 uses the current layout. Preview, import and seeking write no history. The selected backdrop, raw mic samples, visitor name and video remain outside the logs. Select the same backdrop for the same scene pixels.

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

The driver owns smoothing, integration and demo inputs. The renderer accepts named phases in any order. Landscape light turns slowly from dusk to dawn using local elapsed phase time, with cooler winter air and water; it does not read the system clock. The public Blood Wasm cycle rotates a 16-colour firefly ramp, checked against JavaScript for all steps. The remaining painting is JavaScript. Browser checks intercept requests locally and replace media devices with denial, delayed permission and synthetic Web Audio streams. Set TAKES_ONLY=1 for the focused recovery checks. The moving video test encodes synthetic canvas bars. Timing measures calls to the supplied signal adapter through the next canvas write and the following animation callback. These exclude sensors and physical display latency.
