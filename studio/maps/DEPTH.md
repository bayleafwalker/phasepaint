# Depth in a painting that can be replayed

**Design proposal, 29 December 2026.** Give the artist a camera that can lean past a branch and reveal a lit window. A flake passes behind the branch, then in front of the window. Snow on the branch stays attached. The window casts the same changing light on the water whether we arrive by scrubbing or playing forward.

Use depth in three places. A static view can use depth to choose which surface receives an effect. A moving view needs separate surfaces and paint behind their edges. A rotating object can use actual geometry while the rest of the picture stays layered. All three can share the same named phases.

## What already works

The [map compiler](paint.py) uses a relative depth field to clip weather. Larger values mean nearer surfaces. Its base PNG already contains everything visible from one viewpoint. Moving a tree by copying its visible pixels would leave the original tree on that base. A depth field alone cannot say what lies behind it.

The [LFB1 reader](../../blood-native/life/program.blood) paints ordered opaque spans from held poses, with one clock per animated layer. Its [Wasm interface](../../experiments/living/lifeblood/program.mjs) accepts a sample number. There is no live camera parameter or depth buffer in that interface. The Orchard has a separate shader path with [painted surfaces](../../experiments/tidebook/pigments.glsl) and [reflection rays](../../experiments/tidebook/currents.glsl). The camera, backing layers and imports below are proposed work. The numeric example is an executed geometry check.

## Editable scene representation

Borrow two ideas from image-based rendering. [Layered Depth Images](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/Shade-SG98.pdf) retain more than one surface along a viewing ray. [Multiplane images](https://arxiv.org/abs/1805.09817) organise imagery on planes seen from a reference camera. For pixel art, store connected cutouts together and add sparse backing patches only where another view or pose can reveal them. This is an authoring design. Neither paper establishes the fidelity or performance of this adaptation.

| Editable data | Meaning and use |
| --- | --- |
| Reference camera and allowed motion | Original canvas, crop, signed integer camera range, zoom range and a reference plane. Preserve the centre view as the artist's composition. |
| Surface ID and transform parent | Stable identity for each independently movable subject. A trunk, its canopy and an attached lantern can have separate motion while sharing translation. Split interwoven branches at actual crossings. |
| Local colour, coverage and phase | Cropped ink indices, binary silhouette and phase offset per covered texel. Keep palette choice, light response, motion and snow attachment in the same local coordinates. |
| Depth and parallax | Use an explicit far-to-near order with a stable tie break. Store the per-surface camera shift as a signed rational. Allow relief within a surface for shading. Keep depth rank and physical distance distinct. |
| Backing and provenance | A rear surface owns the newly revealed paint. Give patches colour, coverage, material and phase, including any previously hidden water. Mark source, model proposal, artist edit and unresolved coverage separately. |
| Relationships | Record occludes, rests on, reflects and casts onto as typed links. Pose dependencies and render order are separate. A cast shadow can depend on a foreground object but draw on an earlier surface. |

Use [exact masks and joints](../../experiments/living/MASKS-AND-JOINTS.md) for movable parts where they fit. In an editor, selecting a pixel should show the visible owner, any surfaces below it, each contributing phase, and the source of the hidden paint. Changing a depth label should leave hand-painted corrections intact and mark dependent visibility masks for regeneration.

## Camera and the paint it exposes

For lateral motion, let `c` be the camera displacement in reference pixels. A surface with rational gain `g` moves by `round(-c × g)`. Use a symmetric integer rule for ties, such as half away from zero. A zero gain pins the horizon. A foreground gain of one moves left by a pixel for every pixel the camera moves right. For a calibrated perspective camera, translation depends on inverse distance. A useful reference-plane form is `-f × T × (1/Z - 1/Zref)` for focal length in pixels and a sideways camera translation T in the same units as Z. An ordinal painting needs only the artist's gains.

Round once per rigid attachment group. Add local held motion, then apply the same parent transform to attached features. Snap from absolute inputs each frame so reversal does not accumulate error. A camera slider is bounded and has two distinct endpoints. Mapping its far end to a wrapped clock phase of one would jump back to the start. Use signed input or a finite view index. A cyclic camera track can select such indices independently of wind and daylight.

For each allowed view and pose, project the desired viewport into each surface's coordinates. Subtract coverage from nearer opaque surfaces. Union the required rear texels across those states and subtract already painted coverage. The remainder is the artist's reveal mask. Include the outer canvas margins and any reflected view. With many inputs, conservatively expand each silhouette by its attainable displacement and inspect uncertain intersections more closely. Combining only the most extreme poses can miss a hole that opens midway through a gesture.

### A checked example

A foreground branch hides columns 15 through 44 of one row. The branch moves with gain one and the rear plate with gain one quarter. Wind adds up to three pixels in either direction. A camera with 17 lateral positions and seven wind offsets gives 119 combinations. For this shape the exposed intervals are 15 through 23 and 36 through 44. Painting eight columns behind each edge leaves two holes. Nine columns on each side cover every exposure. The remaining twelve columns stay hidden for this declared range.

Run with Python 3. The example uses logical pixels and no renderer.

```python
from itertools import product

branch = set(range(15, 45))
needed = set()
for camera, wind in product(range(-8, 9), range(-3, 4)):
    quarter = (abs(camera) + 2) // 4
    rear = -quarter if camera >= 0 else quarter
    relative = -camera + wind - rear
    needed.update(branch - {x + relative for x in branch})

def holes(margin):
    painted = set(range(15, 15 + margin)) | set(range(45 - margin, 45))
    return needed - painted

assert len(needed) == 18
assert holes(8) == {23, 36}
assert holes(9) == set()
```

This covers one straight silhouette under horizontal translation. In a real canopy, holes between leaves can reveal more than the outer edge suggests. Use the actual masks to compute the union. Show unresolved regions in the editor and offer a smaller supported camera range while they are being painted.

## Frame evaluation and export

1. **Resolve a snapshot.** Read the camera and the named phase ratios once. Evaluate local joints, then their parent transforms. Derive a moving object's reflected position from this same state.
2. **Resolve visibility.** Compose distant sky, distant weather, ridge, valley weather, window, tree and near weather in depth order. An opaque texel wins equal-depth ties against falling particles. A window may have a separate interior and glass glint. Drive snow deposits with the receiving surface and falling particles with world coordinates. Clip falling snow against the current pose. Reusing the original screen-space depth mask leaves an invisible tree at its old location.
3. **Resolve colour.** Use the visible texel's own phase, normal, exposure and material. A palette highlight should travel along the branch as it moves. Keep emissive glass separate from diffuse surfaces. Evaluate a reflection at the same instant, then apply the water's ripple phase. Avoid feeding reflected pixels back into their own source.
4. **Invalidate the right area.** Include old and new projected bounds, revealed backing, receiver shadows and reflected footprints. An edit behind a solid foreground surface can still appear in the water. During a large camera move compare a full repaint with the cost of updating many small regions.

For existing players, export a fixed camera or a scripted path. Bake the path into the affected poses wherever their joint timing and the [program bounds](../../blood-native/life/README.md#program-contract) permit. Independent camera and wind controls cannot be represented in general by a single LFB1 layer clock. A short set of precompiled views can share an absolute sample in a host adapter. Avoid restarting the timeline when changing views. The adapter must supply the same sample and leave event delivery with a single owner.

For live parallax, extend the [phase-driven playback design](../../NEXT.md) with an optional table binding surface groups to span ranges and rational camera gains. At draw time, choose the ordinary pose and shift its runs in signed coordinates. Intersect each run with the destination row before converting to an unsigned pixel offset. Repaint in stable depth order. Store backing outside the reference crop in local coordinates so it survives indexing. A versioned profile needs bounds for these local rectangles, gains and camera inputs. Keep a fixed-view export readable by today's players.

### When the subject needs true 3D

A lantern turning far enough to reveal its side panels merits a small textured mesh. Use the same named phase to turn the mesh, choose a flicker pose and illuminate the room. Keep one orthographic reference camera aligned to the painting. Bake hidden faces, material IDs, coverage and local texture coordinates into a finite set of views for portable playback. Colour cycling can then follow the same painted face across views. With arbitrary camera rotation, use an optional depth-tested renderer and sample the palette in object space. Match its projection and occlusion against the baked reference at the supported viewpoints. Cross-device pixel equality for that separate path remains to be demonstrated.

For a landscape, a depth mesh can connect neighbouring texels within a continuous slope. Cut the mesh at silhouettes so foreground rocks cannot stretch into the sky. Supply backing surfaces at the cuts. Where a large walkaround needs evidence for new faces, author the geometry or capture additional permitted views. [Local Light Field Fusion](https://arxiv.org/abs/1905.00889) describes combining nearby multiplane representations from several views. [3D Gaussian Splatting](https://arxiv.org/abs/2308.04079) offers a separate multi-view reconstruction route. Both could supply offline reference views. Keeping their learned representations offline preserves direct control over silhouettes, editability and runtime size.

## Offline models and artist control

Use the current horizon and connected-colour proposal as an editable baseline. A monocular model such as [Depth Anything V2](https://arxiv.org/abs/2406.09414) can propose relative depth. Fit its orientation and ordering to marked foreground and background anchors. Hold rigid structures at one camera gain unless the artist splits them. Inspect disagreements at windows, arches, thin fronds and reflected skies. A surface normal can change the light on a roof without implying where the roof is in space. The [existing normal-based lighting study](../../experiments/directions/README.md#3-simulated-light) illustrates this separation.

For missing paint, give an offline completion tool the rear material, original palette, neighbouring texture, reveal mask and protected regions. [Shih et al.](https://openaccess.thecvf.com/content_CVPR_2020/papers/Shih_3D_Photography_Using_Context-Aware_Layered_Depth_Inpainting_CVPR_2020_paper.pdf) describe locally completing colour and depth around discontinuities. Save a generated patch once and let the artist correct it. Mark inferred surfaces explicitly. The source picture cannot confirm their appearance. Use only cleared inputs for training and compare suggested masks with hand corrections on withheld paintings. Record correction time, silhouette errors and any changes to protected paint.

## Cost and visual review

At 1720 × 720, one dense byte map costs 1,238,400 bytes. A four-byte colour buffer takes 4.72 MiB. At 3440 × 1440 that buffer takes 18.90 MiB. At the [Orchard's virtual extent](../../experiments/tidebook/BRIEF.md) one dense byte map alone takes 1,981,440,000 bytes. Keep sparse backing and cropped planes in the source. Page visible tiles with overscan for camera and pose reach. Keep the camera and noise origin in world coordinates. A hidden patch covering 5% of the smaller canvas with one index and one coverage byte costs 123,840 bytes before metadata and compression. These are storage calculations, not measured frame rates.

Review the centre composition, newly exposed strips and full moving picture together. Save the input snapshot and first incorrect owner at each failure. Inject a missing backing column, a snow layer on the wrong side of a branch, a reflected lamp delayed by one pose and a palette phase anchored to screen space. Compare forward playback, direct seek and reverse replay at identical states. Watch at fit and at native pixel scale through pan, pause, gust, snowfall and sunrise. Inspect the middle of any crossing as carefully as its endpoints. Use these findings to guide the next revision of the painting, maps and renderer.
