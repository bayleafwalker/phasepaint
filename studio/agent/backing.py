"""Offline missing-paint requests and bounded plate imports for Studio spatial stages."""
import argparse
import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from studio.spatial.camera import sources
from studio.spatial.scene import Stage, check, mask, paint, read_json


def scope(stage, lock):
    missing = stage.missing()
    size = (missing.shape[1], missing.shape[0])
    locked = np.pad(stage.lock, ((0, 0), (stage.pad, stage.pad)))
    if lock is not None:
        locked |= mask(lock, size)
    allowed = missing & ~locked
    request = dict(version=1, inputs=sources(stage), size=list(size), origin=[-stage.pad, 0],
                   poses=stage.states, missing=int(missing.sum()), allowed=int(allowed.sum()),
                   locks=paint.digest(locked.tobytes()), selection=paint.digest(allowed.tobytes()))
    return request, allowed


def prepare(folder, destination, lock=None):
    stage = Stage(folder)
    request, allowed = scope(stage, lock)
    destination.mkdir()
    for name, pixels in [('missing', stage.missing()), ('allowed', allowed)]:
        Image.fromarray(pixels.astype(np.uint8) * 255).save(destination / (name + '.png'))
    context = stage.back.copy()
    context[stage.provenance == 0] = 0
    Image.fromarray(context).save(destination / 'context.png')
    (destination / 'request.json').write_text(json.dumps(request, indent=2) + '\n')
    return request


def apply(folder, request_dir, candidate, destination, lock=None):
    stage = Stage(folder)
    request, allowed = scope(stage, lock)
    check(read_json(request_dir / 'request.json') == request, 'stale stage or lock')
    # Ignore all returned masks. Only Studio determines the writable coordinates.
    with Image.open(candidate) as image:
        check(image.format == 'PNG' and image.mode == 'RGB' and list(image.size) == request['size']
              and image.n_frames == 1 and 'transparency' not in image.info,
              'expected single aligned opaque RGB PNG')
        pixels = np.array(image)
    stage.back[allowed] = pixels[allowed]
    stage.provenance[allowed] = 2  # generated fill, still replaceable by artist paint
    destination.mkdir()
    for name in request['inputs']:
        shutil.copyfile(folder / name, destination / name)
    stage.folder, stage.file = destination, destination / 'backing.json'
    stage.save()

    # Reopen the editable result. Stage scans every distinct camera/sway/turn tuple.
    fresh = Stage(destination)
    check(np.array_equal(stage.back, fresh.back) and
          np.array_equal(stage.provenance, fresh.provenance), 'backing round trip failed')
    remaining = int(fresh.missing().sum())
    check(remaining == request['missing'] - request['allowed'], 'unexpected uncovered pixels')
    report = dict(request=request, candidateRGB=paint.digest(pixels.tobytes()),
                  output=sources(fresh), remaining=remaining, poses=fresh.states)
    (destination / 'repair.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='operation', required=True)
    for name in ('prepare', 'apply'):
        command = commands.add_parser(name)
        command.add_argument('stage', type=Path)
        if name == 'apply':
            command.add_argument('request', type=Path)
            command.add_argument('candidate', type=Path)
        command.add_argument('destination', type=Path)
        command.add_argument('--lock', type=Path)
    args = parser.parse_args()
    if args.operation == 'prepare':
        result = prepare(args.stage, args.destination, args.lock)
    else:
        result = apply(args.stage, args.request, args.candidate, args.destination, args.lock)
    print(json.dumps(result))
    return int(bool(result.get('remaining')))


if __name__ == '__main__':
    sys.exit(main())
