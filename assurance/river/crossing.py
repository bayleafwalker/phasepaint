"""Generate two interleaved trains of light and a deliberately crossing ownership cut."""

import argparse
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "experiments/signals"))
from falls import compile_shot
from falls_maps import prepare


def ribbons():
    # Two opposed travelling pulses on threads. All geometry and light
    # are integer-valued so the decoded control can be rebuilt exactly.
    y, x = np.indices((180, 320), dtype=np.int32)
    rgb = np.zeros((100, 180, 320, 3), np.uint8)
    rgb[:] = [16, 25, 42]
    use = (x > 32) & (x < 288) & (y >= 40) & (y < 140)
    for t, frame in enumerate(rgb):
        a = np.maximum(0, 20 - abs((x + 2 * y - 4 * t) % 64 - 32))
        b = np.maximum(0, 18 - abs((x - 3 * y + 3 * t) % 51 - 25))
        weave = ((y // 5 + x // 16) % 2) == 1
        a = np.where(weave, a, a * 3 // 5)
        b = np.where(weave, b * 3 // 5, b)
        pigment = np.stack(
            [20 + 9 * a + b, 36 + 4 * a + 6 * b, 56 + a + 8 * b], axis=-1
        )
        frame[use] = pigment[use]
    owners = (x >= 152 + abs(y % 32 - 16)).astype(np.uint8)
    return rgb, owners


def build(work, player, seam_limit="played"):
    work.mkdir()
    clip, owners = ribbons()
    path = work / "crossing.mkv"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            "320x180",
            "-r",
            "12",
            "-i",
            "-",
            "-c:v",
            "ffv1",
            "-pix_fmt",
            "bgr0",
            path,
        ],
        input=clip.tobytes(),
        check=True,
    )
    _, _, files, _ = prepare(clip, 95, 12, owners, 2, None)
    for name, data in files.items():
        (work / name).write_bytes(data)
    for edition, individual, dwell in [
        ("base", False, False),
        ("shoulder", True, False),
        ("drift", True, True),
    ]:
        compile_shot(
            path,
            work / edition,
            player,
            streams=2,
            frames=32,
            braid_samples=len(clip),
            only_selected=True,
            maps=work,
            balance_edges=True,
            individual_edges=individual,
            edge_dwell=dwell,
            transport="small",
            seam_limit=seam_limit,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    parser.add_argument("--seam-limit", choices=("played", "first"), default="played")
    args = parser.parse_args()
    build(args.folder, args.player, args.seam_limit)
