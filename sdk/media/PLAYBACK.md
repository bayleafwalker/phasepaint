# Portable CPU playback bounds

These optional queries take a valid edition and a matching PR01. Return
integer counts and a scope string. All profiles report outputBytes equal
to four times the output area. Count packed RGBA8 bytes. Exclude row
padding, working memory, transfer and presentation. Work counts describe
the reference operations and cannot predict elapsed time.

## Scene bounds

For LFB1 and expanded LFD1, count all stored poses, including unreachable
ones. For each pose count run pairs R and sum their exclusive lengths W.
Report scope `scene` and the following values for either query.

* maxSpans sums each layer's largest R.
* maxSourceWrites adds the source area to the sum of each layer's largest W.
* maxWakeEdges adds twice the event count to the pose counts of layers
  with more than one pose.
* maxWakeSpans sums twice R for every pose of those moving layers.

For QFP1 and expanded QFP2 use scope `scene`. Let T count tracks,
G count displacement groups and R count displacement runs. Absent
displacement sections give G and R equal to zero.

* maxSpans equals R.
* maxSourceWrites is the draw bound defined in QFP.md, including the two
  plate copies and peak command cost.
* maxWakeEdges equals (T + G + 1) × 384.
* maxWakeSpans equals (T + 384) × 30 + R.

### Optional compact QFP policy

The receiving host may specify maxGridPixels (1 through 131072) and,
only with that limit, maxGridStrips (1 through 64, default 1). Both
are integers. Neither travels in PR01. For each candidate take the
minimum of crop and output on each axis to obtain columns and rows.
Set lines = floor(maxGridPixels / columns). Reject the candidate when
lines × maxGridStrips < rows. Partial rows cannot span passes.

For maxGridStrips > 1 include gridStrips = ceil(rows / lines) in the
policy-specific estimate and charge maxSpans = R × maxGridStrips
even when this particular view fits in one pass. Each pass may inspect
all runs. Output pixels belong to one pass each and wake queries operate
on the entire camera once. Leave the other counts unchanged. A reader
may skip irrelevant groups without reducing the portable upper bound.
Always sample with the original camera and global pixel centres.

## Panoramic bounds

For PN01 report writes and edges as described in PN01.md. A frame
query uses scope `request` and the supplied sample. A playback query
uses scope `playback` and covers every sample at the specified camera,
destination and holds. Charge the clear once, then evaluate direct,
reflected and overlay passes. Include the same horizontal mirror reach
of twice the amplitude even when the ripple clock is held.

For playback replace each moving group's translation with the axis-aligned
extrema of all its path knots. Keep the exact translation for static
groups, held clocks and periods of one. Use the resulting swept bounds
for horizontal rejection and vertical row counting. Cap the row count
at ceil(original shape height × output height / viewport height). Use
the original shape width in the per-row charge. This counts contributions
that may occur at different times. Reject if writes exceed 320,000,000
or edges exceed 12,000,000. A rejected playback bound does not imply
a specific frame will exceed either limit.

## Fitting

Validate the original request first. Preserve its exact sample, crop,
edition and held fractions. Try both output sides at each scale from
16/16 to 1/16 in steps of 1/16, then 1/32, 1/64 and so on through
1/4096. Multiply the original extent by the scale, round to nearest
with ties upward and clamp to at least one. Check each distinct grid
independently. Smaller grids may hit thin features missed by larger ones.

Return the canonical PR01 for the first candidate whose playback bound
meets every inclusive ceiling. Reject when none fits. The corpus uses
an outputBytes ceiling of 4096 with the profile work limits.
