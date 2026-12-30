"""Compare complete portable indexed sessions on Linux after native/build.sh."""
import os
from pathlib import Path
from statistics import median
import subprocess
import tempfile

here = Path(__file__).resolve().parent
scenes = ("experiments/longform/demo.qfp.gz", "blood-native/packs/demo.qfp.gz",
          "experiments/living/lifeblood/packs/north-mole.qfp.gz")
with tempfile.TemporaryDirectory() as work:
    exe = Path(work) / "session"
    subprocess.run([os.environ.get("CC", "clang"), "-std=c11", "-O2", "-Wall",
                    "-Wextra", "-Werror", "bench-session.c", "-Lout", "-lphasepaint",
                    f"-Wl,-rpath,{here}/out", "-o", exe], cwd=here, check=True)
    for scene in scenes:
        cmd = [exe, here.parents[1] / scene]
        subprocess.run([*cmd, "verify"], check=True)
        print(scene, "320 frames matched")
        results = {"general": [], "compact": []}
        for i in range(6):
            for mode in reversed(results) if i % 2 else results:
                row = subprocess.check_output([*cmd, mode], text=True)
                results[mode].append(list(map(float, row.split())))
        print("mode open first still zoom resize large return total baselineKiB largeKiB endKiB peakKiB")
        for mode, rows in results.items():
            print(mode, *(round(median(column), 4) for column in zip(*rows, strict=True)))
