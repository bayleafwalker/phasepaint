# Flash bound: definitions

Input is a decoded LFB1 program ([format](../../sdk/media/LFB1.md)). `hz` is header word 3.
All clocks run on the default schedule. A host that supplies its own turns is outside this result.

**Luminance.** `L = 0.2126 R + 0.7152 G + 0.0722 B` in float64, each channel `c/255`
linearized with `v/12.92` when `v <= 0.04045`, otherwise `((v+0.055)/1.055)^2.4`.

**Window.** Window `t` holds the `hz + 1` samples `t .. t+hz`, a closed second. Samples wrap at the
joint period J, the least common multiple of `D/gcd(D,S)` over the clocks (a zero step contributes 1).

**Transition.** Samples `a < b` qualify when `|L(a)-L(b)| >= 0.1 - 1e-12` and `min(L(a),L(b)) < 0.8`.
The two samples need not be adjacent, so a slow ramp counts once.

**Transitions in a window.** The largest k for which samples `s0 < s1 < ... < sk` exist in the window,
each consecutive pair qualifying and the direction of change alternating. A pixel **fails** at t when k > 6.

**Exact result.** Over all t in `[0,J)`: the largest k at any pixel with a witness `(t,x,y)`, and the
largest number of pixels failing at one t with a witness t.

**Structural bound.** For a pixel p and clock c, `N(c,p)` is the largest number of sample steps
`u -> u+1` inside any window at which the set of layers on clock c covering p changes. `bound(p)` is the
sum over clocks. Each transition needs at least one such step, so k never exceeds `bound(p)`, for any inks.
A layer lying below a fixed layer that covers p may be ignored.

Red flashes, spatial patterns, viewing geometry and display response are outside both numbers.
Neither is a certificate of photosensitivity safety.
