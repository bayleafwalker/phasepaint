# Portrait studies

## First playable pass

The spring canopy covered the sun and the bare pose exposed floating twig fans. Shifted the sun towards the bank, moved projecting tips into the crown and bound fans to authored limb points. Independent review caught a silent dry cutout and leaves changing branches as the canopy thinned. Added the dry voice cue and stable strand slots. A pinned-root regression initially caught a one-pixel colour change in the lower trunk. Another spline control point keeps that bend above the root band.

Inspected full views and cutouts over cream, ink and a generated moving WebM. Tested Chromium at 1360 × 800 and a 390 × 844 viewport. In one headless run of 40 synthetic overlay signals, call to canvas write took 18.2 ms median, 22.9 ms p95, 30.6 ms maximum. This is a local sample. No physical devices or streaming software were tested.

Next studies should inspect the winter silhouette and perches in close-up, check continuity across the last foliage loss, and measure sustained frame time in the full scene. Keep the explicit JS fallback and exact replay tests.

## Frost, shoreline and linked view

The original winter canopy resembled wire spokes. Replaced its fans with forked, tapering spurs, frost and a cooler sky. A fixed sample count keeps bark grain in place. Moved petioles behind their curtains after inspecting horizontal seams. Added tiered distant conifers, reeds and lily pads to the lake only. The transparent reflection now fades into a curved edge. A close crop over cream exposed low ring contrast, so the lower arcs have a second, darker edge.

The connectivity probe found detached blossoms in late winter. Attaching their stems fixed the failure. A synthetic isolated pixel still fails the probe. All 24 combinations of settled bird, pose and season passed, alongside phase, replay, alpha and pinned-root checks.

Linked tabs use explicit local pairing. The follower paints the latest received pose once per animation frame and never starts the demo. In Chromium, the control and follower canvases were byte-identical after pause and after changing pose. Disconnect held the last frame. A 40-update run measured overlay median / p95 / max of 18.1 / 32.0 / 51.2 ms and scene 35.5 / 60.3 / 70.6 ms. These are consecutive synthetic calls to the next canvas write in one headless browser, excluding linked delivery, display and device latency.

Next priorities are reducing sustained scene cost under load, testing linked timing with a busy controller and refining the winter branch forks in motion. Keep shots and generated test media out of git. Device denial is simulated, with no camera or microphone access.

## Willow silhouette and low-sun bark

Inspected the full scene and transparent portrait in Chromium. The crown had read as a nearly even dome; deterministic lateral skew and strand-length variation now make the shoulders trail unevenly while retaining connected branches. Added a narrow, sun-facing bark glint blended into the existing grain, fading with the bare season. The willow review's suggested gravity offset was rejected because it depended on screen height rather than branch length and would move lower joints; its proposed rim faced away from the stated sun.

Paint and driver suites passed. Browser smoke passed with synthetic signals/video and a denied-device stub; no camera or microphone was opened. Alpha remained clear at the cutout corner. In one 40-update Chromium run, signal-to-canvas-write was 18.0 / 19.5 / 23.0 ms median / p95 / max for overlay and 22.8 / 28.6 / 35.1 ms for the scene. The browser view shows a less regular canopy and warmer connected bark. Local inference at `127.0.0.1:8020` was unavailable, so no model-generated suggestions were used.

## Articulation, sway and leaf fall

Reviewed the untrusted willow-02 suggestions against the renderer and frame strips. The branch-junction claim did not match the code: the X-dependent pose transform is shared by branch points, strand anchors and petioles, and limbs are drawn over petiole bases. Kept that attachment method. Changed strand sway to build with depth and added about four frames of phase lag at strand tips at 30 fps. Gave falling leaves stable per-leaf release, speed, gust and tumble values so a replay remains exact while leaves release and drift independently.

Inspected the full transparent portrait through an eight-frame sway strip and a leaf-shed strip, then checked an extreme tilt over cream, ink and colored video bars. A 30-step shed strip repainted byte-for-byte; neighboring steps changed 0–215 pixels with 27 distinct step sizes. The 30-frame gust strip changed 3,762–13,916 pixels between adjacent poses. Checked three voice backdrops, eight extreme yaw/tilt and season combinations, pinned roots and alpha edges in the local JS renderer. No camera or microphone was opened. The local text inference endpoint was not listening; review was direct and visual. Browser automation was unavailable in this pass.

Next: inspect the tuned response in a browser with live frame capture under slow and gusty wind, and revisit the branch junctions at native overlay scale.

## Voice, expression and tracking controls

Added direct yaw and tilt sliders plus a center action so tracking has a visible fallback beside drag and arrow input. Adapter signals are clamped at the page boundary. Microphone stop, browser suspension and track end leave the voice slider and Space active; RMS accumulation now uses a bounded typed-array loop. Tests cover voice ramps, simulated denial and recovery, held-smile bloom and release, tracking loss and reversals, immutable input, and numeric-only replay.

The local Node REPL exercised the driver transitions without device access. Across 60 synthetic paint frames, pure JS paint time was overlay 40.3 / 59.3 / 85.5 ms and scene 41.0 / 50.5 / 66.4 ms median / p95 / max. These measurements omit browser scheduling and canvas writes. The shell has no Node executable, so the repository Playwright check and end-to-end canvas latency could not run. The local inference endpoint at `127.0.0.1:8020` was not listening.

## Overlay alpha and replay layout

Checked the untrusted review against the canvas API and source. `putImageData` replaces pixels instead of blending them with the prior canvas, so the proposed stale-background fringe did not reproduce. The linked view intentionally has no independent clock and holds its last frame when the controller pauses; it redraws on each accepted pose and layout update. Added a light/dark/video-color pixel plate regression for raw alpha replacement and a replay layout snapshot. Version 2 phase logs now store scale, anchor, water and effects, restore them on replay, and retain version 1 compatibility. Backdrops and local video stay out of logs.

Inspected a three-plate render at 2× and found no edge fringe; dry silhouette connectivity, pinned roots, signal response, bird poses and season checks still pass. Driver tests (11) and paint tests (7) pass under local Node 24. Chromium smoke is blocked because the available browser lacks runtime libraries including `libglib-2.0.so.0`; its updated replay and in-browser alpha cases are syntax-checked but not executed. The local inference endpoint refused the connection. No camera or microphone was opened.

Next: run the browser checks in an environment with Chromium’s shared libraries, inspect linked resize at phone scale, then revisit the reflection edge at native pixel size.

## Seasonal atmosphere and water study

Inspected the full scene and enlarged canopy, root and lake crops. The review’s proposed fourth season was based on a stale read: the renderer already interpolates three palettes through the winter ramp. Its depth-scaled horizontal wave warp was already present too; per-channel offsets would make colored fringes on the crisp pixel reflection. The valid sky concern was only partly right: winter already tinted the landscape, but the cached backdrop made that a flat wash.

Added a repeatable 144-second dusk-to-dawn light arc from local phase time, with a warmer horizon, cooler upper air, and season-aware water tint. Increased deep-water breakup slightly while keeping the near-root reflection bright and legible. Checked four full-scene combinations (spring/winter at dusk/dawn) and zoomed crops; dawn changes 48,149 sky pixels and 22,952 lake pixels in the sampled frame. Added regressions for sky and water color transitions and for time-independent transparent overlay output.

Next: inspect seasonal transition cadence in a browser with Chromium’s shared libraries and review whether the slower ambient cycle feels right during a long idle session.

## Expressive response and replay

The untrusted pass 06 review correctly identified shock as a one-frame state. I gave it a numeric 0.72-second decay envelope, then routed that envelope into a shared canopy lift, outward flare and damped tremor. The event also starts the existing staggered leaf fall. The smile review was directionally right, but its proposed 120-frame alternating test is too short to finish the 1.1/s bloom ramp; extending it to 180 frames reproduces threshold chatter and reaches full bloom. Release below 0.35 closes the hold entered at 0.55. The review’s third replay claim was cut off mid-sentence, so there was no complete claim to verify; saved phase rows already include the filter state.

Local Node REPL checks passed for a one-frame pulse remaining positive across 60 updates, exact continuation from a saved pulse, alternating smile thresholds opening all blossoms, clear release, and layout replay. The full driver and paint test modules also executed without assertion errors. A surprise overlay changed 27,542 pixels in the sampled pose while preserving the pinned root band. I inspected the calm/startle pair at native portrait scale and increased the first recoil after the initial comparison looked too subtle. Warm paint-only samples across 60 calls measured overlay 38.4 / 39.7 / 42.6 ms and full scene 40.6 / 42.6 / 44.9 ms median / p95 / max. These exclude scheduling and canvas writes. Existing perch placement shares the modified pose transform, and the paint suite includes settled visitor silhouettes across season and lean combinations.

Changed the startle control copy to name the emotion and raised control hit areas to 44 px for touch use. Local browser automation and Chromium are unavailable here, so responsive layout and end-to-end frame pacing were not exercised in a browser. The local inference endpoint refused the connection. No camera or microphone was opened.

Next: inspect the responsive controls and the startle cadence in Chromium with the missing runtime libraries, and measure sustained canvas-write pacing under a full scene and linked-tab load.

## Morning release pass

Reviewed the untrusted pass 07 notes against the README and source. Removed its duplicate yaw/tilt range sentence and put a direct-control URL beside the full-scene and transparent launch links. The visitor warning understated the FNV-1a hash: a known name can be guessed from a log, so the wording now says so. Node 24 remains the reproducible project test version documented at the repository root; the suggested Node 20 widening was not verified. The Firefox scheduling concern is plausible but untested here, and the 72-second continuity suggestion was cut off; the page promises repeating input choreography, not a seamless full-state loop.

Rendered and inspected the full dusk scene and a transparent overlay in a leaned, voiced, smiling, startled visitor pose. In seven consecutive synthetic signal phases the overlay changed 11,099–22,441 pixels per frame and retained 1,837 partial-alpha pixels around water/reflection. Driver and paint test files passed through the local Node test runner (13 + 8 cases); `check.cjs` passed syntax parsing. The shell has no Node executable and Chromium’s prior environment failure is still unresolved, so the browser smoke and Node 24 CLI commands were not run in this pass. No camera or microphone was accessed; local inference remained unavailable.

Next: run the documented Chromium smoke in an environment with its shared libraries, then verify the Pages launch URLs after an authorized publication.

## Local performance and recovery · 29 December 2026

The first layout regression lost the dry cutout on reverse seek. Version 3 now carries validated layouts with the phase rows. A continuous adapter also woke a paused portrait. Pause and replay now hold ownership until a deliberate switch. IndexedDB interruption testing uncovered a second abort after a failed append. The shelf now reports the failure and leaves the previous committed prefix playable. A deletion check caught a stale option after the success message, so confirmation follows the shelf refresh.

Reproduced with Node 24 and Chromium 159 using the README commands. The driver and painting suites passed all 22 cases. The local browser harness intercepts requests, supplies synthetic Web Audio and video, and checks missing and late permission, loss, pause, recovery, cross-connection deletion, repeated checkpoints, clock rollback and blocked storage. The screenshot check decodes a real transparent Chromium capture and bounds all visible pixels to the selected lower-left area. Inspected the desktop portrait, the small-screen controls and the shelf. Aligned the readouts and kept the stage visible while reaching the shelf.

For 40 alternating adapter inputs each, one run measured 17.6 / 27.5 ms median / p95 to canvas write in transparent mode and 22.4 / 40.5 ms in the full scene. The next animation callback arrived after 34.2 / 50.9 and 45.4 / 74.6 ms respectively. Another run reached 193.1 ms p95 to canvas write in transparent mode on the shared machine. These are scheduling samples, with no physical device, scanout or sustained frame-rate claim.

The final browser run reopened the saved daily visitor pose pixel-for-pixel, recovered 121 frames after navigation and exported a 27,843-byte log. Wet and dry seeks matched after reload and the last frame matched after JSON reimport. The 1360 × 800 dry capture had 142,528 nonzero-alpha pixels inside the selected footprint and zero outside.
