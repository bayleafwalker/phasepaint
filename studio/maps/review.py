"""Review edge changes and full composites using the real native player."""

import argparse
import json
import os
import subprocess
from pathlib import Path

import numpy as np
from paint import check, compile_maps, digest, load
from PIL import Image
from scipy import ndimage as nd


def inspect(folder, packdir, output, player, frames):
    check(1 <= frames <= 10000, "review needs 1..10000 samples")
    rgb, maps, config = load(folder)
    check((packdir / "report.json").stat().st_size <= 131072, "oversized report")
    report = json.loads((packdir / "report.json").read_text())
    for name, mask in maps.items():
        check(
            report["maps"].get(name) == digest(mask.tobytes()),
            "edited map, rebuild " + name,
        )
    check(config == report["config"], "configuration changed, rebuild")
    expected, _ = compile_maps(rgb, maps, config, report["weather"])
    check(
        (packdir / "demo.qfp.gz").stat().st_size == len(expected)
        and digest(expected) == report["sha256"]
        and (packdir / "demo.qfp.gz").read_bytes() == expected,
        "pack differs from current recipe",
    )
    output.mkdir()
    h, w = rgb.shape[:2]
    depth = maps["depth"]
    edges = np.zeros((h, w), bool)
    for plane in [depth >= z for z in (64, 96, 188, 248)] + [maps["lock"] != 0]:
        edges |= nd.binary_dilation(plane) ^ nd.binary_erosion(plane, border_value=1)
    if "front" in maps:
        solid = maps["front"][:, :, 3] > 0
        for dx in set(config["sway"]):
            moved = np.roll(solid, dx, axis=1)
            edges |= nd.binary_dilation(moved) ^ nd.binary_erosion(moved)
    locked = maps["lock"] == 255
    changes = np.zeros((h, w), np.uint16)
    previous = None
    samples = sorted({0, frames // 4, frames // 2, frames * 3 // 4, frames - 1})
    with subprocess.Popen(
        [player, "--crop-stream", "demo", str(frames)],
        stdout=subprocess.PIPE,
        env=dict(os.environ, PP_PACK_DIR=str(packdir.resolve())),
    ) as proc:
        try:
            for t in range(frames):
                data = proc.stdout.read(w * h * 4)
                check(len(data) == w * h * 4, "short native frame at " + str(t))
                frame = np.frombuffer(data, np.uint8).reshape(h, w, 4)
                verify_frame(frame, rgb, locked, t)
                if previous is not None:
                    changes += np.any(frame != previous, axis=2)
                if t in samples:
                    Image.fromarray(frame).save(output / f"sample-{t}.png")
                previous = frame
            check(
                not proc.stdout.read(1) and proc.wait(timeout=10) == 0,
                "native stream failed",
            )
        finally:
            if proc.poll() is None:
                proc.kill()
    changed = changes != 0
    overlay = np.zeros_like(rgb)
    overlay[changed] = [57, 139, 166]
    overlay[edges] = [103, 84, 119]
    overlay[changed & edges] = [255, 202, 91]
    Image.fromarray(overlay).save(output / "edges.png")
    summary = {
        "frames": frames,
        "samples": samples,
        "locked": int(locked.sum()),
        "changed": int(changed.sum()),
        "changing_edges": int((edges & changed).sum()),
        "pack": report["sha256"],
    }
    (output / "review.json").write_text(json.dumps(summary, indent=2) + "\n")
    return summary


def verify_frame(frame, rgb, locked, t):
    wrong = (frame[:, :, 3] != 255) | (locked & np.any(frame[:, :, :3] != rgb, axis=2))
    if wrong.any():
        y, x = np.argwhere(wrong)[0]
        raise ValueError(f"opacity or lock violation at sample {t}, x={x}, y={y}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("folder", "packdir", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--player", default=os.getenv("PLAYER", "phasepaint"))
    parser.add_argument("--frames", type=int, default=96)
    args = parser.parse_args()
    print(inspect(**vars(args)))
