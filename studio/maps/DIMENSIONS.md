# Independent time and colour dimensions in a painted scene

**Let the artist turn one dial at a time.** Freeze a wave halfway up the quay, move the sun through sunset, then turn the water's shimmer through a full cycle. The crest should stay against the same stone. The sunset should change its ink. Releasing the wave should move the highlight with the crest.

The design below gives a canvas as many controls as its materials need. Each material declares which controls affect it, so most edits touch only a small part of the picture. The measurements use the existing Orchard keyed painting. The general authoring and playback interfaces are proposals.

## What a dimension means

| Input | Domain | What to keep editable |
| --- | --- | --- |
| Location | Integer canvas pixels, optional surface and depth | Mask, occlusion order, local coordinates and where a reflection samples its source |
| Motion | One named turn per independent gesture | Held pose, joint path, wind response or displacement |
| Colour pattern | Separate turn, plus a local starting phase | How a glint travels along the surface, even while the surface rests |
| Light | Cyclic day with irregular colour keys | Arrival time, shadow, emissive and reflected ink families |
| Weather | Discrete regime, optionally a separate bounded intensity | Cloud cover, precipitation bands, wetness and snow visibility |
| History | Explicit event or visit state | Seed, occurrence and saved inputs needed to reconstruct the scene |

Time is one way to select the coordinates. A scrubber or performer can supply the same snapshot. Use [exact rational phases](../../experiments/living/phases.mjs) for turns. A bounded intensity of one means full strength, while a phase of one wraps to zero. A weather label has no numerical distance from another label. Keep these distinctions in the editor and training data.

For each visible layer, resolve surface coordinates and coverage at its motion pose. At the resulting local point read an ink family and phase offset. With a 16-cell row and an offset in whole cells, select `(offset + floor(16 × shimmer)) mod 16`. Interpolate the two adjacent day palettes for the current weather **before rotating the row**. A reflection can reuse the parent surface, pose and light with a separate distortion field. A world-space cloud shadow samples world coordinates even when a leaf moves through it. A moving mask needs the revealed background painted underneath.

## Represent only the interactions that matter

A full tensor would assign a colour to every combination of pixel, pose, light, shimmer and weather. Use the tensor as a description of possible queries. Store it as smaller pieces.

- **Exact spatial maps.** Keep coverage, depth order, painted locks and ink IDs discrete. Keep an object's phase anchors in its local grid. Use the same transform for attached snow, branches and their masks.
- **Small tables.** A day × weather table supplies the keys for each ink. A wind × wetness table might change the amplitude of the glint. Use a constant for unused axes. If the combined effect of wind and wetness differs from adding their separate effects, store that difference on the affected material.
- **Sparse exceptions.** Store an explicit override for an unusual combination such as a lightning flash on one pane. Key it by material and participating coordinates, with deterministic precedence and a single value per key. A painted lock takes priority over generated output.
- **Dependency tracking.** Mark a material dirty when its evaluated pose, palette entry or relevant exception changes. Include both former and current bounds, occluders, shadows and reflection destinations. Review the narrow joins first, then the whole composition. A uniform but incorrect tint can leave every boundary intact.

The [Orchard bank](../../experiments/directions/bank.mjs) already generates colour rows from a shared map. [Blood](../../experiments/directions/bank.blood) uses Q12 interpolation weights for those smooth colours. Keep pose decisions exact before rounding colour weights. The [LFB1 reader](../../blood-native/life/program.blood) gives each layer a fixed opaque ink and one clock for selecting spans. It cannot change that ink from arbitrary live axes today. The [native Orchard export](../../experiments/directions/export-day.mjs) bakes a particular route through the controls.

For independent control, retain the exact span reader. Give a separately versioned palette binding a stable ink ID, declared input names, keys, interpolation rule and program digest. Resolve the inks once per snapshot and mark colour-only changes dirty even if the pose stays fixed. For a shimmer on a moving surface, split local coverage by phase offset before transforming it. Track layer count and duplicated runs against LFB1's 64-layer limit. Where that expansion is large, keep an indexed surface or bake an explicit playback route. Report which axes the export retains.

## What the actual Orchard keys cost

The [keyed Orchard](../../experiments/directions/README.md#the-colour-of-a-day) has 860 × 360 one-byte ink addresses and 3 weather sets × 12 day keys × 212 RGB triples. The source stores **309,600 map bytes + 22,896 key bytes + 4 header bytes** before compression. Expanding even 16 synchronised shimmer positions for every weather and day key into full RGB pictures would take 534,988,800 bytes. That hypothetical grid samples just those positions. The compact source also uses procedural row generation and runtime address buffers.

I unfolded the key tensor into 36 rows of 636 channels, fitted a mean and signed 16-bit low-rank factors, then restored exceptional channels from the original values. At rank 8 the raw factor cost is `636 + 2 × 8 × (36 + 636) = 11,388` bytes. Restoring the 535 channels whose absolute error exceeded eight levels adds 1,605 bytes. **12,993 bytes** saves 9,903 bytes on the keys, about **3% of the entire uncompressed source**. This figure excludes headers for a new encoding. The 8-level setting illustrates a trade-off and can be changed. Preserve artist-selected colours exactly regardless of error magnitude.

| Rank | Factor bytes including mean | RGB channel RMSE | Worst channel error | Overrides | RMSE after overrides |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 | 6,012 | 6.835 | 97 | 3,163 | 3.523 |
| 8 | 11,388 | 3.126 | 68 | 535 | 2.064 |
| 12 | 16,764 | 1.791 | 20 | 167 | 1.503 |
| 16 | 22,140 | 1.060 | 14 | 31 | 0.980 |
| 36 | 49,020 | 0 | 0 | 0 | 0 |

All 36 combinations were fitted. Errors are in encoded 8-bit channel values with equal weight per entry. This measures reconstruction of the stored keys, leaving visual quality, unseen states, compressed transport and playback speed open. A small savings on this plate makes the more interesting use of factors **editing**. An artist could alter one shared illumination pattern, inspect its influence across weather sets and pin important exceptions. Learned factors can mix unrelated colours, so expose previews and named artist controls.

Reproduce from the repository root with Python and NumPy. The calculation uses integer accumulation and symmetrical nearest rounding on decode. A 16-bit override index is sufficient for these 22,896 channels. Larger tables need a different address scheme.

```python
import gzip, pathlib, numpy as np
p = pathlib.Path('experiments/directions/orchard.day.gz')
src = gzip.decompress(p.read_bytes())
assert src[:4] == b'PPD1' and len(src) == 4 + 860*360 + 36*636
a = np.frombuffer(src, 'u1', offset=4+860*360).reshape(36,636).astype('i8')
mu = np.rint(a.mean(0)).astype('u1')
u,s,v = np.linalg.svd(a-mu, full_matrices=False)
for r in (4,8,12,16,36):
    left = np.rint(u[:,:r]*s[:r]*16)
    right = np.rint(v[:r]*32767)
    assert max(abs(left).max(), abs(right).max()) <= 32767
    x = left.astype('i8') @ right.astype('i8')
    y = mu + np.sign(x)*((abs(x)+8*32767)//(16*32767))
    e = a-y.clip(0,255)
    # Each override stores a uint16 flat index and the original uint8 value.
    i = np.flatnonzero(abs(e)>8)
    restored = y.clip(0,255)
    restored.flat[i] = a.flat[i]
    assert abs(a-restored).max() <= 8
    print(r, mu.size+2*(left.size+right.size),
          round(np.sqrt(np.mean(e**2)),3), abs(e).max(), len(i),
          round(np.sqrt(np.mean((a-restored)**2)),3))
```

## Learning and review

Use the [adaptive converter](../../experiments/signals/adaptive.py) and [linked motion predictor](../../experiments/predict/) as separate controls. Train on cleared paintings and known phase sweeps. A single time series that always couples rain to night gives little evidence about clear nights or wet afternoons. Vary one axis at a time and then vary interacting pairs. Hold out entire paintings and combinations. Ask the model for editable phase offsets, material associations, palette factors or joint residuals. Record driver state for gestures with memory, such as a branch settling after a gust.

Three research precedents inform this design. [K-Planes](https://arxiv.org/abs/2301.10241) factors a multidimensional field into coordinate planes. Here six axes would allow fifteen pairs, but each material can declare just the pairs it uses. [TensoRF](https://arxiv.org/abs/2203.09517) combines compact vector and matrix factors. That suggests keeping crisp spatial masks intact while factoring the smoother colour response. [Fourier features](https://arxiv.org/abs/2006.10739) motivate encoding a cyclic input as sine and cosine of integer harmonics during fitting. These papers address learned fields and regression. The cost figures above come from a separate matrix fit on Phasepaint data.

For review, pin the geometry and vary shimmer. Then hold shimmer and move the geometry. Compare a reflected landmark to its source at both ends of a turn. Deliberately freeze palette updates while changing daylight at a fixed pose, swap two weather bindings, and shift one phase anchor by one pixel. Save the first differing coordinate, the input snapshot and a full-frame comparison. Check upstream and downstream changes after each independent map edit.

The existing [bank suite](../../experiments/directions/bank.test.mjs) checks the current implementation, including selected native clear-day seeks. Run `PLAYER=/path/to/phasepaint node --test experiments/directions/bank.test.mjs` with Node 24. For the proposed bindings, enumerate finite held-pose combinations within [the proof tool's work limits](../../experiments/living/phase-proof.mjs). Evaluate interpolation knots, wrap neighbours and targeted interior samples separately. A finite set of colour samples cannot certify every continuous blend.
