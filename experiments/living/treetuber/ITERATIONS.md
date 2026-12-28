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
