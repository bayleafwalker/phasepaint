"""Measure reference decoder projection against whole-plate composition."""
from pathlib import Path
from statistics import median
from time import process_time_ns
import request

ROOT = Path(__file__).resolve().parents[2]


def timed(draw):
    start = process_time_ns()
    result = draw()
    return result, (process_time_ns() - start) / 1e6


def compare(name, size=(137,55)):
    p = request.decode((ROOT/name).read_bytes()).program
    crop = (0,0,p.width,p.height)
    cold = None
    dense, warm = [], []
    for i, sample in enumerate([287, 0, 1, 287, 288, 384, 617, 2**64-1, 0, 287, 1]):
        def whole():
            return p._full(sample,crop,size)
        def projected():
            return p.draw(sample,crop=crop,size=size)
        if i%2:
            actual, elapsed = timed(projected)
            expected, baseline = timed(whole)
        else:
            expected, baseline = timed(whole)
            actual, elapsed = timed(projected)
        if actual != expected:
            raise ValueError(f"{name} sample {sample} differs")
        if i:
            dense.append(baseline)
            warm.append(elapsed)
        else:
            cold = elapsed
    print(f"{name}  whole {median(dense):.3f} ms  first {cold:.3f} ms  "
          f"cached {median(warm):.3f} ms  ratio {median(dense)/median(warm):.2f}")


if __name__ == "__main__":
    for fixture in ("experiments/longform/demo.qfp.gz", "blood-native/packs/demo.qfp.gz",
                    "experiments/living/lifeblood/packs/north-mole.qfp.gz"):
        compare(fixture)
