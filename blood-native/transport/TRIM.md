# Hidden paint

An [LFB1](../../sdk/media/LFB1.md) program stores every pose of every layer in full, including cells that a later
layer always covers. `trim.py` drops or reshapes that paint when it makes the pack smaller. The picture does not change.

## Definition

**Turn.** A host may give any clock any fraction `n/d` of a turn, including a clock whose step is zero. Two turns are
equivalent when they select the same slot in every layer on that clock. Every class contains one of the fractions
`j/P`, for `0 <= j < P` and P the pose count of a layer on that clock, so those fractions reach all classes. The
earliest turn in a class is such a fraction, because a class starts where some layer changes its slot.

**Hidden.** A cell of a layer is hidden when, at every turn that selects its pose, a later layer on the same clock or a
later fixed layer covers it. Layers on other clocks never count, because a host may hide any clock. For a fixed
layer, only later fixed layers count.

**Free.** Painting or not painting a hidden position changes nothing, so the pass may do either.

**Kept.** For any turns and any set of hidden clocks, the topmost layer at every cell is the same before and after.
Inks, clocks, events, layer order and pose counts keep their words. Recolouring a layer therefore still works.

**Why one clock at a time is enough.** Draw only clock k and the fixed layers, and call the topmost layer at a cell
`top(k, turn)`. Later layers cover earlier ones, so the topmost layer of any full picture is the largest `top(k, turn)`
over the clocks that are shown. If every `top(k, turn)` is unchanged, so is every combination.

**Not kept.** A stack query lists covered layers too, and its answer can change. Keep the original program as the
source, and trim only published editions.

## Use

From the repository root, with Python 3 and nothing else installed:

```sh
python3 blood-native/transport/trim.py input.qfp.gz output.qfp.gz
python3 -B blood-native/transport/test_trim.py
```

The input may hold LFB1 or LFD1. The output is the smallest gzip member found, trimmed or not, and is never larger
than the input. The command refuses to overwrite a file and writes nothing when the input is invalid.

Each layer is stored in whichever of three forms compresses best: as it was, with hidden runs dropped and hidden gaps
closed, or with rows repeated from the previous pose where only hidden cells differ. No form stores more runs than
the original.

## Results

`small` is [LFD1](README.md) with `lfd.py small`. Trimming starts from the same program.

| Work | small, bytes | trimmed, bytes | change | runs before | runs after |
| --- | ---: | ---: | ---: | ---: | ---: |
| North Mole | 1,391 | 1,382 | −1% | 574 | 532 |
| Reed Light | 4,231 | 4,231 | 0% | 5,130 | 5,130 |
| Last Ferry | 4,642 | 4,440 | −4% | 8,339 | 8,088 |
| Glasswater | 9,915 | 7,881 | −21% | 12,024 | 9,195 |
| Last Collection | 6,324 | 5,069 | −20% | 8,790 | 6,019 |
| Letter 357 | 4,104 | 3,665 | −11% | 6,584 | 4,290 |
| Which Letter | 11,432 | 7,694 | −33% | 66,334 | 33,522 |
| Gate demo | 10,662 | 8,418 | −21% | 12,515 | 9,395 |
| Waterfall, Drift edition | 909,915 | 879,820 | −3% | 659,819 | 608,154 |

Layered drawings gain most. The waterfall's four clocks own separate pixels, so only gaps between its inks close. It
takes 11 seconds and 190 MiB; the others take under two seconds.

The native Blood player streamed 300 samples, seven ticks apart, of every work above except Reed Light and the
waterfall. Each stream was identical before and after. The waterfall was compared with the
standalone reader at every turn of each clock.
