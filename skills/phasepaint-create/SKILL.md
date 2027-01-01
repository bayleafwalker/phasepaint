---
name: phasepaint-create
description: Compose a new Phasepaint landscape, prepare a still for palette cycling or design native-resolution procedural detail. Use for new scenes, art direction and plate preparation.
---

# Compose the painting around an event

Start with the intended display and one event the viewer can discover. Describe what changes, what receives the change and what stays still. A lighthouse sweep reaches broken water through the gaps between boats. At room scale a reader turns a page when the light reaches the window. Give the eye a quiet place to return to.

Use the user's source and art direction. When starting from scratch, propose or make original art. Keep source material, working masters and publication rights separate from the distributable scene. In an existing project preserve the current painting unless replacement was requested.

## Choose a grid before painting

Read the target checkout's scene contract. In [Phasepaint](https://github.com/bayleafwalker/phasepaint) there are two useful starting points.

- For the small native and browser player use an opaque 1720 × 720 plate at 12 ticks/s. Inspect `brief.md`, `scene.js` and `palette.js`. A 3440 × 1440 display can show two physical pixels per axis per painted pixel. Describe that as integer scaling.
- For deep zoom, use `experiments/giga/plate.frag` and `viewer.js` as a separate WebGL2 design. Write features in world coordinates with the same seed at every camera origin. Budget one bounded viewport. Tiny features should resolve into larger value groups at fit. Compare overlapping tiles at identical ticks. Record world size, rasterized size and saved asset size separately. This route needs its own host.

## Build the still

1. Block the sky, distant silhouettes, middle action and foreground as distinct value groups. Check a thumbnail in greyscale. Break tangencies between important silhouettes. Leave room for the entire sweep of sails, smoke, stalks and limbs, including at the frame edges.
2. Choose a dominant temperature and reserve a small contrasting accent for the event. Give each material a shadow, a local colour and a highlight. Keep related marks in clusters. Place sparse dither inside surfaces where the colour transition needs it. Keep moving silhouettes legible against both endpoints of their cycle.
3. For generated art, specify the aspect, framing, value masses, stepped edges, scale cues and occlusion gaps in the prompt. Work from the highest useful source. Crop once before tracing. With a supplied pixel plate preserve its grid. Test indexed variants on fine edges and gradients. The Sharp settings in `brief.md` are one example. Composite transparency over the intended background before indexing.
4. Save the original, final plate and crop transform. Trace on the final grid. Inspect actual RGB samples after quantization. Shared colours can connect unrelated materials. Separate those with spatial or authored masks. For a moving cutout, reconstruct a clean background underneath before adding the cutout back.

## Give the next pass a map

Record subject, visible bounds, pivot, protected sample, occluder, clock and reflected or cast light for each active region. Give small narrative details distinct poses and timing. For example, a reader turns a page, a sleeper stays seated, a lamp flickers behind a drawn curtain. Review the whole painting and one native crop of each important gesture before adding more detail.

For Phasepaint, use a copy or intended scene target when trying a new plate. Confirm its dimensions and opacity, then call `compile` on it. The starter loads only `scenes[0]` and has a single score. Adding a catalog row alone will not switch either host. A selector returning no hits or producing too many banks can fail even on a valid PNG. End with a viewable still or scene, the editable source and a short description of the grid and motion plan.

For examples of converting colour bands into apparent motion see [Canvas Cycle](https://www.effectgames.com/demos/canvascycle/). For bounded GPU allocation and readback tradeoffs see [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

For a single palette track, copy author/tide.blood and run `nix run .#paint -- check score.blood`. Follow author/README.md for the mask contract and pack build. Keep the score trusted because build executes it.

For a future one-pixel sway, plan separate left and right edge stencils, intact interiors and a clean background sample on both sides. Leave enough space between moving clusters to avoid borrowing a neighbouring leaf. Keep branch IDs and protected contacts alongside the plate. The paired-edge exercise in phasepaint-motion covers the animation and checks. For long-form work record each track's duration, the intended relationship to nearby events and the expected pose after an arbitrary seek.

## Start with an editable small scene

For a continuously animated pixel scene use the checkout's Studio API or phasepaint_discover. With Node 24 and npm dependencies, try a fresh name.

```sh
node studio/agent/cli.mjs discover '{"query":"snow","compatibleWith":["independent-clock"]}'
node studio/agent/cli.mjs generate '{"project":"night","recipe":"station","brief":"Last train through snow","flakes":15,"light":"#ffd08a"}'
node studio/agent/cli.mjs render '{"project":"night","mode":"loop","scale":5}' --binary > night.webp
```

The station recipe stores the brief and uses explicit parameters. Inspect the two clocks independently. For a different composition open a new project with your own Living v2 source. See studio/agent/README.md for structural creation and studio/agent/backing.md for a masked background request from a spatial stage.

For a supplied opaque PNG, follow `studio/agent/inputs.md`. Use `generate` recipe `plate` to retain editable inks and inspect the preview and error report. Resizing and palette reduction require explicit inputs. To move one region of a still, `lift` requests just the backing paint exposed across the path. Review the white pixels and protected rectangles. Repeat with the returned digest and full replacement PNG, then compare the staged poses. Save original files separately.

For a detailed example with masked paint, use recipe `night-train` and read `studio/agent/night-train.md`. Its editable scene keeps the waiting-room light, snow reflections, railcar and weather separate. The `platform` recipe has simpler geometry for learning bindings. Stage a `structure` edit to connect existing paint to light or add a layer. For an inferred mask, try `studio/agent/jobs/README.md` and inspect the submitted pixels before accepting. A `player` export is an offline HTML viewer. Keep a `bundle` with it so another session can continue the work.

Use `discover` for the public catalogue. For saved local materials add `scope:"all"`. Pass the card's `reference` as `material` in a `useMaterial` structure edit. Rebind the listed `inputs` and check foreground occlusion before acceptance. To transfer between workspaces, follow `capture` to export the actual paint. See `studio/agent/library.md` for an executable example.

Open example `last-reach` to see a transplanted headlamp shape break into glints on a river. The author combined the source geometry with local water motion and checked all 96 combinations of current and boat. See `studio/agent/rehearsal/README.md` for the receiving session and editable transfer.
