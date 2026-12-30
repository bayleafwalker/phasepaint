"""Measure camera reuse and compare every byte with whole-plate composition."""
from statistics import median
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from bench_indexed import ROOT, timed
import request

SAMPLES = (2**64-1,0,617,383,384,13,287,288,5,0,1,617)
FIXTURES = ("experiments/longform/demo.qfp.gz", "blood-native/packs/demo.qfp.gz",
            "experiments/living/lifeblood/packs/north-mole.qfp.gz")


def paths():
    a, b = (697,303,411,165), (1108,468,411,165)
    size = (137,55)
    yield "pan", [((697+i,303,411,165),size) for i in range(10)]
    yield "alternating", [(a if i%2 else b,size) for i in range(10)]
    yield "tour", [(crop,size) for crop in [a,b,(0,0,1720,720),(1583,665,137,55)]*3]
    yield "zoom", [((697,303,81,39),dims) for dims in [
        (81,39),(162,78),(211,117),(3440,1440),(640,321),(144,65),
        (77,322),(600,27),(81,39),(3440,1440)]]


def compare(name, fault, player, record):
    edition = request.decode((ROOT/name).read_bytes())
    p = edition.program
    print(name, flush=True)
    for mode, views in paths():
        actual_times, reference_times = [], []
        peak = 0
        for i,(crop,size) in enumerate(views):
            sample = SAMPLES[i]
            def projected():
                return p.draw(sample,crop=crop,size=size)
            def full():
                return p._full(sample,crop,size)
            if i%2:
                actual,elapsed = timed(projected)
                expected,baseline = timed(full)
            else:
                expected,baseline = timed(full)
                actual,elapsed = timed(projected)
            if fault and not i:
                actual = bytes([actual[0]^1])+actual[1:]
            if actual != expected:
                raise ValueError(f"{name} {mode} camera {i} sample {sample} differs")
            peak = max(peak,p._plan_words*4)
            if player:
                record.write_bytes(edition.save(sample,crop=crop,size=size))
                replay = subprocess.run([player,ROOT/name,"--request",record],
                                        capture_output=True,check=True)
                if replay.stdout != expected or replay.stderr:
                    raise ValueError(f"{name} {mode} camera {i} native output differs")
            actual_times.append(elapsed)
            reference_times.append(baseline)
        print(f"{mode:12} {len(views)} views  projection {median(actual_times):.3f} ms  "
              f"full {median(reference_times):.3f} ms  peak plan payload {peak} B", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fault", action="store_true")
    parser.add_argument("--native", help="also replay saved PR01 through this native reader")
    args = parser.parse_args()
    with TemporaryDirectory() as work:
        for fixture in FIXTURES:
            compare(fixture, args.fault, args.native, Path(work)/"camera.pr")
