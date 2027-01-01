# Hidden paint

An [LFB1](../../sdk/media/LFB1.md) program stores every pose of every layer in full, including cells that a later
layer always covers. `trim.py` drops or reshapes that paint when it makes the pack smaller. The picture does not change.

## Definition

**Turn.** A host may give any clock any fraction `n/d` of a turn, including a clock whose step is zero. Two turns are
equivalent when they select the same slot in every layer on that clock. Every class contains one of the fractions
`j/P`, for `0 <= j < P` and P the pose count of a layer on that clock, so those fractions reach all classes.

**Hidden.** A cell of a layer is hidden when, at every turn that selects its pose, a later layer on the same clock or a
later fixed layer covers it. Layers on other clocks never count, because a host may hide any clock.

**Free.** Painting or not painting a hidden position changes nothing, so the pass may do either.

**Kept.** For any turns and any set of hidden clocks, the topmost layer at every cell is the same before and after.
Inks, clocks, events, layer order and pose counts keep their words. Recolouring a layer therefore still works.

**Why one clock at a time is enough.** Draw only clock k and the fixed layers, and call the topmost layer at a cell
`top(k, turn)`. Later layers cover earlier ones, so the topmost layer of any full picture is the largest `top(k, turn)`
over the clocks that are shown. If every `top(k, turn)` is unchanged, so is every combination.

**Not kept.** A stack query lists covered layers too, and its answer can change. Keep the original program as the
source, and trim only published editions.
