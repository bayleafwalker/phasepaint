"""Paint missing background and bake an exact sequence of views for Lifeblood."""
import argparse
import base64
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


def split_layers(streams, views):
    """Factor complete stationary runs out of the time × view table.

    Runs are little-endian pairs [start,end). Read them as u64s to intersect
    by both endpoints at once. Ordering by end preserves the original rows.
    """
    alternatives = {}
    savings = {}
    for ink, poses in streams.items():
        if views == 1:
            continue
        if all(pose == poses[i % views] for i, pose in enumerate(poses)):
            alternatives[ink] = [(ink, 1, poses[:views])]
            continue
        shared, residual = [], list(poses)
        for c in range(views):
            sequence = [np.frombuffer(p, "<u8") for p in poses[c::views]]
            common = sequence[0]
            for other in sequence[1:]:
                if not common.size:
                    break
                common = np.intersect1d(common, other, assume_unique=True)
            shared.append(common.astype("<u8", copy=False).tobytes())
            if common.size:
                for t, runs in enumerate(sequence):
                    residual[t*views+c] = np.setdiff1d(runs, common, assume_unique=True).tobytes()
        saved = sum(map(len, shared)) * (len(poses)//views-1) - 4*(4+views)
        if saved > 0:
            savings[ink] = saved
            alternatives[ink] = [(ink, 1, shared), (ink, 0, residual)]
    split = set(sorted(savings, key=savings.get, reverse=True)[:64-len(streams)])
    for ink, poses in streams.items():
        if ink in alternatives and (ink not in savings or ink in split):
            yield from alternatives[ink]
        else:
            yield ink, 0, poses


def bake(stage, track, *, views=1):
    limit = 384 if views > 1 else 240
    check(isinstance(track, list) and 1 <= len(track) <= limit, f"expected 1..{limit} snapshots")
    check(type(views) is int and views > 0 and views % 2 and len(track) % views == 0,
          "expected complete rows of an odd number of camera views")
    count = len(track)
    check(count * stage.w * stage.h <= 64000000, "reduce sequence to 64 million pixels")
    # Keep one run stream per ink and pose. Fill is free, even in a dense view.
    streams = {}
    fill = None
    size = 44 + (12 if views > 1 else 0)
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
    # Time-major mixed-radix phase. Native sample playback holds the centre.
    # A second phase indexes camera-only inks with no repeated time rows.
    clocks = [max(count, 2), views % count, views // 2]
    if views > 1:
        clocks.extend([views, 0, views // 2])
    layers = list(split_layers(streams, views))
    out = bytearray(paint.words(0x3142464C, stage.w, stage.h, paint.HZ, len(clocks)//3,
                               len(layers), 0, fill | 0xff000000, *clocks))
    for ink, clock, poses in layers:
        length = len(poses)
        out.extend(paint.words(int(ink) | 0xff000000, clock, length))
        table = len(out)
        out.extend(bytes(4 * (length+1)))
        for i, runs in enumerate(poses):
            struct.pack_into("<I", out, table+4*i, len(out)//4)
            out.extend(runs)
        struct.pack_into("<I", out, table+4*length, len(out)//4)
    return gzip.compress(bytes(out), mtime=0), hashes


def sources(stage):
    files = {"maps.json", "base.png", "spatial.json", *(k+".png" for k in stage.maps)}
    if stage.file.exists():
        files.add("backing.json")
    for s in stage.surfaces:
        files.add(s["id"]+".png")
        if s["kind"] == "front":
            files.add("cap.png")
    return {k: paint.digest((stage.folder/k).read_bytes()) for k in sorted(files)}


def export(stage, track, output):
    pack, hashes = bake(stage, track)
    inputs = sources(stage)
    report = dict(version=1, inputs=inputs, track=track, hz=paint.HZ, rgb=hashes,
                  pack=paint.digest(pack), bytes=len(pack))
    output.mkdir()
    (output / "demo.qfp.gz").write_bytes(pack)
    (output / "take.json").write_text(json.dumps(report, indent=2)+"\n")
    Image.fromarray(stage.frame(**track[0]).pixels()).save(output / "first.png")


def live(stage, output, frames=48, views=None, weather="clear", stride=1):
    """Compile the camera and local time into one addressable Blood program."""
    check(type(frames) is int and 1 <= frames <= 128, "expected 1..128 samples")
    check(type(stride) is int and 1 <= stride <= 65535, "expected stride 1..65535")
    limit = min(2*stage.radius+1, 384//frames, 64000000//(stage.w*stage.h*frames))
    if views is None:
        views = limit if limit % 2 else limit-1
    check(type(views) is int and 3 <= views <= limit and views % 2,
          f"need 3 or more odd views, allowed maximum {limit}. "
          "Check camera radius, reduce frames or lower image resolution")
    centre = views // 2
    offsets = [(abs(i)*stage.radius + centre//2)//centre * (-1 if i < 0 else 1)
               for i in range(-centre, centre+1)]
    track = [dict(sample=t*stride, weather=weather, camera=c)
             for t in range(frames) for c in offsets]
    pack, hashes = bake(stage, track, views=views)
    here = Path(__file__).resolve().parent
    life = here.parents[1] / "experiments/living/lifeblood"
    wasm = (life / "life.wasm").read_bytes()
    settings = dict(version=1, cameras=offsets, frames=frames, stride=stride, hz=paint.HZ,
                    width=stage.w, height=stage.h, weather=weather, pack=paint.digest(pack),
                    wasm=paint.digest(wasm))
    template = (here / "live.html").read_text()
    program = (life / "program.mjs").read_text()
    shots = (here / "shots.mjs").read_text()
    controls = (here / "shot-controls.mjs").read_text()
    check("</script" not in (program+shots+controls).lower(), "unsafe inline player")
    page = (template.replace("/*PROGRAM*/", program)
            .replace("/*SHOTS*/", shots)
            .replace("/*CONTROLS*/", controls)
            .replace("/*SETTINGS*/", json.dumps(settings))
            .replace("WASM_BASE64", base64.b64encode(wasm).decode("ascii"))
            .replace("PACK_BASE64", base64.b64encode(pack).decode("ascii"))).encode()
    report = dict(settings, inputs=sources(stage), rgb=hashes, bytes=len(pack),
                  viewer=paint.digest(page))
    output.mkdir()
    (output / "index.html").write_bytes(page)
    (output / "demo.qfp.gz").write_bytes(pack)
    (output / "camera.json").write_text(json.dumps(report, indent=2)+"\n")
    print(f"{views} cameras × {frames} samples · {len(pack)} pack bytes · {len(page)} viewer bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for name in ("init", "check", "fill", "edit", "bake", "live"):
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
        if name == "live":
            command.add_argument("output", type=Path)
            command.add_argument("--views", type=int)
            command.add_argument("--weather", choices=WEATHER, default="clear")
            command.add_argument("--frames", type=int, default=48)
            command.add_argument("--stride", type=int, default=1)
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
        if args.action == "live":
            live(stage, args.output, args.frames, args.views, args.weather, args.stride)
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
