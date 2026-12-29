# Independent LFB1 decoder

This Python 3.9+ standard-library implementation uses the [LFB1 specification](../media/LFB1.md) and the North Mole and Reed Light input files. No player, compiler, SDK code or generated decoder tables are required. The specification supplies North Mole's expected checksums and events. Reed Light exercises internal consistency only. Synthetic programs cover cases including wraparound, occlusion, invalid spans in unreachable poses and the aggregate cell limit.

From the repository root, run the tests and render North Mole.

```sh
python3 -B -m unittest discover -s sdk/independent -v
file=experiments/living/lifeblood/programs/north-mole.qfp.gz
python3 -B sdk/independent/lfb1.py "$file" --sample 288 --crop 1 0 16 12 --size 96 48 > /tmp/mole.rgba
python3 -B sdk/independent/lfb1.py "$file" --phases 2/5 0/1 --events
```

The first command after setting the path writes 18,432 bytes of tightly packed RGBA8 with CRC-32 `3e76b300`. The last prints `passing-light`. Event output contains one active name per line in file order. It is empty when no event is active. Invalid input exits with status 2.

## Python API

With `sdk/independent` on the Python import path, use the following calls.

```python
import lfb1

p = lfb1.load("experiments/living/lifeblood/programs/north-mole.qfp.gz")
pairs = list(p.resolve(288))
pairs[1] = (0, 1)
frame = p.draw(phases=pairs)
assert p.events_at(phases=pairs) == ("passing-light",)
assert p.mask(phases=pairs) == 1
layers_at_origin = p.stack(0, 0, phases=pairs)
```

- `load(path)` recognizes bare LFB1 and gzip by content. `decode(raw)` accepts immutable, already decoded LFB1 bytes. Both validate the entire program before returning. Decode PP01 or LFD1 separately. The decoded length limit is 33,554,432 bytes.
- `draw`, `events_at`, `mask` and `stack` take an unsigned 64-bit sample, default zero. An explicit `phases` sequence replaces the sample calculation. Supply one integer pair per clock in file order, with `0 <= n < d <= 4294967295`. The caller owns clock names and any signed wrapping. To replace a subset, edit a copy of `resolve(sample)` as above.
- `draw` returns new bytes. Optional `crop=(x,y,w,h)` defaults to the full frame. Optional `size=(columns,rows)` defaults to the crop dimensions and is capped at 3440 by 1440. Optional `palette` contains opaque integer inks in 0xffBBGGRR order, background first and then one per layer. The evaluator paints the whole frame before sampling the viewport.
- `mask` returns the event bits and `stack(x,y)` returns all covering layer bits at an original frame coordinate, including hidden layers. Bit zero denotes the first record in each case.
