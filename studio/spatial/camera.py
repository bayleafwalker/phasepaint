"""Paint missing background and bake an exact sequence of views for Lifeblood."""
import argparse
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

if __package__:
    from .scene import Stage, WEATHER, check, init, paint, read_json
else:
    from scene import Stage, WEATHER, check, init, paint, read_json


def bake(stage, track):
    check(isinstance(track, list) and 1 <= len(track) <= 240, "expected 1..240 snapshots")
    count = len(track)
    check(count * stage.w * stage.h <= 64000000, "reduce sequence to 64 million pixels")
    # Keep one run stream per ink and pose. Fill is free, even in a dense view.
    streams = {}
    fill = None
    size = 44
    hashes = []
    for i, state in enumerate(track):
        check(isinstance(state, dict) and set(state) <=
              {"sample", "camera", "sway", "turn", "weather", "zoom", "focus"},
              f"invalid snapshot {i}")
        view = stage.frame(**state)
        holes = view.holes[np.ix_(view.ys, view.xs)]
        if holes.any():
            y, x = np.argwhere(holes)[0]
            raise ValueError(f"snapshot {i} exposes {view.inspect(x, y)}")
        rgb = view.pixels()
        hashes.append(paint.digest(rgb.tobytes()))
        codes = rgb.astype(np.uint32) @ np.array([1, 256, 65536], np.uint32)
        inks, frequencies = np.unique(codes, return_counts=True)
        if fill is None:
            fill = int(inks[frequencies.argmax()])
        for ink in inks:
            if ink == fill:
                continue
            if ink not in streams:
                check(len(streams) < 64, "over 65 colours in take, reduce palette")
                streams[ink] = [b""] * count
                size += 4 * (4+count)
            runs = paint.runs(codes == ink)
            streams[ink][i] = runs
            size += len(runs)
            check(size <= paint.MAX_BYTES, "take exceeds 32 MiB decoded")
    if not streams:
        streams[fill] = [b""] * count
    out = bytearray(paint.words(0x3142464C, stage.w, stage.h, paint.HZ, 1, len(streams),
                               0, fill | 0xff000000, count if count > 1 else 2,
                               int(count > 1), 0))
    for ink, poses in streams.items():
        out.extend(paint.words(int(ink) | 0xff000000, 0, count))
        table = len(out)
        out.extend(bytes(4 * (count+1)))
        for i, runs in enumerate(poses):
            struct.pack_into("<I", out, table+4*i, len(out)//4)
            out.extend(runs)
        struct.pack_into("<I", out, table+4*count, len(out)//4)
    return gzip.compress(bytes(out), mtime=0), hashes


def export(stage, track, output):
    pack, hashes = bake(stage, track)
    files = {"maps.json", "base.png", "spatial.json", *(k+".png" for k in stage.maps)}
    if stage.file.exists():
        files.add("backing.json")
    for s in stage.surfaces:
        files.add(s["id"]+".png")
        if s["kind"] == "front":
            files.add("cap.png")
    inputs = {k: paint.digest((stage.folder/k).read_bytes()) for k in sorted(files)}
    report = dict(version=1, inputs=inputs, track=track, hz=paint.HZ, rgb=hashes,
                  pack=paint.digest(pack), bytes=len(pack))
    output.mkdir()
    (output / "demo.qfp.gz").write_bytes(pack)
    (output / "take.json").write_text(json.dumps(report, indent=2)+"\n")
    Image.fromarray(stage.frame(**track[0]).pixels()).save(output / "first.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for name in ("init", "check", "fill", "edit", "bake"):
        command = commands.add_parser(name)
        command.add_argument("project", type=Path)
        if name == "init":
            command.add_argument("--lift", type=Path)
            command.add_argument("--radius", type=int, default=8)
            command.add_argument("--rear", type=int, nargs=2, default=[0, 1])
        if name == "fill":
            command.add_argument("--plate", type=Path)
        if name == "check":
            command.add_argument("--mask", type=Path)
        if name == "bake":
            command.add_argument("output", type=Path)
            command.add_argument("--track", type=Path)
            command.add_argument("--camera", type=int, default=0)
            command.add_argument("--weather", choices=WEATHER, default="clear")
            command.add_argument("--frames", type=int, default=1)
    args = parser.parse_args()
    try:
        if args.action == "init":
            init(args.project, args.lift, args.radius, args.rear)
        stage = Stage(args.project)
        if args.action == "fill":
            if args.plate:
                stage.restore(args.plate)
            stage.fill()
            stage.save()
        if args.action == "edit":
            if __package__:
                from .editor import edit
            else:
                from editor import edit
            edit(stage)
        if args.action == "bake":
            check(1 <= args.frames <= 240, "expected 1..240 frames")
            track = read_json(args.track, 1 << 20) if args.track else [
                dict(sample=i, camera=args.camera, weather=args.weather) for i in range(args.frames)]
            export(stage, track, args.output)
        missing = stage.missing()
        print(f"{stage.states} distinct transforms · {stage.required.sum()} revealed rear pixels"
              f" · {missing.sum()} missing · mask origin ({-stage.pad}, 0)")
        if args.action == "check":
            if args.mask:
                with args.mask.open("xb") as out:
                    Image.fromarray(missing.astype(np.uint8)*255).save(out, "PNG")
            print("Missing by view", {c: stage.missing(c) for c in stage.views})
            if missing.any():
                raise SystemExit(1)
    except (ValueError, KeyError, TypeError, OSError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
